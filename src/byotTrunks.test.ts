/**
 * BYOT trunks on the WIRE. What the return value cannot show:
 *
 * - **A create carries an `Idempotency-Key`** (a trunk is charged monthly),
 *   the same one on its resend, and only the members named, plus the
 *   spec's `active` default. The other spec defaults (`dedicatedAddresses`,
 *   `transport`, `skipCertificateCheck`) are NOT spelled: the API refuses
 *   `skipCertificateCheck` on an inbound trunk even when it is `false`.
 * - **An update is sparse**: `null` is sent as `null` (it clears), and
 *   `undefined` is not sent at all.
 * - **The model reads the nested members**: addresses, peers, sources,
 *   headers, and the trunk-wide transport and address mode.
 */
import { HttpResponse, http } from "msw";
import { beforeEach, describe, expect, it } from "vitest";

import { Calls, mockServer } from "../tests/msw.js";
import { ConflictError, PermissionDeniedError, Ringivo } from "./index.js";

const BASE_URL = "https://api.yourprovider.example";
const TRUNK_ID = "0198c4a1-2b3c-7d4e-8f50-1a2b3c4d5e6f";
const COLLECTION_URL = `${BASE_URL}/v1/byot-trunks`;
const ITEM_URL = `${COLLECTION_URL}/${TRUNK_ID}`;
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
    scopes: ["byot-trunks:read", "byot-trunks:write"],
  });
}

const OUTBOUND = {
  type: "byot-trunks",
  id: TRUNK_ID,
  attributes: {
    name: "Example carrier",
    direction: "outbound",
    label: "r-7k2m9q4x1c",
    hostname: "r-7k2m9q4x1c.byot.example",
    dedicatedAddresses: true,
    transport: "tls",
    skipCertificateCheck: true,
    addresses: [
      { region: "us-east", address: "192.0.2.10" },
      { region: "us-west", address: "192.0.2.20" },
    ],
    peers: [{ host: "sip.carrier.example", port: 5061 }],
    sources: [],
    calledNumberFormat: "+e164",
    callingNumberFormat: "e164",
    username: "acct-77",
    hasPassword: true,
    relayHeaders: ["X-Account-*"],
    staticHeaders: { "X-Caller-Id-Restricted": "{P-Asserted-Identity}" },
    active: true,
    createdAt: "2026-12-01T10:00:00.000000Z",
    updatedAt: "2026-12-02T10:00:00.000000Z",
  },
};

