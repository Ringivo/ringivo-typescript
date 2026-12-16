/**
 * Microsoft Teams calling on the WIRE. What the return value cannot show:
 *
 * - **Each create is a JSON:API document** with its parent as a
 *   relationship, sends only the members named, and is sent ONCE: the API
 *   takes no key on it, so a resend after a 5xx could make a second one.
 * - **`sendConsentLink()` is flat JSON with an `Idempotency-Key`**, the same
 *   key on its resend, so a resend sends the admin no second email.
 * - **A delete answers 202 with the resource `removing`, or 204** when the
 *   removal was already done, which resolves to `null`; it is resent after
 *   the 503 that says the removal was recorded but not queued.
 * - **The models read the relationships** (connection, trunk, SIP trunk,
 *   customer) and the number lists.
 */
import { HttpResponse, http } from "msw";
import { beforeEach, describe, expect, it } from "vitest";

import { Calls, mockServer } from "../tests/msw.js";
import { ConflictError, Ringivo } from "./index.js";

const BASE_URL = "https://api.yourprovider.example";
const CUSTOMER_ID = "0198c4a1-5e6f-7071-b283-4d5e6f708192";
const CONNECTION_ID = "0198c4a1-6f70-7182-8394-5e6f70819203";
const PBX_USER_ID = "0198c4a1-7081-7293-94a5-6f7081920314";
const TRUNK_ID = "0198c4a1-8192-73a4-a5b6-708192031425";
const SIP_TRUNK_ID = "0198c4a1-9203-74b5-b6c7-819203142536";
const TRUNK_USER_ID = "0198c4a1-a314-75c6-c7d8-920314253647";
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
    scopes: ["teams:read", "teams:write"],
  });
}

const CONNECTION = {
  type: "teams-connections",
  id: CONNECTION_ID,
  attributes: {
    status: "waiting_for_admin",
    consentsGranted: 0,
    adminEmail: "it@harbordental.example",
    linkSentAt: "2026-12-10T15:00:00Z",
    linkExpiresAt: "2026-12-17T15:00:00Z",
    failureReason: null,
    createdAt: "2026-12-10T14:00:00Z",
    updatedAt: "2026-12-10T15:00:00Z",
  },
  relationships: { customer: { data: { type: "customers", id: CUSTOMER_ID } } },
};

const PBX_USER = {
  type: "teams-pbx-users",
  id: PBX_USER_ID,
  attributes: {
    teamsUser: "d.whitfield@harbordental.example",
    extension: "102",
    number: "+14155550100",
    numberExtension: "102",
    status: "setting_up",
    readyAt: null,
    createdAt: "2026-12-11T10:00:00Z",
    updatedAt: "2026-12-11T10:00:00Z",
  },
  relationships: { teamsConnection: { data: { type: "teams-connections", id: CONNECTION_ID } } },
};

const TRUNK = {
  type: "teams-trunks",
  id: TRUNK_ID,
  attributes: {
    name: "Main",
    hostname: "harbor-7k2q9x.trunk.example",
    emergencyNumber: "+14155550100",
    status: "ready",
    createdAt: "2026-12-11T10:00:00Z",
    updatedAt: "2026-12-11T10:05:00Z",
  },
  relationships: {
    teamsConnection: { data: { type: "teams-connections", id: CONNECTION_ID } },
    sipTrunk: { data: { type: "sip-trunks", id: SIP_TRUNK_ID } },
  },
};

const TRUNK_USER = {
  type: "teams-trunk-users",
  id: TRUNK_USER_ID,
  attributes: {
    teamsUser: "main-menu@harbordental.example",
    kind: "auto_attendant",
    defaultNumber: "+14155550100",
    forwardedNumbers: ["+14155550101", "+14155550102"],
    status: "ready",
    readyAt: "2026-12-11T10:07:00Z",
    createdAt: "2026-12-11T10:06:00Z",
    updatedAt: "2026-12-11T10:07:00Z",
  },
  relationships: { teamsTrunk: { data: { type: "teams-trunks", id: TRUNK_ID } } },
};

