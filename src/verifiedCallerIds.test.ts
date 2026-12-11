/**
 * Verified caller IDs on the WIRE. What the return value cannot show:
 *
 * - **`sendCode()` carries an `Idempotency-Key`** — yours, or one made per
 *   call — and the SAME key on its resend after a 502, so a lost answer
 *   never sends a second code. Its body is flat JSON.
 * - **`verify()` carries no key and is resent** after a 502, as the API asks;
 *   a wrong code (422) and a closed code (409) are not.
 * - **`create()` is sent once**, and its 409 carries the first caller ID's id.
 */
import { HttpResponse, http } from "msw";
import { beforeEach, describe, expect, it } from "vitest";

import { Calls, mockServer } from "../tests/msw.js";
import { ConflictError, RateLimitError, Ringivo, UnprocessableEntityError } from "./index.js";

const BASE_URL = "https://api.yourprovider.example";
const CALLER_ID = "9c2d1a44-6e0b-5f3a-8b17-42d0c9e5a731";
const CUSTOMER_ID = "0198c4a1-2b3c-7d4e-8f50-1a2b3c4d5e6f";
const COLLECTION_URL = `${BASE_URL}/v1/verified-caller-ids`;
const ITEM_URL = `${COLLECTION_URL}/${CALLER_ID}`;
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
    scopes: ["caller-ids:read", "caller-ids:write"],
  });
}

/** The spec's `send-code` 200 example: unverified, a code open. */
const CODE_SENT = {
  type: "verified-caller-ids",
  id: CALLER_ID,
  attributes: {
    e164: "+15105550119",
    label: "Oakland office",
    state: "unverified",
    codeMethod: "call",
    extension: "ww2",
    codeSentAt: "2026-12-04T18:00:35Z",
    codeExpiresAt: "2026-12-04T18:10:35Z",
    nextCodeAt: "2026-12-04T18:01:35Z",
    attemptsLeft: 5,
    verifiedAt: null,
    verifiedMethod: null,
    phoneSystemListState: null,
    phoneSystemListReason: null,
    inUse: false,
    subscriberCount: 0,
    createdAt: "2026-12-04T18:00:05Z",
    updatedAt: "2026-12-04T18:00:35Z",
  },
  relationships: { customer: { data: { type: "customers", id: CUSTOMER_ID } } },
};

/** The spec's `verify` 200 example: verified, the phone system's list pending. */
const VERIFIED = {
  ...CODE_SENT,
  attributes: {
    ...CODE_SENT.attributes,
    state: "verified",
    codeMethod: null,
    extension: null,
    codeSentAt: null,
    codeExpiresAt: null,
    nextCodeAt: null,
    attemptsLeft: null,
    verifiedAt: "2026-12-04T18:02:31Z",
    verifiedMethod: "call",
    phoneSystemListState: "pending",
  },
};

