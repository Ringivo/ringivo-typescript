/**
 * The BUILT package, loaded the two ways a consumer can load it.
 *
 * THIS FILE EXISTS BECAUSE EVERY OTHER TEST RUNS THE TYPESCRIPT SOURCE. Vitest
 * imports `src/`, so an ESM/CJS interop fault in the bundle is invisible to all
 * sixty of them — the suite is green and `require("ringivo")` throws on the
 * first line a consumer writes.
 *
 * That is not hypothetical. It shipped here in draft: `import createClient from
 * "openapi-fetch"` is the documented usage and works under ESM, but Node's
 * ESM-to-CJS interop rule gives a default import `module.exports` — so in the
 * CJS bundle `createClient` resolved to the module object and
 * `new Ringivo(...)` died with "is not a function". The fix was the named
 * `createPathBasedClient` export, which has no default to misresolve; this test
 * is what keeps it fixed.
 *
 * The CJS half is loaded with `createRequire`, because this test file is itself
 * an ES module.
 */
import { createRequire } from "node:module";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

import { beforeAll, describe, expect, it } from "vitest";

const require = createRequire(import.meta.url);

const DIST_ESM = fileURLToPath(new URL("../dist/index.js", import.meta.url));
const DIST_CJS = fileURLToPath(new URL("../dist/index.cjs", import.meta.url));
const TENANT_ID = "0198c4a1-3d4e-7f50-a1b2-c3d4e5f6a7b8";

interface Vector {
  secret: string;
  timestamp: number;
  body: string;
  header: string;
}

const VECTOR: Vector = JSON.parse(
  readFileSync(
    fileURLToPath(new URL("./fixtures/webhook-signature-vector.json", import.meta.url)),
    "utf8",
  ),
) as Vector;

/** The surface both entrypoints must present, named rather than inferred. */
interface Surface {
  Ringivo: new (options: {
    baseUrl: string;
    clientId: string;
    clientSecret: string;
    tenant: string;
    scopes: readonly string[];
  }) => {
    baseUrl: string;
    faxes: object;
    faxAccounts: object;
    faxAccountUsers: object;
    webhookEndpoints: object;
    webhookDeliveries: object;
    webhookTestDeliveries: object;
    pbx: { callRecords: object; subscribers: object; devices: object; voicemails: object; contacts: object };
    customers: object;
    regions: object;
    phoneNumbers: object;
    messages: object;
    inboundMessages: object;
    verifiedCallerIds: object;
    byotTrunks: object;
    outboundRoutes: object;
    teamsConnections: object;
    teamsPbxUsers: object;
    teamsTrunks: object;
    teamsTrunkUsers: object;
    request: unknown;
  };
  VERSION: string;
  SIGNATURE_HEADER: string;
  verifyWebhook: (
    payload: string,
    header: string,
    secret: string,
    options?: { now?: number },
  ) => void;
  SignatureVerificationError: new (message: string) => Error;
  parseMessageEvent: (payload: unknown) => { type: string | null };
  INBOUND_MESSAGE_EVENT_TYPES: readonly string[];
  OUTBOUND_MESSAGE_EVENT_TYPES: readonly string[];
  isRetryable: (error: unknown) => boolean;
  senderLabel: (text: string) => string;
}

async function load(kind: "esm" | "cjs"): Promise<Surface> {
  return kind === "esm"
    ? ((await import(DIST_ESM)) as unknown as Surface)
    : (require(DIST_CJS) as Surface);
}

describe("the built type declarations", () => {
  it.each(["index.d.ts", "index.d.cts"])(
    "%s marks CallRecord.hasRecording deprecated, so an editor strikes it through",
    (file) => {
      const declarations = readFileSync(
        fileURLToPath(new URL(`../dist/${file}`, import.meta.url)),
        "utf8",
      );

      expect(declarations).toMatch(
        /\/\*\*(?:(?!\*\/)[\s\S])*@deprecated Read `recordingStatus`(?:(?!\*\/)[\s\S])*\*\/\s*readonly hasRecording: boolean \| null;/,
      );
    },
  );
});