const EMPTY_PAGE_META = { page: { size: 25, nextCursor: null } };

describe("teamsConnections", () => {
  it("creates with the customer as a relationship, sent once against a 503", async () => {
    const calls = new Calls();
    server.use(
      http.post(`${BASE_URL}/v1/teams-connections`, async ({ request }) => {
        await calls.record(request);
        return HttpResponse.json({ errors: [{ status: "503" }] }, { status: 503, headers: { "Retry-After": "0" } });
      }),
    );

    await expect(client().teamsConnections.create({ customer: CUSTOMER_ID })).rejects.toThrow();

    expect(calls.count).toBe(1);
    expect(calls.last.request.headers.get("Content-Type")).toBe(JSONAPI);
    expect(JSON.parse(calls.last.body)).toEqual({
      data: { type: "teams-connections", relationships: { customer: { data: { type: "customers", id: CUSTOMER_ID } } } },
    });
  });

  it("lists by customer and status, and reads every member", async () => {
    const calls = new Calls();
    server.use(
      http.get(`${BASE_URL}/v1/teams-connections`, async ({ request }) => {
        await calls.record(request);
        return HttpResponse.json({ data: [CONNECTION], meta: EMPTY_PAGE_META });
      }),
    );

    const page = await client().teamsConnections.list({ customer: CUSTOMER_ID, status: "waiting_for_admin" });

    expect(Object.fromEntries(calls.last.url.searchParams)).toEqual({
      "filter[customer]": CUSTOMER_ID,
      "filter[status]": "waiting_for_admin",
    });
    const [connection] = page.data;
    expect(connection).toMatchObject({
      id: CONNECTION_ID,
      status: "waiting_for_admin",
      consentsGranted: 0,
      adminEmail: "it@harbordental.example",
      failureReason: null,
      customerId: CUSTOMER_ID,
      idempotentReplay: null,
    });
    expect(connection?.linkExpiresAt).toEqual(new Date("2026-12-17T15:00:00Z"));
  });

  it("reads one with a GET on its path, and reads every member", async () => {
    const calls = new Calls();
    const failed = {
      ...CONNECTION,
      attributes: { ...CONNECTION.attributes, status: "failed", consentsGranted: 2, failureReason: "The route for calls could not be set up." },
    };
    server.use(
      http.get(`${BASE_URL}/v1/teams-connections/${CONNECTION_ID}`, async ({ request }) => {
        await calls.record(request);
        return HttpResponse.json({ data: failed });
      }),
    );

    const connection = await client().teamsConnections.get(CONNECTION_ID);

    expect(calls.count).toBe(1);
    expect(connection).toEqual({
      id: CONNECTION_ID,
      status: "failed",
      consentsGranted: 2,
      adminEmail: "it@harbordental.example",
      linkSentAt: new Date("2026-12-10T15:00:00Z"),
      linkExpiresAt: new Date("2026-12-17T15:00:00Z"),
      failureReason: "The route for calls could not be set up.",
      customerId: CUSTOMER_ID,
      createdAt: new Date("2026-12-10T14:00:00Z"),
      updatedAt: new Date("2026-12-10T15:00:00Z"),
      idempotentReplay: null,
      raw: failed,
    });
  });

  it("reads the connection a create answers", async () => {
    server.use(http.post(`${BASE_URL}/v1/teams-connections`, () => HttpResponse.json({ data: CONNECTION }, { status: 202 })));

    const connection = await client().teamsConnections.create({ customer: CUSTOMER_ID });

    expect(connection).toMatchObject({ id: CONNECTION_ID, status: "waiting_for_admin", customerId: CUSTOMER_ID });
  });

  it("sends the consent link as flat JSON with a fresh Idempotency-Key, the same on its resend", async () => {
    const calls = new Calls();
    server.use(
      http.post(`${BASE_URL}/v1/teams-connections/${CONNECTION_ID}/consent-link`, async ({ request }) => {
        await calls.record(request);
        if (calls.count === 1) {
          return HttpResponse.json({ errors: [{ status: "500" }] }, { status: 500, headers: { "Retry-After": "0" } });
        }
        return HttpResponse.json({ data: CONNECTION }, { status: 202 });
      }),
    );

    const connection = await client().teamsConnections.sendConsentLink(CONNECTION_ID, {
      adminEmail: "it@harbordental.example",
    });

    expect(calls.count).toBe(2);
    expect(JSON.parse(calls.at(0).body)).toEqual({ adminEmail: "it@harbordental.example" });
    expect(calls.at(0).request.headers.get("content-type")).toBe("application/json");
    const key = calls.at(0).request.headers.get("idempotency-key");
    expect(key).toMatch(/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/);
    expect(calls.at(1).request.headers.get("idempotency-key")).toBe(key);
    expect(connection.idempotentReplay).toBe(false);
  });

  it("sends your key and reads a replay", async () => {
    const calls = new Calls();
    server.use(
      http.post(`${BASE_URL}/v1/teams-connections/${CONNECTION_ID}/consent-link`, async ({ request }) => {
        await calls.record(request);
        return HttpResponse.json({ data: CONNECTION }, { status: 202, headers: { "Idempotent-Replay": "true" } });
      }),
    );

    const connection = await client().teamsConnections.sendConsentLink(CONNECTION_ID, {
      adminEmail: "it@harbordental.example",
      idempotencyKey: "crm-88-consent",
    });

    expect(calls.last.request.headers.get("idempotency-key")).toBe("crm-88-consent");
    expect(connection.idempotentReplay).toBe(true);
  });

  it("throws a connection still in use as a ConflictError, sent once", async () => {
    const calls = new Calls();
    server.use(
      http.delete(`${BASE_URL}/v1/teams-connections/${CONNECTION_ID}`, async ({ request }) => {
        await calls.record(request);
        return HttpResponse.json(
          { errors: [{ status: "409", code: "teams_connection_in_use", meta: { trunks: 1, users: 2 } }] },
          { status: 409 },
        );
      }),
    );

    const error = await client().teamsConnections.delete(CONNECTION_ID).catch((caught: unknown) => caught);

    expect(error).toBeInstanceOf(ConflictError);
    expect((error as ConflictError).code).toBe("teams_connection_in_use");
    expect(calls.count).toBe(1);
  });

  it("reads a delete answered 202 as the connection removing", async () => {
    server.use(
      http.delete(`${BASE_URL}/v1/teams-connections/${CONNECTION_ID}`, () =>
        HttpResponse.json({ data: { ...CONNECTION, attributes: { ...CONNECTION.attributes, status: "removing" } } }, { status: 202 }),
      ),
    );

    const connection = await client().teamsConnections.delete(CONNECTION_ID);

    expect(connection).toMatchObject({ id: CONNECTION_ID, status: "removing" });
  });
});