describe("verifiedCallerIds", () => {
  it("lists with its filters and reads each caller ID", async () => {
    const calls = new Calls();
    server.use(
      http.get(COLLECTION_URL, async ({ request }) => {
        await calls.record(request);
        return HttpResponse.json({ data: [VERIFIED], meta: { page: { size: 25, nextCursor: null } } });
      }),
    );

    const page = await client().verifiedCallerIds.list({
      customer: CUSTOMER_ID,
      e164: "+15105550119",
      state: "verified",
      sort: "-createdAt",
    });

    expect(Object.fromEntries(calls.last.url.searchParams)).toEqual({
      "filter[customer]": CUSTOMER_ID,
      "filter[e164]": "+15105550119",
      "filter[state]": "verified",
      sort: "-createdAt",
    });
    const [callerId] = page.data;
    expect(callerId?.state).toBe("verified");
    expect(callerId?.verifiedAt).toEqual(new Date("2026-12-04T18:02:31Z"));
    expect(callerId?.attemptsLeft).toBeNull();
    expect(callerId?.phoneSystemListState).toBe("pending");
    expect(callerId?.customerId).toBe(CUSTOMER_ID);
    expect(callerId?.idempotentReplay).toBeNull();
  });

  it("creates with the right-to-use confirmation and the customer, and sends it once", async () => {
    const calls = new Calls();
    server.use(
      http.post(COLLECTION_URL, async ({ request }) => {
        await calls.record(request);
        return HttpResponse.json(
          {
            errors: [
              {
                status: "409",
                code: "caller_id_exists",
                title: "Caller ID exists",
                meta: { verifiedCallerId: CALLER_ID },
              },
            ],
          },
          { status: 409 },
        );
      }),
    );

    const error = await client()
      .verifiedCallerIds.create({ customer: CUSTOMER_ID, e164: "+15105550119", label: "Oakland office", rightToUseConfirmed: true })
      .catch((caught: unknown) => caught);

    expect(JSON.parse(calls.last.body)).toEqual({
      data: {
        type: "verified-caller-ids",
        attributes: { e164: "+15105550119", rightToUseConfirmed: true, label: "Oakland office" },
        relationships: { customer: { data: { type: "customers", id: CUSTOMER_ID } } },
      },
    });
    expect(calls.last.request.headers.get("content-type")).toBe(JSONAPI);
    expect(calls.last.request.headers.has("idempotency-key")).toBe(false);
    expect(error).toBeInstanceOf(ConflictError);
    expect((error as ConflictError).code).toBe("caller_id_exists");
    expect((error as ConflictError).errors[0]?.meta).toEqual({ verifiedCallerId: CALLER_ID });
  });

  it("does not resend a create after a 503: it takes no key", async () => {
    const calls = new Calls();
    server.use(
      http.post(COLLECTION_URL, async ({ request }) => {
        await calls.record(request);
        return HttpResponse.json({ errors: [{ status: "503" }] }, { status: 503, headers: { "Retry-After": "0" } });
      }),
    );

    await expect(
      client().verifiedCallerIds.create({ customer: CUSTOMER_ID, e164: "+15105550119", rightToUseConfirmed: true }),
    ).rejects.toMatchObject({ statusCode: 503 });
    expect(calls.count).toBe(1);
  });

  it("updates the label alone, and a null label is sent as null", async () => {
    const calls = new Calls();
    server.use(
      http.patch(ITEM_URL, async ({ request }) => {
        await calls.record(request);
        return HttpResponse.json({ data: VERIFIED });
      }),
    );

    await client().verifiedCallerIds.update(CALLER_ID, { label: null });

    expect(JSON.parse(calls.last.body)).toEqual({
      data: { type: "verified-caller-ids", id: CALLER_ID, attributes: { label: null } },
    });
  });

  it("refuses to delete a caller ID in use with a ConflictError that counts the users", async () => {
    server.use(
      http.delete(ITEM_URL, () =>
        HttpResponse.json(
          { errors: [{ status: "409", code: "caller_id_in_use", title: "Caller ID in use", meta: { subscriberCount: 4 } }] },
          { status: 409 },
        ),
      ),
    );

    const error = await client()
      .verifiedCallerIds.delete(CALLER_ID)
      .catch((caught: unknown) => caught);

    expect(error).toBeInstanceOf(ConflictError);
    expect((error as ConflictError).code).toBe("caller_id_in_use");
    expect((error as ConflictError).errors[0]?.meta).toEqual({ subscriberCount: 4 });
  });

  it("lists the phone-system users that show the number", async () => {
    server.use(
      http.get(`${ITEM_URL}/subscribers`, () =>
        HttpResponse.json({
          data: [
            {
              type: "subscribers",
              id: "6f98cc5d-5248-5100-9967-8606e2993077",
              attributes: {
                user: "101",
                domain: "harbor-dental.example",
                displayName: "Front desk",
                callerIdNumber: "+14155550142",
                kind: "user",
              },
            },
          ],
          meta: { page: { size: 25, nextCursor: null } },
        }),
      ),
    );

    const page = await client().verifiedCallerIds.subscribers(CALLER_ID);

    expect(page.data).toHaveLength(1);
    expect(page.data[0]).toMatchObject({
      id: "6f98cc5d-5248-5100-9967-8606e2993077",
      user: "101",
      displayName: "Front desk",
      callerIdNumber: "+14155550142",
      kind: "user",
    });
  });
});

