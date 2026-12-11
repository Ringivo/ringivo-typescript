/**
 * Outbound routes and the emergency route on the WIRE. What the return value
 * cannot show:
 *
 * - **`list({ prefix: "" })` sends an EMPTY filter**, which finds the
 *   default route — not no filter at all.
 * - **A create carries an `Idempotency-Key`**; `replace()` sends the whole
 *   list as one PUT, `[]` included.
 * - **`check()` is resent** on a transient failure (it changes nothing), and
 *   reads a match and no match.
 * - **`getEmergencyRoute()` answers `null`** for `data: null`.
 */
import { HttpResponse, http } from "msw";
import { beforeEach, describe, expect, it } from "vitest";

import { Calls, mockServer } from "../tests/msw.js";
import { ConflictError, Ringivo, UnprocessableEntityError } from "./index.js";

const BASE_URL = "https://api.yourprovider.example";
const ROUTE_ID = "0198c4a1-7a8b-7c9d-8e0f-1a2b3c4d5e6f";
const TRUNK_ID = "0198c4a1-2b3c-7d4e-8f50-1a2b3c4d5e6f";
const SECOND_TRUNK_ID = "0198c4a1-3c4d-7e5f-9061-2b3c4d5e6f70";
const COLLECTION_URL = `${BASE_URL}/v1/outbound-routes`;
const ITEM_URL = `${COLLECTION_URL}/${ROUTE_ID}`;
const EMERGENCY_URL = `${COLLECTION_URL}/emergency`;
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
    scopes: ["outbound-routes:read", "outbound-routes:write"],
  });
}

const ROUTE = {
  type: "outbound-routes",
  id: ROUTE_ID,
  attributes: {
    prefix: "1629",
    entries: [TRUNK_ID, SECOND_TRUNK_ID],
    note: "Nashville",
    createdAt: "2026-12-09T15:04:05.000000Z",
    updatedAt: "2026-12-09T15:04:05.000000Z",
  },
};

describe("outboundRoutes", () => {
  it("sends an empty prefix filter for the default route, and the trunk filter", async () => {
    const calls = new Calls();
    server.use(
      http.get(COLLECTION_URL, async ({ request }) => {
        await calls.record(request);
        return HttpResponse.json({ data: [ROUTE], meta: { page: { size: 25, nextCursor: null } } });
      }),
    );

    const page = await client().outboundRoutes.list({ prefix: "", trunk: TRUNK_ID });

    expect(calls.last.url.search).toBe(`?filter[prefix]=&filter[trunk]=${TRUNK_ID}`);
    expect(page.data[0]).toMatchObject({ prefix: "1629", entries: [TRUNK_ID, SECOND_TRUNK_ID], note: "Nashville" });
  });

  it("creates with an Idempotency-Key and leaves note off when not named", async () => {
    const calls = new Calls();
    server.use(
      http.post(COLLECTION_URL, async ({ request }) => {
        await calls.record(request);
        return HttpResponse.json({ data: ROUTE }, { status: 201 });
      }),
    );

    await client().outboundRoutes.create({ prefix: "1629", entries: [TRUNK_ID] });
    await client().outboundRoutes.create({ prefix: "1630", entries: [TRUNK_ID], note: null, idempotencyKey: "route-1630" });

    expect(JSON.parse(calls.at(0).body)).toEqual({
      data: { type: "outbound-routes", attributes: { prefix: "1629", entries: [TRUNK_ID] } },
    });
    expect(calls.at(0).request.headers.get("content-type")).toBe(JSONAPI);
    expect(calls.at(0).request.headers.get("idempotency-key")).toMatch(/^[0-9a-f-]{36}$/);
    expect(JSON.parse(calls.at(1).body).data.attributes).toEqual({ prefix: "1630", entries: [TRUNK_ID], note: null });
    expect(calls.at(1).request.headers.get("idempotency-key")).toBe("route-1630");
  });

  it("maps a prefix that has a route to a ConflictError", async () => {
    server.use(
      http.post(COLLECTION_URL, () =>
        HttpResponse.json(
          { errors: [{ status: "409", code: "outbound_route_exists", source: { pointer: "/data/attributes/prefix" } }] },
          { status: 409 },
        ),
      ),
    );

    const error = await client()
      .outboundRoutes.create({ prefix: "1407", entries: [TRUNK_ID] })
      .catch((caught: unknown) => caught);

    expect(error).toBeInstanceOf(ConflictError);
    expect((error as ConflictError).code).toBe("outbound_route_exists");
  });

  it("updates sparsely and refuses an empty update", async () => {
    const calls = new Calls();
    server.use(
      http.patch(ITEM_URL, async ({ request }) => {
        await calls.record(request);
        return HttpResponse.json({ data: ROUTE });
      }),
    );

    await client().outboundRoutes.update(ROUTE_ID, { entries: [SECOND_TRUNK_ID] });

    expect(JSON.parse(calls.last.body)).toEqual({
      data: { type: "outbound-routes", id: ROUTE_ID, attributes: { entries: [SECOND_TRUNK_ID] } },
    });
    await expect(client().outboundRoutes.update(ROUTE_ID, {})).rejects.toThrow(/at least one field/);
    expect(calls.count).toBe(1);
  });

  it("replaces every prefix route in one PUT and reads the counts", async () => {
    const calls = new Calls();
    server.use(
      http.put(COLLECTION_URL, async ({ request }) => {
        await calls.record(request);
        return HttpResponse.json({ meta: { created: 1, changed: 0, deleted: 2, unchanged: 1 } });
      }),
    );

    const result = await client().outboundRoutes.replace([
      { prefix: "1629", entries: [TRUNK_ID] },
      { prefix: "1630", entries: [SECOND_TRUNK_ID, TRUNK_ID], note: "Nashville" },
    ]);
    await client().outboundRoutes.replace([]);

    expect(calls.at(0).request.method).toBe("PUT");
    expect(JSON.parse(calls.at(0).body)).toEqual({
      data: [
        { type: "outbound-routes", attributes: { prefix: "1629", entries: [TRUNK_ID] } },
        { type: "outbound-routes", attributes: { prefix: "1630", entries: [SECOND_TRUNK_ID, TRUNK_ID], note: "Nashville" } },
      ],
    });
    expect(JSON.parse(calls.at(1).body)).toEqual({ data: [] });
    expect(result).toMatchObject({ created: 1, changed: 0, deleted: 2, unchanged: 1 });
  });

  it("refuses a bad replace item with an UnprocessableEntityError naming it", async () => {
    server.use(
      http.put(COLLECTION_URL, () =>
        HttpResponse.json(
          { errors: [{ status: "422", code: "validation_failed", source: { pointer: "/data/1/attributes/prefix" } }] },
          { status: 422 },
        ),
      ),
    );

    const error = await client()
      .outboundRoutes.replace([{ prefix: "1629", entries: [TRUNK_ID] }, { prefix: "911", entries: [TRUNK_ID] }])
      .catch((caught: unknown) => caught);

    expect(error).toBeInstanceOf(UnprocessableEntityError);
    expect((error as UnprocessableEntityError).errors[0]?.source).toEqual({ pointer: "/data/1/attributes/prefix" });
  });

  it("checks a number, resends the check after a 503, and reads the matching route", async () => {
    const calls = new Calls();
    server.use(
      http.post(`${COLLECTION_URL}/check`, async ({ request }) => {
        await calls.record(request);
        if (calls.count === 1) {
          return HttpResponse.json({ errors: [{ status: "503" }] }, { status: 503, headers: { "Retry-After": "0" } });
        }
        return HttpResponse.json({
          data: {
            type: "outbound-route-checks",
            id: "16292589668",
            attributes: {
              number: "+16292589668",
              prefix: "1629",
              entries: [{ kind: "trunk", trunk: TRUNK_ID, name: "Example carrier", active: false }],
            },
          },
        });
      }),
    );

    const check = await client().outboundRoutes.check("+16292589668");

    expect(calls.count).toBe(2);
    expect(JSON.parse(calls.at(0).body)).toEqual({
      data: { type: "outbound-route-checks", attributes: { number: "+16292589668" } },
    });
    expect(check.prefix).toBe("1629");
    expect(check.entries).toHaveLength(1);
    expect(check.entries?.[0]).toMatchObject({ kind: "trunk", trunkId: TRUNK_ID, name: "Example carrier", active: false });
  });

  it("reads a check that matches no route as a null prefix", async () => {
    server.use(
      http.post(`${COLLECTION_URL}/check`, () =>
        HttpResponse.json({
          data: { type: "outbound-route-checks", id: "14155550100", attributes: { number: "+14155550100", prefix: null, entries: [] } },
        }),
      ),
    );

    const check = await client().outboundRoutes.check("14155550100");

    expect(check.prefix).toBeNull();
    expect(check.entries).toEqual([]);
    expect(check.id).toBe("14155550100");
  });
});