describe("teamsPbxUsers", () => {
  it("creates with the Teams user, the extension and the connection", async () => {
    const calls = new Calls();
    server.use(
      http.post(`${BASE_URL}/v1/teams-pbx-users`, async ({ request }) => {
        await calls.record(request);
        return HttpResponse.json({ data: PBX_USER }, { status: 202 });
      }),
    );

    const user = await client().teamsPbxUsers.create({
      teamsConnection: CONNECTION_ID,
      teamsUser: "d.whitfield@harbordental.example",
      extension: "102",
    });

    expect(JSON.parse(calls.last.body)).toEqual({
      data: {
        type: "teams-pbx-users",
        attributes: { teamsUser: "d.whitfield@harbordental.example", extension: "102" },
        relationships: { teamsConnection: { data: { type: "teams-connections", id: CONNECTION_ID } } },
      },
    });
    expect(user).toMatchObject({
      id: PBX_USER_ID,
      extension: "102",
      number: "+14155550100",
      numberExtension: "102",
      status: "setting_up",
      readyAt: null,
      teamsConnectionId: CONNECTION_ID,
    });
  });

  it("lists by connection and status", async () => {
    const calls = new Calls();
    server.use(
      http.get(`${BASE_URL}/v1/teams-pbx-users`, async ({ request }) => {
        await calls.record(request);
        return HttpResponse.json({ data: [PBX_USER], meta: EMPTY_PAGE_META });
      }),
    );

    const page = await client().teamsPbxUsers.list({
      customer: CUSTOMER_ID,
      teamsConnection: CONNECTION_ID,
      status: "ready",
      pageSize: 10,
    });

    expect(Object.fromEntries(calls.last.url.searchParams)).toEqual({
      "filter[customer]": CUSTOMER_ID,
      "filter[teamsConnection]": CONNECTION_ID,
      "filter[status]": "ready",
      "page[size]": "10",
    });
    expect(page.data.map((user) => user.id)).toEqual([PBX_USER_ID]);
  });

  it("resends a delete after the 503 that says the removal was not queued, and reads it removing", async () => {
    const calls = new Calls();
    server.use(
      http.delete(`${BASE_URL}/v1/teams-pbx-users/${PBX_USER_ID}`, async ({ request }) => {
        await calls.record(request);
        if (calls.count === 1) {
          return HttpResponse.json(
            { errors: [{ status: "503", code: "teams_removal_not_queued" }] },
            { status: 503, headers: { "Retry-After": "0" } },
          );
        }
        return HttpResponse.json(
          { data: { ...PBX_USER, attributes: { ...PBX_USER.attributes, status: "removing" } } },
          { status: 202 },
        );
      }),
    );

    const user = await client().teamsPbxUsers.delete(PBX_USER_ID);

    expect(calls.count).toBe(2);
    expect(user?.status).toBe("removing");
  });

  it("resolves a delete answered 204 to null", async () => {
    server.use(http.delete(`${BASE_URL}/v1/teams-pbx-users/${PBX_USER_ID}`, () => new HttpResponse(null, { status: 204 })));

    await expect(client().teamsPbxUsers.delete(PBX_USER_ID)).resolves.toBeNull();
  });

  it("reads one with a GET on its path, and reads every member", async () => {
    const calls = new Calls();
    const ready = { ...PBX_USER, attributes: { ...PBX_USER.attributes, status: "ready", readyAt: "2026-12-11T10:03:00Z" } };
    server.use(
      http.get(`${BASE_URL}/v1/teams-pbx-users/${PBX_USER_ID}`, async ({ request }) => {
        await calls.record(request);
        return HttpResponse.json({ data: ready });
      }),
    );

    const user = await client().teamsPbxUsers.get(PBX_USER_ID);

    expect(calls.count).toBe(1);
    expect(user).toEqual({
      id: PBX_USER_ID,
      teamsUser: "d.whitfield@harbordental.example",
      extension: "102",
      number: "+14155550100",
      numberExtension: "102",
      status: "ready",
      readyAt: new Date("2026-12-11T10:03:00Z"),
      teamsConnectionId: CONNECTION_ID,
      createdAt: new Date("2026-12-11T10:00:00Z"),
      updatedAt: new Date("2026-12-11T10:00:00Z"),
      raw: ready,
    });
  });
});

