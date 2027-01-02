/**
 * Shared contacts on the WIRE. Worth pinning: the create names its customer as
 * a RELATIONSHIP and only the fields the caller named, and it is sent once
 * against a 503; the update is a sparse PATCH whose `null` is sent and whose
 * left-off fields are not, and it is resent after a 503; a number filter keeps
 * its plus sign through the query string.
 */
import { HttpResponse, http } from "msw";
import { beforeEach, describe, expect, it } from "vitest";

import { Calls, mockServer } from "../tests/msw.js";
import { ConflictError, InternalServerError, Ringivo } from "./index.js";

const BASE_URL = "https://api.yourprovider.example";
const CONTACT_ID = "9f2c1b7a-e04d-4f5f-8c3b-2a1d0e9f8a7b";
const CUSTOMER_ID = "0198c4a1-5e6f-7071-b283-4d5e6f708192";
const JSONAPI = "application/vnd.api+json";

const server = mockServer();

beforeEach(() => {
  server.use(
    http.post(`${BASE_URL}/oauth/token`, () =>
      HttpResponse.json({ token_type: "Bearer", access_token: "tok", expires_in: 3600 }),
    ),
  );
});

function client(): Ringivo {
  return new Ringivo({
    baseUrl: BASE_URL,
    clientId: "cid",
    clientSecret: "csecret",
    tenant: "0198c4a1-3d4e-7f50-a1b2-c3d4e5f6a7b8",
    scopes: ["pbx-contacts:read", "pbx-contacts:write"],
  });
}

function resource(attributes: object = {}): object {
  return {
    type: "contacts",
    id: CONTACT_ID,
    attributes: {
      firstName: "Ada",
      lastName: "Lovelace",
      email: "ada@example.com",
      workNumber: "+15105550119",
      mobileNumber: null,
      homeNumber: null,
      faxNumber: null,
      updatedAt: "2027-01-02T08:00:05Z",
      ...attributes,
    },
    relationships: { customer: { data: { type: "customers", id: CUSTOMER_ID } } },
  };
}

/** The 503 of a write that the phone system did not confirm, with no wait before a resend. */
function notConfirmed(): HttpResponse<string> {
  return new HttpResponse(
    JSON.stringify({ errors: [{ status: "503", code: "contacts_unavailable", title: "Contact change not confirmed" }] }),
    { status: 503, headers: { "Content-Type": JSONAPI, "Retry-After": "0" } },
  );
}