describe("byotTrunks", () => {
  it("lists by direction and reads the nested members", async () => {
    const calls = new Calls();
    server.use(
      http.get(COLLECTION_URL, async ({ request }) => {
        await calls.record(request);
        return HttpResponse.json({ data: [OUTBOUND], meta: { page: { size: 25, nextCursor: null } } });
      }),
    );

    const page = await client().byotTrunks.list({ direction: "outbound" });

    expect(Object.fromEntries(calls.last.url.searchParams)).toEqual({ "filter[direction]": "outbound" });
    const [trunk] = page.data;
    expect(trunk?.addresses?.map((address) => [address.region, address.address])).toEqual([
      ["us-east", "192.0.2.10"],
      ["us-west", "192.0.2.20"],
    ]);
    expect(trunk?.peers?.[0]).toMatchObject({ host: "sip.carrier.example", port: 5061 });
    expect(trunk?.hostname).toBe("r-7k2m9q4x1c.byot.example");
    expect(trunk?.dedicatedAddresses).toBe(true);
    expect(trunk?.transport).toBe("tls");
    expect(trunk?.skipCertificateCheck).toBe(true);
    expect(trunk?.sources).toEqual([]);
    expect(trunk?.staticHeaders).toEqual({ "X-Caller-Id-Restricted": "{P-Asserted-Identity}" });
    expect(trunk?.relayHeaders).toEqual(["X-Account-*"]);
    expect(trunk?.hasPassword).toBe(true);
    expect(trunk?.updatedAt).toEqual(new Date("2026-12-02T10:00:00Z"));
  });

  it("creates with a fresh Idempotency-Key, sends the same key on its resend, and only the named members", async () => {
    const calls = new Calls();
    server.use(
      http.post(COLLECTION_URL, async ({ request }) => {
        await calls.record(request);
        if (calls.count === 1) {
          return HttpResponse.json({ errors: [{ status: "500" }] }, { status: 500, headers: { "Retry-After": "0" } });
        }
        return HttpResponse.json({ data: OUTBOUND }, { status: 201 });
      }),
    );

    const trunk = await client().byotTrunks.create({
      name: "Example carrier",
      direction: "outbound",
      dedicatedAddresses: true,
      transport: "tls",
      skipCertificateCheck: false,
      peers: [{ host: "sip.carrier.example", port: 5061 }],
      calledNumberFormat: "+e164",
    });

    expect(calls.count).toBe(2);
    expect(JSON.parse(calls.at(0).body)).toEqual({
      data: {
        type: "byot-trunks",
        attributes: {
          name: "Example carrier",
          direction: "outbound",
          dedicatedAddresses: true,
          transport: "tls",
          skipCertificateCheck: false,
          peers: [{ host: "sip.carrier.example", port: 5061 }],
          calledNumberFormat: "+e164",
          active: true,
        },
      },
    });
    expect(calls.at(0).request.headers.get("content-type")).toBe(JSONAPI);
    const key = calls.at(0).request.headers.get("idempotency-key");
    expect(key).toMatch(/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/);
    expect(calls.at(1).request.headers.get("idempotency-key")).toBe(key);
    expect(trunk.id).toBe(TRUNK_ID);
  });

  it("sends your own key, and an inbound trunk's sources", async () => {
    const calls = new Calls();
    server.use(
      http.post(COLLECTION_URL, async ({ request }) => {
        await calls.record(request);
        return HttpResponse.json({ data: OUTBOUND }, { status: 201 });
      }),
    );

    await client().byotTrunks.create({
      name: "Example carrier inbound",
      direction: "inbound",
      sources: ["198.51.100.0/28", "198.51.100.77"],
      active: false,
      idempotencyKey: "trunk-inbound-1",
    });

    expect(calls.last.request.headers.get("idempotency-key")).toBe("trunk-inbound-1");
    // No `skipCertificateCheck`, `dedicatedAddresses` or `transport`: none was named.
    expect(JSON.parse(calls.last.body).data.attributes).toEqual({
      name: "Example carrier inbound",
      direction: "inbound",
      sources: ["198.51.100.0/28", "198.51.100.77"],
      active: false,
    });
  });

  it("reads a trunk on the shared addresses with no addresses of its own", async () => {
    const shared = {
      ...OUTBOUND,
      attributes: { ...OUTBOUND.attributes, dedicatedAddresses: false, transport: "udp", addresses: null },
    };
    server.use(http.get(ITEM_URL, () => HttpResponse.json({ data: shared })));

    const trunk = await client().byotTrunks.get(TRUNK_ID);

    expect(trunk.dedicatedAddresses).toBe(false);
    expect(trunk.addresses).toBeNull();
    expect(trunk.transport).toBe("udp");
  });

  it("updates sparsely: null clears, undefined is not sent, and an empty update is refused", async () => {
    const calls = new Calls();
    server.use(
      http.patch(ITEM_URL, async ({ request }) => {
        await calls.record(request);
        return HttpResponse.json({ data: OUTBOUND });
      }),
    );

    await client().byotTrunks.update(TRUNK_ID, { username: null, active: false, transport: "tcp" });

    expect(JSON.parse(calls.last.body)).toEqual({
      data: { type: "byot-trunks", id: TRUNK_ID, attributes: { username: null, active: false, transport: "tcp" } },
    });
    await expect(client().byotTrunks.update(TRUNK_ID, {})).rejects.toThrow(/at least one field/);
    expect(calls.count).toBe(1);
  });

  it("maps a trunk in a route to a ConflictError with the count, and a managed trunk to a 403", async () => {
    server.use(
      http.delete(ITEM_URL, () =>
        HttpResponse.json(
          { errors: [{ status: "409", code: "byot_trunk_in_route", meta: { routes: 3 } }] },
          { status: 409 },
        ),
      ),
      http.patch(ITEM_URL, () =>
        HttpResponse.json({ errors: [{ status: "403", code: "byot_trunk_staff_managed" }] }, { status: 403 }),
      ),
    );

    const conflict = await client()
      .byotTrunks.delete(TRUNK_ID)
      .catch((caught: unknown) => caught);
    const denied = await client()
      .byotTrunks.update(TRUNK_ID, { name: "x" })
      .catch((caught: unknown) => caught);

    expect(conflict).toBeInstanceOf(ConflictError);
    expect((conflict as ConflictError).code).toBe("byot_trunk_in_route");
    expect((conflict as ConflictError).errors[0]?.meta).toEqual({ routes: 3 });
    expect(denied).toBeInstanceOf(PermissionDeniedError);
    expect((denied as PermissionDeniedError).code).toBe("byot_trunk_staff_managed");
  });
});