describe("a Teams create carries no key", () => {
  it.each([
    [
      "teamsPbxUsers",
      "teams-pbx-users",
      (c: Ringivo) => c.teamsPbxUsers.create({ teamsConnection: CONNECTION_ID, teamsUser: "a@b.example", extension: "103" }),
    ],
    ["teamsTrunks", "teams-trunks", (c: Ringivo) => c.teamsTrunks.create({ teamsConnection: CONNECTION_ID, name: "Main" })],
  ])("so %s.create() is sent once against a 503", async (_name, path, create) => {
    const calls = new Calls();
    server.use(
      http.post(`${BASE_URL}/v1/${path}`, async ({ request }) => {
        await calls.record(request);
        return HttpResponse.json({ errors: [{ status: "503" }] }, { status: 503, headers: { "Retry-After": "0" } });
      }),
    );

    await expect(create(client())).rejects.toThrow();

    expect(calls.count).toBe(1);
    expect(calls.last.request.headers.get("idempotency-key")).toBeNull();
  });
});

describe("teamsTrunks", () => {
  it("creates with the name, the emergency number and the connection, sent once", async () => {
    const calls = new Calls();
    server.use(
      http.post(`${BASE_URL}/v1/teams-trunks`, async ({ request }) => {
        await calls.record(request);
        return HttpResponse.json({ data: { ...TRUNK, attributes: { ...TRUNK.attributes, status: "setting_up" } } }, { status: 202 });
      }),
    );

    const trunk = await client().teamsTrunks.create({
      teamsConnection: CONNECTION_ID,
      name: "Main",
      emergencyNumber: null,
    });

    expect(calls.count).toBe(1);
    expect(JSON.parse(calls.last.body)).toEqual({
      data: {
        type: "teams-trunks",
        attributes: { name: "Main", emergencyNumber: null },
        relationships: { teamsConnection: { data: { type: "teams-connections", id: CONNECTION_ID } } },
      },
    });
    expect(trunk).toMatchObject({
      id: TRUNK_ID,
      hostname: "harbor-7k2q9x.trunk.example",
      status: "setting_up",
      teamsConnectionId: CONNECTION_ID,
      sipTrunkId: SIP_TRUNK_ID,
    });
  });

  it("leaves the emergency number off a create that does not name it", async () => {
    const calls = new Calls();
    server.use(
      http.post(`${BASE_URL}/v1/teams-trunks`, async ({ request }) => {
        await calls.record(request);
        return HttpResponse.json({ data: TRUNK }, { status: 202 });
      }),
    );

    await client().teamsTrunks.create({ teamsConnection: CONNECTION_ID, name: "Main" });

    expect(JSON.parse(calls.last.body).data.attributes).toEqual({ name: "Main" });
  });

  it("updates the emergency number with a PATCH naming the trunk, and resends it after a 500", async () => {
    const calls = new Calls();
    server.use(
      http.patch(`${BASE_URL}/v1/teams-trunks/${TRUNK_ID}`, async ({ request }) => {
        await calls.record(request);
        if (calls.count === 1) {
          return HttpResponse.json({ errors: [{ status: "500" }] }, { status: 500, headers: { "Retry-After": "0" } });
        }
        return HttpResponse.json({ data: { ...TRUNK, attributes: { ...TRUNK.attributes, emergencyNumber: "+14155550199" } } });
      }),
    );

    const trunk = await client().teamsTrunks.update(TRUNK_ID, { emergencyNumber: "+14155550199" });

    expect(calls.count).toBe(2);
    expect(JSON.parse(calls.last.body)).toEqual({
      data: { type: "teams-trunks", id: TRUNK_ID, attributes: { emergencyNumber: "+14155550199" } },
    });
    expect(trunk).toMatchObject({ id: TRUNK_ID, emergencyNumber: "+14155550199" });
  });

  it("reads one with a GET on its path, and reads every member", async () => {
    const calls = new Calls();
    server.use(
      http.get(`${BASE_URL}/v1/teams-trunks/${TRUNK_ID}`, async ({ request }) => {
        await calls.record(request);
        return HttpResponse.json({ data: TRUNK });
      }),
    );

    const trunk = await client().teamsTrunks.get(TRUNK_ID);

    expect(calls.count).toBe(1);
    expect(trunk).toEqual({
      id: TRUNK_ID,
      name: "Main",
      hostname: "harbor-7k2q9x.trunk.example",
      emergencyNumber: "+14155550100",
      status: "ready",
      teamsConnectionId: CONNECTION_ID,
      sipTrunkId: SIP_TRUNK_ID,
      createdAt: new Date("2026-12-11T10:00:00Z"),
      updatedAt: new Date("2026-12-11T10:05:00Z"),
      raw: TRUNK,
    });
  });

  it("reads a delete answered 202 as the trunk removing", async () => {
    server.use(
      http.delete(`${BASE_URL}/v1/teams-trunks/${TRUNK_ID}`, () =>
        HttpResponse.json({ data: { ...TRUNK, attributes: { ...TRUNK.attributes, status: "removing" } } }, { status: 202 }),
      ),
    );

    await expect(client().teamsTrunks.delete(TRUNK_ID)).resolves.toMatchObject({ id: TRUNK_ID, status: "removing" });
  });

  it("lists by connection, and resolves a delete answered 204 to null", async () => {
    const calls = new Calls();
    server.use(
      http.get(`${BASE_URL}/v1/teams-trunks`, async ({ request }) => {
        await calls.record(request);
        return HttpResponse.json({ data: [TRUNK], meta: EMPTY_PAGE_META });
      }),
      http.delete(`${BASE_URL}/v1/teams-trunks/${TRUNK_ID}`, () => new HttpResponse(null, { status: 204 })),
    );

    const page = await client().teamsTrunks.list({ teamsConnection: CONNECTION_ID });

    expect(Object.fromEntries(calls.last.url.searchParams)).toEqual({ "filter[teamsConnection]": CONNECTION_ID });
    expect(page.data[0]?.name).toBe("Main");
    await expect(client().teamsTrunks.delete(TRUNK_ID)).resolves.toBeNull();
  });
});