describe("verifiedCallerIds.sendCode", () => {
  it("sends flat JSON with a fresh Idempotency-Key, and the same key on its resend after a 502", async () => {
    const calls = new Calls();
    server.use(
      http.post(`${ITEM_URL}/send-code`, async ({ request }) => {
        await calls.record(request);
        if (calls.count === 1) {
          return HttpResponse.json(
            { errors: [{ status: "502", code: "verification_unavailable", title: "Code not sent" }] },
            { status: 502, headers: { "Retry-After": "0" } },
          );
        }
        return HttpResponse.json({ data: CODE_SENT });
      }),
    );

    const callerId = await client().verifiedCallerIds.sendCode(CALLER_ID, { codeMethod: "call", extension: "ww2" });

    expect(calls.count).toBe(2);
    expect(JSON.parse(calls.at(0).body)).toEqual({ codeMethod: "call", extension: "ww2" });
    expect(calls.at(0).request.headers.get("content-type")).toBe("application/json");
    const key = calls.at(0).request.headers.get("idempotency-key");
    expect(key).toMatch(/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/);
    expect(calls.at(1).request.headers.get("idempotency-key")).toBe(key);
    expect(callerId.codeExpiresAt).toEqual(new Date("2026-12-04T18:10:35Z"));
    expect(callerId.attemptsLeft).toBe(5);
    expect(callerId.idempotentReplay).toBe(false);
  });

  it("sends your key, leaves extension off when not named, and reads a replay", async () => {
    const calls = new Calls();
    server.use(
      http.post(`${ITEM_URL}/send-code`, async ({ request }) => {
        await calls.record(request);
        return HttpResponse.json({ data: CODE_SENT }, { headers: { "Idempotent-Replay": "true" } });
      }),
    );

    const callerId = await client().verifiedCallerIds.sendCode(CALLER_ID, { codeMethod: "text", idempotencyKey: "crm-4471-code" });

    expect(JSON.parse(calls.last.body)).toEqual({ codeMethod: "text" });
    expect(calls.last.request.headers.get("idempotency-key")).toBe("crm-4471-code");
    expect(callerId.idempotentReplay).toBe(true);
  });

  it("does not resend a caller ID that is already verified", async () => {
    const calls = new Calls();
    server.use(
      http.post(`${ITEM_URL}/send-code`, async ({ request }) => {
        await calls.record(request);
        return HttpResponse.json(
          { errors: [{ status: "409", code: "caller_id_already_verified", title: "Caller ID already verified" }] },
          { status: 409 },
        );
      }),
    );

    const error = await client()
      .verifiedCallerIds.sendCode(CALLER_ID, { codeMethod: "call" })
      .catch((caught: unknown) => caught);

    expect(error).toBeInstanceOf(ConflictError);
    expect((error as ConflictError).code).toBe("caller_id_already_verified");
    expect(calls.count).toBe(1);
  });

  it("maps code_not_deliverable to an UnprocessableEntityError naming the method", async () => {
    server.use(
      http.post(`${ITEM_URL}/send-code`, () =>
        HttpResponse.json(
          { errors: [{ status: "422", code: "code_not_deliverable", source: { pointer: "/codeMethod" } }] },
          { status: 422 },
        ),
      ),
    );

    const error = await client()
      .verifiedCallerIds.sendCode(CALLER_ID, { codeMethod: "text" })
      .catch((caught: unknown) => caught);

    expect(error).toBeInstanceOf(UnprocessableEntityError);
    expect((error as UnprocessableEntityError).code).toBe("code_not_deliverable");
    expect((error as UnprocessableEntityError).errors[0]?.source).toEqual({ pointer: "/codeMethod" });
  });

  it("throws a code limit whose Retry-After is past 60 seconds at once, with retryAfter", async () => {
    const calls = new Calls();
    server.use(
      http.post(`${ITEM_URL}/send-code`, async ({ request }) => {
        await calls.record(request);
        return HttpResponse.json(
          { errors: [{ status: "429", code: "rate_limited", meta: { limit: "number_daily", retryAfterSeconds: 3600 } }] },
          { status: 429, headers: { "Retry-After": "3600" } },
        );
      }),
    );

    const error = await client()
      .verifiedCallerIds.sendCode(CALLER_ID, { codeMethod: "call" })
      .catch((caught: unknown) => caught);

    expect(error).toBeInstanceOf(RateLimitError);
    expect((error as RateLimitError).retryAfter).toBe(3600);
    expect((error as RateLimitError).errors[0]?.meta).toMatchObject({ limit: "number_daily" });
    expect(calls.count).toBe(1);
  });
});