describe("pbx.contacts", () => {
  it("creates with the customer as a relationship and only the named fields, and reads the answer", async () => {
    const calls = new Calls();
    server.use(
      http.post(`${BASE_URL}/v1/pbx/contacts`, async ({ request }) => {
        await calls.record(request);
        return HttpResponse.json({ data: resource() }, { status: 201 });
      }),
    );

    const contact = await client().pbx.contacts.create({
      customer: CUSTOMER_ID,
      firstName: "Ada",
      lastName: "Lovelace",
      workNumber: "+15105550119",
    });

    expect(calls.last.request.headers.get("Content-Type")).toBe(JSONAPI);
    expect(JSON.parse(calls.last.body)).toEqual({
      data: {
        type: "contacts",
        attributes: { firstName: "Ada", lastName: "Lovelace", workNumber: "+15105550119" },
        relationships: { customer: { data: { type: "customers", id: CUSTOMER_ID } } },
      },
    });
    const { raw, ...read } = contact;
    expect(read).toEqual({
      id: CONTACT_ID,
      firstName: "Ada",
      lastName: "Lovelace",
      email: "ada@example.com",
      workNumber: "+15105550119",
      mobileNumber: null,
      homeNumber: null,
      faxNumber: null,
      updatedAt: new Date("2027-01-02T08:00:05.000Z"),
      customerId: CUSTOMER_ID,
    });
    expect(raw).toEqual(resource());
  });

  it("sends a create once, never again on a 503", async () => {
    const calls = new Calls();
    server.use(
      http.post(`${BASE_URL}/v1/pbx/contacts`, async ({ request }) => {
        await calls.record(request);
        return notConfirmed();
      }),
    );

    const error = await client()
      .pbx.contacts.create({ customer: CUSTOMER_ID, lastName: "Lovelace" })
      .catch((caught: unknown) => caught);

    expect(error).toBeInstanceOf(InternalServerError);
    expect((error as InternalServerError).code).toBe("contacts_unavailable");
    expect(calls.count).toBe(1);
  });

  it("surfaces a contact that is already there as a ConflictError with its code", async () => {
    server.use(
      http.post(`${BASE_URL}/v1/pbx/contacts`, () =>
        HttpResponse.json(
          { errors: [{ status: "409", code: "contact_exists", title: "Contact exists" }] },
          { status: 409, headers: { "Content-Type": JSONAPI } },
        ),
      ),
    );

    const error = await client()
      .pbx.contacts.create({ customer: CUSTOMER_ID, lastName: "Lovelace" })
      .catch((caught: unknown) => caught);

    expect(error).toBeInstanceOf(ConflictError);
    expect((error as ConflictError).code).toBe("contact_exists");
  });

  it("updates with a sparse PATCH that keeps a null, and resends it after a 503", async () => {
    const calls = new Calls();
    server.use(
      http.patch(`${BASE_URL}/v1/pbx/contacts/${CONTACT_ID}`, async ({ request }) => {
        await calls.record(request);
        return calls.count === 1
          ? notConfirmed()
          : HttpResponse.json({ data: resource({ email: null, mobileNumber: "+15105550142" }) });
      }),
    );

    const changed = await client().pbx.contacts.update(CONTACT_ID, { email: null, mobileNumber: "+15105550142" });

    expect(calls.count).toBe(2);
    expect(calls.last.request.headers.get("Content-Type")).toBe(JSONAPI);
    expect(JSON.parse(calls.last.body)).toEqual({
      data: { type: "contacts", id: CONTACT_ID, attributes: { email: null, mobileNumber: "+15105550142" } },
    });
    expect(changed.email).toBeNull();
    expect(changed.mobileNumber).toBe("+15105550142");
  });

  it("lists with every filter spelled as the API reads it, and walks to the next page", async () => {
    const calls = new Calls();
    server.use(
      http.get(`${BASE_URL}/v1/pbx/contacts`, async ({ request }) => {
        await calls.record(request);
        return calls.count === 1
          ? HttpResponse.json({
              data: [resource()],
              links: { next: `${BASE_URL}/v1/pbx/contacts?page%5Bafter%5D=c2` },
              meta: { page: { size: 1, nextCursor: "c2" } },
            })
          : HttpResponse.json({ data: [resource({ firstName: "Grace" })], meta: { page: { size: 1, nextCursor: null } } });
      }),
    );

    const names: Array<string | null> = [];
    for await (const contact of client().pbx.contacts.list({
      customer: CUSTOMER_ID,
      search: "ada love",
      phoneNumber: "+15105550119",
      sort: "-lastName",
      pageSize: 1,
    })) {
      names.push(contact.firstName);
    }

    expect(names).toEqual(["Ada", "Grace"]);
    expect(Object.fromEntries(calls.at(0).url.searchParams)).toEqual({
      "filter[customer]": CUSTOMER_ID,
      "filter[search]": "ada love",
      "filter[phoneNumber]": "+15105550119",
      sort: "-lastName",
      "page[size]": "1",
    });
    expect(calls.at(1).url.searchParams.get("page[after]")).toBe("c2");
    expect(calls.at(1).url.searchParams.get("filter[phoneNumber]")).toBe("+15105550119");
  });

  it("reads and deletes one by its id", async () => {
    const calls = new Calls();
    server.use(
      http.get(`${BASE_URL}/v1/pbx/contacts/${CONTACT_ID}`, () => HttpResponse.json({ data: resource() })),
      http.delete(`${BASE_URL}/v1/pbx/contacts/${CONTACT_ID}`, async ({ request }) => {
        await calls.record(request);
        return new HttpResponse(null, { status: 204 });
      }),
    );

    expect((await client().pbx.contacts.get(CONTACT_ID)).lastName).toBe("Lovelace");
    await expect(client().pbx.contacts.delete(CONTACT_ID)).resolves.toBeUndefined();
    expect(calls.count).toBe(1);
  });
});