describe("teamsTrunkUsers", () => {
  it("creates with the kind and both number lists, sent once", async () => {
    const calls = new Calls();
    server.use(
      http.post(`${BASE_URL}/v1/teams-trunk-users`, async ({ request }) => {
        await calls.record(request);
        return HttpResponse.json(
          { errors: [{ status: "503", code: "teams_users_unavailable" }] },
          { status: 503, headers: { "Retry-After": "0" } },
        );
      }),
    );

    await expect(
      client().teamsTrunkUsers.create({
        teamsTrunk: TRUNK_ID,
        teamsUser: "main-menu@harbordental.example",
        kind: "auto_attendant",
        defaultNumber: "+14155550100",
        forwardedNumbers: ["+14155550101"],
      }),
    ).rejects.toThrow();

    expect(calls.count).toBe(1);
    expect(JSON.parse(calls.last.body)).toEqual({
      data: {
        type: "teams-trunk-users",
        attributes: {
          teamsUser: "main-menu@harbordental.example",
          kind: "auto_attendant",
          defaultNumber: "+14155550100",
          forwardedNumbers: ["+14155550101"],
        },
        relationships: { teamsTrunk: { data: { type: "teams-trunks", id: TRUNK_ID } } },
      },
    });
  });

  it("reads one with its numbers and its trunk", async () => {
    server.use(http.get(`${BASE_URL}/v1/teams-trunk-users/${TRUNK_USER_ID}`, () => HttpResponse.json({ data: TRUNK_USER })));

    const user = await client().teamsTrunkUsers.get(TRUNK_USER_ID);

    expect(user).toEqual({
      id: TRUNK_USER_ID,
      teamsUser: "main-menu@harbordental.example",
      kind: "auto_attendant",
      defaultNumber: "+14155550100",
      forwardedNumbers: ["+14155550101", "+14155550102"],
      status: "ready",
      readyAt: new Date("2026-12-11T10:07:00Z"),
      teamsTrunkId: TRUNK_ID,
      createdAt: new Date("2026-12-11T10:06:00Z"),
      updatedAt: new Date("2026-12-11T10:07:00Z"),
      raw: TRUNK_USER,
    });
  });

  it("reads the user a create answers, and resolves a delete answered 204 to null", async () => {
    server.use(
      http.post(`${BASE_URL}/v1/teams-trunk-users`, () => HttpResponse.json({ data: TRUNK_USER }, { status: 202 })),
      http.delete(`${BASE_URL}/v1/teams-trunk-users/${TRUNK_USER_ID}`, () => new HttpResponse(null, { status: 204 })),
    );

    const user = await client().teamsTrunkUsers.create({
      teamsTrunk: TRUNK_ID,
      teamsUser: "main-menu@harbordental.example",
      kind: "auto_attendant",
      defaultNumber: "+14155550100",
    });

    expect(user).toMatchObject({ id: TRUNK_USER_ID, teamsTrunkId: TRUNK_ID });
    await expect(client().teamsTrunkUsers.delete(TRUNK_USER_ID)).resolves.toBeNull();
  });

  it("lists by trunk and customer, and reads a delete answered 202 as removing", async () => {
    const calls = new Calls();
    server.use(
      http.get(`${BASE_URL}/v1/teams-trunk-users`, async ({ request }) => {
        await calls.record(request);
        return HttpResponse.json({ data: [TRUNK_USER], meta: EMPTY_PAGE_META });
      }),
      http.delete(`${BASE_URL}/v1/teams-trunk-users/${TRUNK_USER_ID}`, () =>
        HttpResponse.json({ data: { ...TRUNK_USER, attributes: { ...TRUNK_USER.attributes, status: "removing" } } }, { status: 202 }),
      ),
    );

    await client().teamsTrunkUsers.list({ teamsTrunk: TRUNK_ID, customer: CUSTOMER_ID });
    const removed = await client().teamsTrunkUsers.delete(TRUNK_USER_ID);

    expect(Object.fromEntries(calls.last.url.searchParams)).toEqual({
      "filter[customer]": CUSTOMER_ID,
      "filter[teamsTrunk]": TRUNK_ID,
    });
    expect(removed?.status).toBe("removing");
  });

  it("refuses an empty id before anything is sent", async () => {
    const calls = new Calls();
    server.use(
      http.get(`${BASE_URL}/v1/teams-trunk-users`, async ({ request }) => {
        await calls.record(request);
        return HttpResponse.json({ data: [], meta: EMPTY_PAGE_META });
      }),
    );

    await expect(client().teamsTrunkUsers.get("")).rejects.toThrow("a Teams trunk user id is required");
    expect(calls.count).toBe(0);
  });
});