describe("the emergency route", () => {
  it("reads none as null, and a route when there is one", async () => {
    let route: object | null = null;
    server.use(http.get(EMERGENCY_URL, () => HttpResponse.json({ data: route })));

    const none = await client().outboundRoutes.getEmergencyRoute();
    route = {
      type: "outbound-emergency-routes",
      id: "5f0c6a2e-1d2b-5c3d-9e4f-0a1b2c3d4e5f",
      attributes: {
        entries: [TRUNK_ID, SECOND_TRUNK_ID],
        callerFormat: "e164",
        createdAt: "2026-12-09T15:04:05.000000Z",
        updatedAt: "2026-12-09T15:04:05.000000Z",
      },
    };
    const set = await client().outboundRoutes.getEmergencyRoute();

    expect(none).toBeNull();
    expect(set?.entries).toEqual([TRUNK_ID, SECOND_TRUNK_ID]);
    expect(set?.callerFormat).toBe("e164");
  });

  it("sets the whole route with a PUT and removes it with a DELETE", async () => {
    const calls = new Calls();
    server.use(
      http.put(EMERGENCY_URL, async ({ request }) => {
        await calls.record(request);
        return HttpResponse.json({
          data: {
            type: "outbound-emergency-routes",
            id: "5f0c6a2e-1d2b-5c3d-9e4f-0a1b2c3d4e5f",
            attributes: { entries: [TRUNK_ID], callerFormat: "digits" },
          },
        });
      }),
      http.delete(EMERGENCY_URL, async ({ request }) => {
        await calls.record(request);
        return new HttpResponse(null, { status: 204 });
      }),
    );

    const route = await client().outboundRoutes.setEmergencyRoute({ entries: [TRUNK_ID], callerFormat: "digits" });
    await client().outboundRoutes.deleteEmergencyRoute();

    expect(calls.all.map((call) => call.request.method)).toEqual(["PUT", "DELETE"]);
    expect(JSON.parse(calls.at(0).body)).toEqual({
      data: { type: "outbound-emergency-routes", attributes: { entries: [TRUNK_ID], callerFormat: "digits" } },
    });
    expect(route.callerFormat).toBe("digits");
  });
});