describe("verifiedCallerIds.verify", () => {
  it("sends the code as flat JSON with no key, and resends it after a 502", async () => {
    const calls = new Calls();
    server.use(
      http.post(`${ITEM_URL}/verify`, async ({ request }) => {
        await calls.record(request);
        if (calls.count === 1) {
          return HttpResponse.json(
            { errors: [{ status: "502", code: "verification_unavailable" }] },
            { status: 502, headers: { "Retry-After": "0" } },
          );
        }
        return HttpResponse.json({ data: VERIFIED });
      }),
    );

    const callerId = await client().verifiedCallerIds.verify(CALLER_ID, { code: "047193" });

    expect(calls.count).toBe(2);
    expect(JSON.parse(calls.at(0).body)).toEqual({ code: "047193" });
    expect(calls.at(1).body).toBe(calls.at(0).body);
    expect(calls.at(0).request.headers.get("content-type")).toBe("application/json");
    expect(calls.at(0).request.headers.has("idempotency-key")).toBe(false);
    expect(callerId.state).toBe("verified");
    expect(callerId.verifiedMethod).toBe("call");
  });

  it("does not resend a wrong code, and carries the tries left", async () => {
    const calls = new Calls();
    server.use(
      http.post(`${ITEM_URL}/verify`, async ({ request }) => {
        await calls.record(request);
        return HttpResponse.json(
          {
            errors: [
              { status: "422", code: "verification_code_wrong", source: { pointer: "/code" }, meta: { attemptsLeft: 3 } },
            ],
          },
          { status: 422 },
        );
      }),
    );

    const error = await client()
      .verifiedCallerIds.verify(CALLER_ID, { code: "111111" })
      .catch((caught: unknown) => caught);

    expect(error).toBeInstanceOf(UnprocessableEntityError);
    expect((error as UnprocessableEntityError).code).toBe("verification_code_wrong");
    expect((error as UnprocessableEntityError).errors[0]?.meta).toEqual({ attemptsLeft: 3 });
    expect(calls.count).toBe(1);
  });

  it("maps a closed code to a ConflictError, not resent", async () => {
    const calls = new Calls();
    server.use(
      http.post(`${ITEM_URL}/verify`, async ({ request }) => {
        await calls.record(request);
        return HttpResponse.json(
          { errors: [{ status: "409", code: "verification_code_closed", title: "No open code" }] },
          { status: 409 },
        );
      }),
    );

    const error = await client()
      .verifiedCallerIds.verify(CALLER_ID, { code: "407193" })
      .catch((caught: unknown) => caught);

    expect(error).toBeInstanceOf(ConflictError);
    expect((error as ConflictError).code).toBe("verification_code_closed");
    expect(calls.count).toBe(1);
  });
});