type TeamsListCall = (c: Ringivo, options: { sort?: string; before?: string; pageSize?: number }) => AsyncIterable<{ id: string }>;

describe("a Teams list", () => {
  const lists: [string, string, { id: string }, TeamsListCall][] = [
    ["teamsConnections", "teams-connections", CONNECTION, (c, options) => c.teamsConnections.list(options)],
    ["teamsPbxUsers", "teams-pbx-users", PBX_USER, (c, options) => c.teamsPbxUsers.list(options)],
    ["teamsTrunks", "teams-trunks", TRUNK, (c, options) => c.teamsTrunks.list(options)],
    ["teamsTrunkUsers", "teams-trunk-users", TRUNK_USER, (c, options) => c.teamsTrunkUsers.list(options)],
  ];

  it.each(lists)("%s walks to the next page with page[after], keeping sort", async (_name, path, item, list) => {
    const calls = new Calls();
    server.use(
      http.get(`${BASE_URL}/v1/${path}`, async ({ request }) => {
        await calls.record(request);
        const nextCursor = calls.count === 1 ? "cursor-2" : null;
        return HttpResponse.json({ data: [item], meta: { page: { size: 1, nextCursor } } });
      }),
    );

    const ids: string[] = [];
    for await (const each of list(client(), { sort: "-createdAt", pageSize: 1 })) {
      ids.push(each.id);
    }

    expect(ids).toEqual([item.id, item.id]);
    expect(calls.all.map((call) => call.url.searchParams.get("page[after]"))).toEqual([null, "cursor-2"]);
    expect(calls.all.map((call) => call.url.searchParams.get("sort"))).toEqual(["-createdAt", "-createdAt"]);
  });

  it.each(lists)("%s sends before, and reads one page", async (_name, path, item, list) => {
    const calls = new Calls();
    server.use(
      http.get(`${BASE_URL}/v1/${path}`, async ({ request }) => {
        await calls.record(request);
        return HttpResponse.json({ data: [item], meta: { page: { size: 25, nextCursor: "cursor-2" } } });
      }),
    );

    const ids: string[] = [];
    for await (const each of list(client(), { before: "cursor-0" })) {
      ids.push(each.id);
    }

    expect(ids).toEqual([item.id]);
    expect(Object.fromEntries(calls.last.url.searchParams)).toEqual({ "page[before]": "cursor-0" });
  });
});