describe.each(["esm", "cjs"] as const)("the built %s entrypoint", (kind) => {
  // Pay the cold import of dist/ once, here, with its own budget: on a loaded host it took over the
  // default 5 s test timeout (seen 2026-10-23). Each test below then reuses the module cache and
  // times only its own work, whichever test runs first (`-t`, `.only` or a new test).
  beforeAll(async () => {
    await load(kind);
  }, 30_000);

  it("constructs a client", async () => {
    const { Ringivo, VERSION } = await load(kind);

    const client = new Ringivo({
      baseUrl: "https://api.yourprovider.example/",
      clientId: "id",
      clientSecret: "secret",
      tenant: TENANT_ID,
      scopes: ["fax:read"],
    });

    expect(client.baseUrl).toBe("https://api.yourprovider.example");
    expect(typeof client.request).toBe("function");
    expect(VERSION).toMatch(/^\d+\.\d+\.\d+$/);
  });

  it("exposes the whole fax surface", async () => {
    const { Ringivo } = await load(kind);

    const client = new Ringivo({
      baseUrl: "https://api.yourprovider.example",
      clientId: "id",
      clientSecret: "secret",
      tenant: TENANT_ID,
      scopes: ["fax:read"],
    });

    expect(
      Object.getOwnPropertyNames(Object.getPrototypeOf(client.faxes))
        .filter((name) => name !== "constructor")
        .sort(),
    ).toEqual([
      "cancel",
      "delete",
      "get",
      "list",
      "media",
      "mediaLink",
      "send",
      "thumbnail",
      "thumbnailLink",
      "update",
    ]);
  });

  it("exposes the whole fax-account surface", async () => {
    const { Ringivo } = await load(kind);

    const client = new Ringivo({
      baseUrl: "https://api.yourprovider.example",
      clientId: "id",
      clientSecret: "secret",
      tenant: TENANT_ID,
      scopes: ["fax:read"],
    });

    expect(
      Object.getOwnPropertyNames(Object.getPrototypeOf(client.faxAccounts))
        .filter((name) => name !== "constructor")
        .sort(),
    ).toEqual(["create", "delete", "get", "list", "numbers", "update"]);
  });

  it("exposes the whole fax-account-user surface", async () => {
    const { Ringivo } = await load(kind);

    const client = new Ringivo({
      baseUrl: "https://api.yourprovider.example",
      clientId: "id",
      clientSecret: "secret",
      tenant: TENANT_ID,
      scopes: ["fax:read"],
    });

    expect(
      Object.getOwnPropertyNames(Object.getPrototypeOf(client.faxAccountUsers))
        .filter((name) => name !== "constructor")
        .sort(),
    ).toEqual(["create", "delete", "get", "list"]);
  });

  it("exposes the whole webhook-endpoint surface", async () => {
    const { Ringivo } = await load(kind);

    const client = new Ringivo({
      baseUrl: "https://api.yourprovider.example",
      clientId: "id",
      clientSecret: "secret",
      tenant: TENANT_ID,
      scopes: ["webhooks:read"],
    });

    expect(
      Object.getOwnPropertyNames(Object.getPrototypeOf(client.webhookEndpoints))
        .filter((name) => name !== "constructor")
        .sort(),
    ).toEqual(["create", "delete", "get", "list", "rotateSecret", "sendTest", "update"]);
  });

  it("exposes the whole webhook-test-delivery surface", async () => {
    const { Ringivo } = await load(kind);

    const client = new Ringivo({
      baseUrl: "https://api.yourprovider.example",
      clientId: "id",
      clientSecret: "secret",
      tenant: TENANT_ID,
      scopes: ["webhooks:read"],
    });

    // Two reads and the wait for a pending result.
    expect(
      Object.getOwnPropertyNames(Object.getPrototypeOf(client.webhookTestDeliveries))
        .filter((name) => name !== "constructor")
        .sort(),
    ).toEqual(["get", "list", "wait"]);
  });

  it("exposes the whole webhook-delivery surface", async () => {
    const { Ringivo } = await load(kind);

    const client = new Ringivo({
      baseUrl: "https://api.yourprovider.example",
      clientId: "id",
      clientSecret: "secret",
      tenant: TENANT_ID,
      scopes: ["webhooks:read"],
    });

    expect(
      Object.getOwnPropertyNames(Object.getPrototypeOf(client.webhookDeliveries))
        .filter((name) => name !== "constructor")
        .sort(),
    ).toEqual(["get", "list"]);
  });

  it("exposes the whole phone-system surface", async () => {
    const { Ringivo } = await load(kind);

    const client = new Ringivo({
      baseUrl: "https://api.yourprovider.example",
      clientId: "id",
      clientSecret: "secret",
      tenant: TENANT_ID,
      scopes: ["pbx-users:read"],
    });

    // Five collections hung off one namespace. Two of them have an action:
    // `call()` on the subscribers, `requestTranscript()` on the call log.
    expect(
      Object.getOwnPropertyNames(Object.getPrototypeOf(client.pbx))
        .filter((name) => name !== "constructor")
        .sort(),
    ).toEqual([]);
    expect(Object.keys(client.pbx).sort()).toEqual(["callRecords", "contacts", "devices", "subscribers", "voicemails"]);
    expect(
      Object.getOwnPropertyNames(Object.getPrototypeOf(client.pbx.contacts))
        .filter((name) => name !== "constructor")
        .sort(),
    ).toEqual(["create", "delete", "get", "list", "update"]);
    expect(
      Object.getOwnPropertyNames(Object.getPrototypeOf(client.pbx.callRecords))
        .filter((name) => name !== "constructor")
        .sort(),
    ).toEqual([
      "downloadRecording",
      "get",
      "list",
      "recordings",
      "requestTranscript",
      "transcript",
      "transcripts",
    ]);
    expect(
      Object.getOwnPropertyNames(Object.getPrototypeOf(client.pbx.subscribers))
        .filter((name) => name !== "constructor")
        .sort(),
    ).toEqual(["call", "clearAppPage", "get", "getAppPage", "list", "setAppPage"]);
    expect(
      Object.getOwnPropertyNames(Object.getPrototypeOf(client.pbx.devices))
        .filter((name) => name !== "constructor")
        .sort(),
    ).toEqual(["get", "list"]);
    expect(
      Object.getOwnPropertyNames(Object.getPrototypeOf(client.pbx.voicemails))
        .filter((name) => name !== "constructor")
        .sort(),
    ).toEqual(["delete", "download", "get", "list", "save", "transcript"]);
  });

  it("exposes the whole customers surface", async () => {
    const { Ringivo } = await load(kind);

    const client = new Ringivo({
      baseUrl: "https://api.yourprovider.example",
      clientId: "id",
      clientSecret: "secret",
      tenant: TENANT_ID,
      scopes: ["customers:read"],
    });

    expect(
      Object.getOwnPropertyNames(Object.getPrototypeOf(client.customers))
        .filter((name) => name !== "constructor")
        .sort(),
    ).toEqual([
      "clearAppPage",
      "clearRoleAppPage",
      "create",
      "delete",
      "enablePbx",
      "get",
      "getAppPage",
      "getRoleAppPage",
      "list",
      "removePbx",
      "setAppPage",
      "setRoleAppPage",
      "update",
      "waitForPbx",
    ]);
    expect(
      Object.getOwnPropertyNames(Object.getPrototypeOf(client.regions))
        .filter((name) => name !== "constructor")
        .sort(),
    ).toEqual(["list"]);
    expect(
      Object.getOwnPropertyNames(Object.getPrototypeOf(client.phoneNumbers))
        .filter((name) => name !== "constructor")
        .sort(),
    ).toEqual([
      "assign",
      "get",
      "list",
      "removeOutboundCallerName",
      "route",
      "setOutboundCallerName",
      "unassign",
      "unroute",
      "update",
    ]);
  });

  it("exposes the caller ID, BYOT trunk and outbound route surfaces", async () => {
    const { Ringivo } = await load(kind);

    const client = new Ringivo({
      baseUrl: "https://api.yourprovider.example",
      clientId: "id",
      clientSecret: "secret",
      tenant: TENANT_ID,
      scopes: ["caller-ids:read", "byot-trunks:read", "outbound-routes:read"],
    });

    expect(
      Object.getOwnPropertyNames(Object.getPrototypeOf(client.verifiedCallerIds))
        .filter((name) => name !== "constructor")
        .sort(),
    ).toEqual(["create", "delete", "get", "list", "sendCode", "subscribers", "update", "verify"]);
    expect(
      Object.getOwnPropertyNames(Object.getPrototypeOf(client.byotTrunks))
        .filter((name) => name !== "constructor")
        .sort(),
    ).toEqual(["create", "delete", "get", "list", "update"]);
    expect(
      Object.getOwnPropertyNames(Object.getPrototypeOf(client.outboundRoutes))
        .filter((name) => name !== "constructor")
        .sort(),
    ).toEqual([
      "check",
      "create",
      "delete",
      "deleteEmergencyRoute",
      "get",
      "getEmergencyRoute",
      "list",
      "replace",
      "setEmergencyRoute",
      "update",
    ]);
  });

  it("exposes the Teams calling surfaces", async () => {
    const { Ringivo } = await load(kind);

    const client = new Ringivo({
      baseUrl: "https://api.yourprovider.example",
      clientId: "id",
      clientSecret: "secret",
      tenant: TENANT_ID,
      scopes: ["teams:read"],
    });

    const surface = (namespace: object): string[] =>
      Object.getOwnPropertyNames(Object.getPrototypeOf(namespace))
        .filter((name) => name !== "constructor")
        .sort();
    expect(surface(client.teamsConnections)).toEqual(["create", "delete", "get", "list", "sendConsentLink"]);
    expect(surface(client.teamsPbxUsers)).toEqual(["create", "delete", "get", "list"]);
    expect(surface(client.teamsTrunks)).toEqual(["create", "delete", "get", "list", "update"]);
    expect(surface(client.teamsTrunkUsers)).toEqual(["create", "delete", "get", "list"]);
  });

  it("exposes the whole messaging surface", async () => {
    const { Ringivo } = await load(kind);

    const client = new Ringivo({
      baseUrl: "https://api.yourprovider.example",
      clientId: "id",
      clientSecret: "secret",
      tenant: TENANT_ID,
      scopes: ["messages:record", "numbers:read"],
    });

    expect(
      Object.getOwnPropertyNames(Object.getPrototypeOf(client.messages))
        .filter((name) => name !== "constructor")
        .sort(),
    ).toEqual(["record"]);
    expect(
      Object.getOwnPropertyNames(Object.getPrototypeOf(client.inboundMessages))
        .filter((name) => name !== "constructor")
        .sort(),
    ).toEqual(["downloadMedia", "get", "list"]);
  });

  it("parses a message event, routes it, and makes a label", async () => {
    const {
      parseMessageEvent,
      INBOUND_MESSAGE_EVENT_TYPES,
      OUTBOUND_MESSAGE_EVENT_TYPES,
      isRetryable,
      senderLabel,
    } = await load(kind);

    expect(parseMessageEvent({ type: "message.failed", data: {} }).type).toBe("message.failed");
    expect(parseMessageEvent("not an object").type).toBeNull();
    expect(INBOUND_MESSAGE_EVENT_TYPES).toEqual(["message.received"]);
    expect(OUTBOUND_MESSAGE_EVENT_TYPES).toHaveLength(3);
    expect(isRetryable(new Error("x"))).toBe(false);
    expect(senderLabel("  Dana \n Smith ")).toBe("Dana Smith");
  });

  it("verifies the server's own vector, and refuses a tampered body", async () => {
    const { verifyWebhook, SignatureVerificationError, SIGNATURE_HEADER } = await load(kind);

    expect(SIGNATURE_HEADER).toBe("Ringivo-Signature");
    expect(() =>
      verifyWebhook(VECTOR.body, VECTOR.header, VECTOR.secret, { now: VECTOR.timestamp }),
    ).not.toThrow();
    expect(() =>
      verifyWebhook(`${VECTOR.body} `, VECTOR.header, VECTOR.secret, { now: VECTOR.timestamp }),
    ).toThrow(SignatureVerificationError);
  });
});
