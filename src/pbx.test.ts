/**
 * The phone-system surface, asserted on the WIRE.
 *
 * Seven calls, six of them reads, so most of the job is the query string and
 * the object built from the answer — neither of which is observable from a
 * return value alone. Three things here are worth more than the usual
 * round-trip check:
 *
 * - **The wire is camelCase on this surface**: `filter[startedAfter]`,
 *   `displayName`, and the recordings and transcripts documents' `byteSize`,
 *   `contentUrl` and `expiresAt`. The kebab-case names the API dropped on
 *   2026-09-29 are not read.
 * - **`false` is a value, not an absence.** `registered: false` and
 *   `includeHidden: false` are the halves of those filters somebody actually
 *   wants — expired registrations, and the default hidden-records behaviour
 *   stated explicitly. A serialiser that drops falsy query members would turn
 *   both into "no filter at all" and answer 200 with the wrong rows, so the
 *   literal `"false"` is asserted rather than assumed.
 * - **A PBX subscriber's timestamps are STRINGS.** Every other model in this package
 *   parses `createdAt` into a `Date`, and these two deliberately do not; a
 *   test that only checked the value would pass against a `Date` built from
 *   the same text.
 */
import { HttpResponse, http } from "msw";
import { beforeEach, describe, expect, expectTypeOf, it } from "vitest";

import { Calls, mockServer } from "../tests/msw.js";
import {
  ApiError,
  NotFoundError,
  RecordingAudioMissingError,
  Ringivo,
  TranscriptRequestLimitedError,
  TranscriptionCappedError,
} from "./index.js";
import type { components } from "./_generated/schema.js";

const BASE_URL = "https://api.yourprovider.example";
const TOKEN_URL = `${BASE_URL}/oauth/token`;

const CALL_RECORDS_URL = `${BASE_URL}/v1/pbx/call-records`;
const PBX_USERS_URL = `${BASE_URL}/v1/pbx/subscribers`;
const PBX_DEVICES_URL = `${BASE_URL}/v1/pbx/devices`;

const CALL_RECORD_ID = "e4837703-48c1-5c9e-8699-bbaafb17bb84";
const PBX_USER_ID = "6f98cc5d-5248-5100-9967-8606e2993077";
const PBX_DEVICE_ID = "92e7c8b3-9d9f-5286-86ac-f0d0c035e6c0";
const CUSTOMER_ID = "0198c4a1-2b3c-7d4e-8f50-1a2b3c4d5e6f";
const CALL_ID = "0198c4a1-b425-7601-92e3-0405060708a9";

const CALL_RECORD_URL = `${CALL_RECORDS_URL}/${CALL_RECORD_ID}`;
const CALL_RECORD_RECORDINGS_URL = `${CALL_RECORD_URL}/recordings`;
const CALL_RECORD_TRANSCRIPTS_URL = `${CALL_RECORD_URL}/transcripts`;
const RECORDING_ID = "0198c9aa-1111-7000-8000-0000000000b1";
const CALL_RECORD_TRANSCRIPT_URL = `${CALL_RECORD_TRANSCRIPTS_URL}/${RECORDING_ID}`;
const PBX_USER_URL = `${PBX_USERS_URL}/${PBX_USER_ID}`;
const PBX_DEVICE_URL = `${PBX_DEVICES_URL}/${PBX_DEVICE_ID}`;
const PLACE_CALL_URL = `${PBX_USERS_URL}/${PBX_USER_ID}/calls`;

const JSONAPI = "application/vnd.api+json";

const server = mockServer();

beforeEach(() => {
  server.use(
    http.post(TOKEN_URL, () =>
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
    scopes: [
      "pbx-call-records:read",
      "pbx-transcripts:read",
      "pbx-users:read",
      "pbx-calls:write",
    ],
  });
}

function callRecordResource(attributeOverrides: Record<string, unknown> = {}): object {
  return {
    type: "call-records",
    id: CALL_RECORD_ID,
    attributes: {
      direction: "inbound",
      disposition: "answered",
      tenantId: "0198c4a1-3d4e-7f50-a1b2-c3d4e5f6a7b8",
      domain: "acme.example",
      territory: "reseller-1",
      fromNumber: "+13025556789",
      fromExtension: null,
      fromName: "Dr Bell",
      toNumber: "+14075550101",
      dialedNumber: "+14075550101",
      routedByExtension: null,
      answeringExtension: "101",
      startedAt: "2026-09-12T14:00:00+00:00",
      answeredAt: "2026-09-12T14:00:04+00:00",
      releasedAt: "2026-09-12T14:01:04+00:00",
      durationSeconds: 64,
      talkSeconds: 60,
      releaseCode: "16",
      releaseText: "Normal Clearing",
      hasRecording: true,
      recordingStatus: "available",
      transcriptStatus: "none",
      hidden: false,
      ...attributeOverrides,
    },
    relationships: {
      customer: { data: { type: "customers", id: CUSTOMER_ID } },
      fromSubscriber: { data: null },
      toSubscriber: { data: { type: "subscribers", id: PBX_USER_ID } },
    },
  };
}

/**
 * One `recordings` resource object, KEBAB-CASE attributes and all — this
 * document's own spelling, unlike the camelCase of `callRecordResource`.
 */
function recordingResource(
  attributeOverrides: Record<string, unknown> = {},
  resourceId: string = RECORDING_ID,
): object {
  return {
    type: "recordings",
    id: resourceId,
    attributes: {
      duration: 64,
      byteSize: 512000,
      sha256: "a".repeat(64),
      superseded: false,
      contentUrl: `${BASE_URL}/v1/pbx/recordings-content/signed-token`,
      expiresAt: "2026-09-12T15:00:00Z",
      contentType: "audio/webm",
      recordingStatus: "available",
      callRecordId: CALL_RECORD_ID,
      ...attributeOverrides,
    },
  };
}

/** One `transcripts` resource object in the `ready` state. */
function transcriptResource(
  attributeOverrides: Record<string, unknown> = {},
  resourceId: string = RECORDING_ID,
): object {
  return {
    type: "transcripts",
    id: resourceId,
    attributes: {
      status: "ready",
      language: "en-US",
      duration: 64,
      transcriptStatus: "available",
      callRecordId: CALL_RECORD_ID,
      ...attributeOverrides,
    },
  };
}

function pbxUserResource(attributeOverrides: Record<string, unknown> = {}): object {
  return {
    type: "subscribers",
    id: PBX_USER_ID,
    attributes: {
      user: "101",
      domain: "acme.example",
      displayName: "Ann Perkins",
      firstName: "Ann",
      lastName: "Perkins",
      email: "ann@acme.example",
      scope: "Basic User",
      group: "sales",
      site: "HQ",
      presence: "open",
      callerIdNumber: "+14075550101",
      callerIdName: "Ann Perkins",
      timeZone: "US/Eastern",
      createdAt: "2026-01-02 03:04:05",
      updatedAt: "2026-09-01 10:00:00",
      kind: "user",
      ...attributeOverrides,
    },
    relationships: {
      customer: { data: { type: "customers", id: CUSTOMER_ID } },
      devices: { data: [{ type: "devices", id: PBX_DEVICE_ID }] },
    },
  };
}

function pbxDeviceResource(attributeOverrides: Record<string, unknown> = {}): object {
  return {
    type: "devices",
    id: PBX_DEVICE_ID,
    attributes: {
      aor: "sip:101@acme.example",
      user: "101",
      domain: "acme.example",
      mode: "register",
      userAgent: "Polycom/6.4.2",
      contact: "sip:101@198.51.100.7:5060",
      transport: "udp",
      receivedFrom: "198.51.100.7:5060",
      registeredAt: "2026-09-14 08:00:00",
      registrationExpiresAt: "2026-09-14 09:00:00",
      registered: true,
      autoAnswer: false,
      createdAt: "2026-01-02 03:04:05",
      ...attributeOverrides,
    },
    relationships: {
      customer: { data: { type: "customers", id: CUSTOMER_ID } },
      subscriber: { data: { type: "subscribers", id: PBX_USER_ID } },
    },
  };
}

function errorBody(status: number, code: string, detail: string, source?: object): object {
  return { errors: [{ status: String(status), code, title: code, detail, ...(source ?? {}) }] };
}

describe("callRecords.list", () => {
  it("spells every filter the way this surface spells them — camelCase", async () => {
    const calls = new Calls();
    server.use(
      http.get(CALL_RECORDS_URL, async ({ request }) => {
        await calls.record(request);
        return HttpResponse.json({ data: [] });
      }),
    );

    await client().pbx.callRecords.list({
      customer: CUSTOMER_ID,
      startedAfter: "2026-09-01T00:00:00Z",
      startedBefore: "2026-09-30T23:59:59Z",
      direction: "internal",
      subscriber: PBX_USER_ID,
      callId: CALL_ID,
      includeHidden: true,
      pageSize: 100,
      after: "0198c4a1-cursor",
    });

    const params = calls.last.url.searchParams;

    expect(params.get("filter[customer]")).toBe(CUSTOMER_ID);
    expect(params.get("filter[startedAfter]")).toBe("2026-09-01T00:00:00Z");
    expect(params.get("filter[startedBefore]")).toBe("2026-09-30T23:59:59Z");
    expect(params.get("filter[direction]")).toBe("internal");
    expect(params.get("filter[subscriber]")).toBe(PBX_USER_ID);
    expect(params.get("filter[callId]")).toBe(CALL_ID);
    expect(params.get("filter[includeHidden]")).toBe("true");
    expect(params.has("filter[user]")).toBe(false);
    expect(params.has("fields[call-records]")).toBe(false);
    expect(params.get("page[size]")).toBe("100");
    expect(params.get("page[after]")).toBe("0198c4a1-cursor");
    // An unset filter is absent, not empty.
    expect(params.has("page[before]")).toBe(false);
    expect(calls.last.request.headers.get("Accept")).toBe(JSONAPI);
  });

  it("sends includeHidden: false as a value rather than dropping it", async () => {
    // `false` is falsy, and a serialiser that skipped it would send NO
    // includeHidden filter — which happens to be the same behaviour here, so
    // this assertion is about the wire staying explicit rather than about the
    // rows. The `registered` filter below is the one where the two differ.
    const calls = new Calls();
    server.use(
      http.get(CALL_RECORDS_URL, async ({ request }) => {
        await calls.record(request);
        return HttpResponse.json({ data: [] });
      }),
    );

    await client().pbx.callRecords.list({ includeHidden: false });

    expect(calls.last.url.searchParams.get("filter[includeHidden]")).toBe("false");
  });

  it("asks for the extended tier as one comma-joined fields[call-records]", async () => {
    const calls = new Calls();
    server.use(
      http.get(CALL_RECORDS_URL, async ({ request }) => {
        await calls.record(request);
        return HttpResponse.json({ data: [] });
      }),
    );

    await client().pbx.callRecords.list({ fields: ["direction", "startedAt", "vendorId"] });
    await client().pbx.callRecords.list({ fields: [] });

    expect(calls.count).toBe(2);
    expect(calls.all[0]?.url.searchParams.get("fields[call-records]")).toBe(
      "direction,startedAt,vendorId",
    );
    // An empty list is "the standard tier", the member left off.
    expect(calls.last.url.searchParams.has("fields[call-records]")).toBe(false);
  });

  it("sends no filter at all when none was named", async () => {
    const calls = new Calls();
    server.use(
      http.get(CALL_RECORDS_URL, async ({ request }) => {
        await calls.record(request);
        return HttpResponse.json({ data: [] });
      }),
    );

    await client().pbx.callRecords.list();

    // The DENOMINATOR: the call happened, and its query is empty.
    expect(calls.count).toBe(1);
    expect([...calls.last.url.searchParams.keys()]).toEqual([]);
  });

  it("sends no disposition filter, which the API refuses with a 400", async () => {
    // `filter[disposition]` was withdrawn from the API, and a list that still
    // sent it would be refused outright. The option is gone from the type —
    // the directive below fails `tsc --noEmit` the day it comes back — and
    // this assertion is the runtime half: a JavaScript caller who still
    // passes it must not reach the wire with it.
    const calls = new Calls();
    server.use(
      http.get(CALL_RECORDS_URL, async ({ request }) => {
        await calls.record(request);
        return HttpResponse.json({ data: [] });
      }),
    );

    // @ts-expect-error disposition is no longer a call-record filter
    await client().pbx.callRecords.list({ disposition: "missed", direction: "inbound" });

    // The DENOMINATOR: the request went out and carried the filter that IS
    // still supported.
    expect(calls.count).toBe(1);
    expect(calls.last.url.searchParams.get("filter[direction]")).toBe("inbound");
    expect(calls.last.url.searchParams.has("filter[disposition]")).toBe(false);
  });

  it("finds a click-to-dial call's records by the id call() answered", async () => {
    // The join: the `id` of the 202 goes back out, unchanged, as
    // `filter[callId]`.
    const calls = new Calls();
    server.use(
      http.post(PLACE_CALL_URL, () =>
        HttpResponse.json(
          {
            data: {
              type: "calls",
              id: CALL_ID,
              attributes: { destination: "+13025556789", status: "requested" },
            },
          },
          { status: 202 },
        ),
      ),
      http.get(CALL_RECORDS_URL, async ({ request }) => {
        await calls.record(request);
        return HttpResponse.json({ data: [callRecordResource({ hidden: false })] });
      }),
    );

    const ringivo = client();
    const call = await ringivo.pbx.subscribers.call(PBX_USER_ID, { destination: "+13025556789" });
    const page = await ringivo.pbx.callRecords.list({ callId: call.id });

    expect(calls.count).toBe(1);
    expect([...calls.last.url.searchParams.entries()]).toEqual([["filter[callId]", CALL_ID]]);
    expect(page.data).toHaveLength(1);
  });

  it("walks backward from a cursor", async () => {
    const calls = new Calls();
    server.use(
      http.get(CALL_RECORDS_URL, async ({ request }) => {
        await calls.record(request);
        return HttpResponse.json({ data: [] });
      }),
    );

    await client().pbx.callRecords.list({ before: "0198c4a1-earlier" });

    expect(calls.last.url.searchParams.get("page[before]")).toBe("0198c4a1-earlier");
    expect(calls.last.url.searchParams.has("page[after]")).toBe(false);
  });

  it("reads the records and the nextCursor from meta.page", async () => {
    server.use(
      http.get(CALL_RECORDS_URL, () =>
        HttpResponse.json({
          data: [callRecordResource()],
          links: { next: `${CALL_RECORDS_URL}?page%5Bafter%5D=0198c4a1-next` },
          meta: { page: { size: 25, nextCursor: "0198c4a1-next" } },
        }),
      ),
    );

    const page = await client().pbx.callRecords.list();

    expect(page.data).toHaveLength(1);
    expect(page.data[0]?.id).toBe(CALL_RECORD_ID);
    expect(page.nextCursor).toBe("0198c4a1-next");
    expect(page.nextUrl).toContain("page%5Bafter%5D");
    expect(Object.isFrozen(page)).toBe(true);
  });

  it("has no next cursor on the last page", async () => {
    server.use(
      http.get(CALL_RECORDS_URL, () =>
        HttpResponse.json({
          data: [callRecordResource()],
          meta: { page: { size: 25, nextCursor: null } },
        }),
      ),
    );

    const page = await client().pbx.callRecords.list();

    expect(page.nextCursor).toBeNull();
    expect(page.nextUrl).toBeNull();
  });
});

describe("callRecords.get", () => {
  it("reads the standard tier into the public object", async () => {
    server.use(http.get(CALL_RECORD_URL, () => HttpResponse.json({ data: callRecordResource() })));

    const record = await client().pbx.callRecords.get(CALL_RECORD_ID);

    expect(record.id).toBe(CALL_RECORD_ID);
    expect(record.direction).toBe("inbound");
    expect(record.disposition).toBe("answered");
    expect(record.tenantId).toBe("0198c4a1-3d4e-7f50-a1b2-c3d4e5f6a7b8");
    expect(record.domain).toBe("acme.example");
    expect(record.territory).toBe("reseller-1");
    expect(record.fromNumber).toBe("+13025556789");
    expect(record.fromExtension).toBeNull();
    expect(record.fromName).toBe("Dr Bell");
    expect(record.toNumber).toBe("+14075550101");
    expect(record.dialedNumber).toBe("+14075550101");
    expect(record.routedByExtension).toBeNull();
    expect(record.answeringExtension).toBe("101");
    expect(record.durationSeconds).toBe(64);
    expect(record.talkSeconds).toBe(60);
    expect(record.releaseCode).toBe("16");
    expect(record.releaseText).toBe("Normal Clearing");
    expect(record.hidden).toBe(false);
    expect(record.recordingStatus).toBe("available");
    expect(record.transcriptStatus).toBe("none");
    // Deprecated, and still read off the wire until the API stops serving it.
    expect(record.hasRecording).toBe(true);
    // The extended tier was not asked for, so it is null — by design.
    expect(record.vendorId).toBeNull();
    expect(record.rawRequestUser).toBeNull();
    expect(Object.isFrozen(record)).toBe(true);
  });

  it("reads the key of the voicemail the call left, and null when the record names none", async () => {
    const voicemailKey = "vm-20260912140004000001-6cc082866aafdc5dee7a480c2d339c76";
    server.use(http.get(CALL_RECORD_URL, () => HttpResponse.json({ data: callRecordResource({ voicemailKey }) })));
    const named = await client().pbx.callRecords.get(CALL_RECORD_ID);

    server.use(http.get(CALL_RECORD_URL, () => HttpResponse.json({ data: callRecordResource({ voicemailKey: null }) })));
    const unnamed = await client().pbx.callRecords.get(CALL_RECORD_ID);

    server.use(http.get(CALL_RECORD_URL, () => HttpResponse.json({ data: callRecordResource() })));
    const absent = await client().pbx.callRecords.get(CALL_RECORD_ID);

    expect(named.voicemailKey).toBe(voicemailKey);
    expect(unnamed.voicemailKey).toBeNull();
    expect(absent.voicemailKey).toBeNull();
  });

  it("reads every extended member when the server sent them", async () => {
    server.use(
      http.get(CALL_RECORD_URL, () =>
        HttpResponse.json({
          data: callRecordResource({
            vendorId: "20260912000000000001c0ffee0123456789abcdef",
            origCallId: "orig-1",
            termCallId: "term-1",
            byAction: "forward",
            terminatedTo: "sip:101@acme.example",
            codec: "PCMU",
            hostname: "core1-usw1a",
            rawFromUri: "sip:+13025556789@carrier.example",
            rawFromUser: "13025556789",
            rawToUser: "101",
            rawRequestUser: "14075550101",
          }),
        }),
      ),
    );

    const record = await client().pbx.callRecords.get(CALL_RECORD_ID);

    expect(record.vendorId).toBe("20260912000000000001c0ffee0123456789abcdef");
    expect(record.origCallId).toBe("orig-1");
    expect(record.termCallId).toBe("term-1");
    expect(record.byAction).toBe("forward");
    expect(record.terminatedTo).toBe("sip:101@acme.example");
    expect(record.codec).toBe("PCMU");
    expect(record.hostname).toBe("core1-usw1a");
    expect(record.rawFromUri).toBe("sip:+13025556789@carrier.example");
    expect(record.rawFromUser).toBe("13025556789");
    expect(record.rawToUser).toBe("101");
    expect(record.rawRequestUser).toBe("14075550101");
  });

  it("parses the three instants, which ARE RFC 3339 on this resource", async () => {
    server.use(http.get(CALL_RECORD_URL, () => HttpResponse.json({ data: callRecordResource() })));

    const record = await client().pbx.callRecords.get(CALL_RECORD_ID);

    expect(record.startedAt).toBeInstanceOf(Date);
    expect(record.startedAt?.toISOString()).toBe("2026-09-12T14:00:00.000Z");
    expect(record.answeredAt?.toISOString()).toBe("2026-09-12T14:00:04.000Z");
    expect(record.releasedAt?.toISOString()).toBe("2026-09-12T14:01:04.000Z");
  });

  it("reads a missed call's absent answer time as null", async () => {
    server.use(
      http.get(CALL_RECORD_URL, () =>
        HttpResponse.json({
          data: callRecordResource({
            direction: "inbound",
            disposition: "missed",
            answeredAt: null,
            talkSeconds: 0,
          }),
        }),
      ),
    );

    const record = await client().pbx.callRecords.get(CALL_RECORD_ID);

    expect(record.disposition).toBe("missed");
    expect(record.answeredAt).toBeNull();
    expect(record.talkSeconds).toBe(0);
  });

  it.each(["none", "processing", "available", "failed", "archived"])(
    "reads recordingStatus %s as served, a word this SDK does not know included",
    async (recordingStatus) => {
      server.use(
        http.get(CALL_RECORD_URL, () =>
          HttpResponse.json({ data: callRecordResource({ recordingStatus }) }),
        ),
      );

      const record = await client().pbx.callRecords.get(CALL_RECORD_ID);

      expect(record.recordingStatus).toBe(recordingStatus);
    },
  );

  it.each(["none", "requested", "processing", "available", "failed", "archived", null])(
    "reads transcriptStatus %s as served — null without pbx-transcripts:read",
    async (transcriptStatus) => {
      server.use(
        http.get(CALL_RECORD_URL, () =>
          HttpResponse.json({ data: callRecordResource({ transcriptStatus }) }),
        ),
      );

      const record = await client().pbx.callRecords.get(CALL_RECORD_ID);

      expect(record.transcriptStatus).toBe(transcriptStatus);
    },
  );

  it("reads no status, rather than a guess, from a record that carries none", async () => {
    server.use(
      http.get(CALL_RECORD_URL, () =>
        HttpResponse.json({
          data: callRecordResource({ recordingStatus: undefined, transcriptStatus: undefined }),
        }),
      ),
    );

    const record = await client().pbx.callRecords.get(CALL_RECORD_ID);

    expect(record.recordingStatus).toBeNull();
    expect(record.transcriptStatus).toBeNull();
  });

  it("pins the status vocabularies to the spec's", () => {
    // Checked by `npm run typecheck`, not at run time: a spec sync that adds
    // or renames a word fails here rather than in a caller's switch.
    type Schemas = components["schemas"];
    expectTypeOf<NonNullable<Schemas["CallRecordAttributes"]["recordingStatus"]>>().toEqualTypeOf<
      "none" | "processing" | "available" | "failed"
    >();
    expectTypeOf<Schemas["CallRecordAttributes"]["transcriptStatus"]>().toEqualTypeOf<
      "none" | "requested" | "processing" | "available" | "failed" | null | undefined
    >();
    expectTypeOf<
      NonNullable<Schemas["RecordingAttributes"]["recordingStatus"]>
    >().toEqualTypeOf<"available">();
    expectTypeOf<NonNullable<Schemas["RecordingAttributes"]["contentType"]>>().toEqualTypeOf<
      "audio/webm" | "audio/wav"
    >();
    expectTypeOf<NonNullable<Schemas["TranscriptAttributes"]["transcriptStatus"]>>().toEqualTypeOf<
      "none" | "requested" | "processing" | "available" | "failed"
    >();
  });

  it("passes a direction word this SDK does not know straight through", async () => {
    // The switch records ONE integer carrying direction and disposition, and
    // an integer the API has no word for is published as its own digits. The
    // model is `string` for exactly this, so a vocabulary that grows at the
    // switch's end never erases a call.
    server.use(
      http.get(CALL_RECORD_URL, () =>
        HttpResponse.json({ data: callRecordResource({ direction: "9" }) }),
      ),
    );

    const record = await client().pbx.callRecords.get(CALL_RECORD_ID);

    expect(record.direction).toBe("9");
  });

  it("reads both legs' subscriber relationships, and a null linkage as null", async () => {
    server.use(http.get(CALL_RECORD_URL, () => HttpResponse.json({ data: callRecordResource() })));

    const record = await client().pbx.callRecords.get(CALL_RECORD_ID);

    expect(record.customerId).toBe(CUSTOMER_ID);
    // An outside caller has no extension, so this leg resolves to nothing.
    expect(record.fromSubscriberId).toBeNull();
    expect(record.toSubscriberId).toBe(PBX_USER_ID);
  });

  it("serves a hidden record, which the list leaves out", async () => {
    server.use(
      http.get(CALL_RECORD_URL, () =>
        HttpResponse.json({ data: callRecordResource({ hidden: true }) }),
      ),
    );

    const record = await client().pbx.callRecords.get(CALL_RECORD_ID);

    expect(record.hidden).toBe(true);
  });

  it("keeps a call record id inside its own path segment", async () => {
    const calls = new Calls();
    server.use(
      http.get(`${BASE_URL}/*`, async ({ request }) => {
        await calls.record(request);
        return HttpResponse.json({ data: callRecordResource() });
      }),
    );

    await client().pbx.callRecords.get("../../faxes/secret");

    expect(calls.last.url.pathname).toBe("/v1/pbx/call-records/..%2F..%2Ffaxes%2Fsecret");
  });

  it("refuses an empty id rather than reading the whole collection", async () => {
    await expect(client().pbx.callRecords.get("")).rejects.toThrow(
      /a call record id is required/,
    );
  });

  it("raises a typed 404 for a record outside the caller's domains", async () => {
    server.use(
      http.get(CALL_RECORD_URL, () =>
        HttpResponse.json(errorBody(404, "not_found", "No such record."), { status: 404 }),
      ),
    );

    await expect(client().pbx.callRecords.get(CALL_RECORD_ID)).rejects.toBeInstanceOf(ApiError);
    await expect(client().pbx.callRecords.get(CALL_RECORD_ID)).rejects.toMatchObject({
      statusCode: 404,
      code: "not_found",
    });
  });

  it("surfaces the 400 a range wider than 13 months is refused with", async () => {
    server.use(
      http.get(CALL_RECORDS_URL, () =>
        HttpResponse.json(
          {
            errors: [
              {
                status: "400",
                code: "bad_query",
                title: "Bad query",
                detail: "The date range may not be wider than 13 months.",
                source: { parameter: "filter[started-after]" },
                meta: { filter: { maxMonths: 13 } },
              },
            ],
          },
          { status: 400 },
        ),
      ),
    );

    await expect(
      client().pbx.callRecords.list({ startedAfter: "2020-01-01T00:00:00Z" }),
    ).rejects.toMatchObject({ statusCode: 400, code: "bad_query" });
  });
});

describe("callRecords.recordings", () => {
  it("reads a camelCase document into a plain array of frozen objects", async () => {
    server.use(
      http.get(CALL_RECORD_RECORDINGS_URL, () =>
        HttpResponse.json({ data: [recordingResource()] }),
      ),
    );

    const recordings = await client().pbx.callRecords.recordings(CALL_RECORD_ID);

    expect(Array.isArray(recordings)).toBe(true);
    expect(recordings).toHaveLength(1);
    const [recording] = recordings;
    expect(recording?.id).toBe(RECORDING_ID);
    expect(Object.keys(recording ?? {})).not.toContain("cccId");
    expect(recording?.duration).toBe(64);
    expect(recording?.byteSize).toBe(512000);
    expect(recording?.sha256).toBe("a".repeat(64));
    expect(recording?.superseded).toBe(false);
    expect(recording?.contentUrl).toBe(`${BASE_URL}/v1/pbx/recordings-content/signed-token`);
    expect(recording?.expiresAt?.toISOString()).toBe("2026-09-12T15:00:00.000Z");
    expect(recording?.contentType).toBe("audio/webm");
    expect(recording?.recordingStatus).toBe("available");
    expect(recording?.callRecordId).toBe(CALL_RECORD_ID);
    expect(Object.isFrozen(recording)).toBe(true);
  });

  it.each(["audio/webm", "audio/wav"])("reads contentType %s as served", async (contentType) => {
    server.use(
      http.get(CALL_RECORD_RECORDINGS_URL, () =>
        HttpResponse.json({ data: [recordingResource({ contentType })] }),
      ),
    );

    const [recording] = await client().pbx.callRecords.recordings(CALL_RECORD_ID);

    expect(recording?.contentType).toBe(contentType);
  });

  it("does not read the kebab-case names the API dropped", async () => {
    server.use(
      http.get(CALL_RECORD_RECORDINGS_URL, () =>
        HttpResponse.json({
          data: [
            recordingResource({
              byteSize: undefined,
              contentUrl: undefined,
              expiresAt: undefined,
              "byte-size": 512000,
              "content-url": `${BASE_URL}/v1/pbx/recordings-content/signed-token`,
              "expires-at": "2026-09-12T15:00:00Z",
            }),
          ],
        }),
      ),
    );

    const [recording] = await client().pbx.callRecords.recordings(CALL_RECORD_ID);

    expect(recording?.byteSize).toBeNull();
    expect(recording?.contentUrl).toBeNull();
    expect(recording?.expiresAt).toBeNull();
  });

  it("reads a null callRecordId when the owning record cannot be named", async () => {
    // Null when that record is in a domain the credential cannot read, or
    // the phone system has not written it yet.
    server.use(
      http.get(CALL_RECORD_RECORDINGS_URL, () =>
        HttpResponse.json({ data: [recordingResource({ callRecordId: null })] }),
      ),
    );

    const [recording] = await client().pbx.callRecords.recordings(CALL_RECORD_ID);

    expect(recording?.callRecordId).toBeNull();
  });

  it("returns every capture in the server's own order", async () => {
    // Vendor key order `(call_id, ccc_id)`, not chronological — this client
    // does not reorder what the server sent.
    const secondId = "0198c9aa-1111-7000-8000-0000000000b2";
    server.use(
      http.get(CALL_RECORD_RECORDINGS_URL, () =>
        HttpResponse.json({
          data: [
            recordingResource(),
            recordingResource({ "ccc-id": "00b2" }, secondId),
          ],
        }),
      ),
    );

    const recordings = await client().pbx.callRecords.recordings(CALL_RECORD_ID);

    expect(recordings.map((recording) => recording.id)).toEqual([RECORDING_ID, secondId]);
  });

  it("returns an empty array rather than an error when there are no captures", async () => {
    server.use(http.get(CALL_RECORD_RECORDINGS_URL, () => HttpResponse.json({ data: [] })));

    const recordings = await client().pbx.callRecords.recordings(CALL_RECORD_ID);

    expect(recordings).toEqual([]);
  });

  it("keeps a call record id inside its own path segment", async () => {
    const calls = new Calls();
    server.use(
      http.get(`${BASE_URL}/*`, async ({ request }) => {
        await calls.record(request);
        return HttpResponse.json({ data: [recordingResource()] });
      }),
    );

    await client().pbx.callRecords.recordings("../../faxes/secret");

    expect(calls.last.url.pathname).toBe(
      "/v1/pbx/call-records/..%2F..%2Ffaxes%2Fsecret/recordings",
    );
  });

  it("refuses an empty id rather than reading the whole collection", async () => {
    await expect(client().pbx.callRecords.recordings("")).rejects.toThrow(
      /a call record id is required/,
    );
  });

  it("raises a typed 404 for a call outside the caller's domains", async () => {
    server.use(
      http.get(CALL_RECORD_RECORDINGS_URL, () =>
        HttpResponse.json(errorBody(404, "not_found", "No such record."), { status: 404 }),
      ),
    );

    await expect(client().pbx.callRecords.recordings(CALL_RECORD_ID)).rejects.toMatchObject({
      statusCode: 404,
      code: "not_found",
    });
  });
});

describe("callRecords.transcripts", () => {
  it("reads the ready state into a plain array of camelCase objects", async () => {
    server.use(
      http.get(CALL_RECORD_TRANSCRIPTS_URL, () =>
        HttpResponse.json({ data: [transcriptResource()] }),
      ),
    );

    const transcripts = await client().pbx.callRecords.transcripts(CALL_RECORD_ID);

    expect(transcripts).toHaveLength(1);
    const [transcript] = transcripts;
    expect(transcript?.id).toBe(RECORDING_ID);
    expect(transcript?.status).toBe("ready");
    expect(transcript?.language).toBe("en-US");
    expect(transcript?.duration).toBe(64);
    expect(transcript?.transcriptStatus).toBe("available");
    expect(transcript?.callRecordId).toBe(CALL_RECORD_ID);
    expect(Object.isFrozen(transcript)).toBe(true);
  });

  it("names no speech-to-text service, even when an older API sends one", async () => {
    // The API removed `provider` and `model` on 2026-10-01 (0.16.0 here).
    // An API from before that still sends them: they stay in `raw` and
    // reach no member, so no code path can hand them to a caller.
    server.use(
      http.get(CALL_RECORD_TRANSCRIPTS_URL, () =>
        HttpResponse.json({
          data: [transcriptResource({ provider: "some-service", model: "some-model" })],
        }),
      ),
    );

    const [transcript] = await client().pbx.callRecords.transcripts(CALL_RECORD_ID);

    expect(transcript).toBeDefined();
    expect(Object.keys(transcript ?? {})).not.toContain("provider");
    expect(Object.keys(transcript ?? {})).not.toContain("model");
    const attributes = (transcript?.raw as { attributes: Record<string, unknown> }).attributes;
    expect(attributes["provider"]).toBe("some-service");
  });

  it("reads a failed transcript that may be asked for again", async () => {
    // The one case where `status` and `transcriptStatus` differ.
    server.use(
      http.get(CALL_RECORD_TRANSCRIPTS_URL, () =>
        HttpResponse.json({
          data: [transcriptResource({ status: "not_requested", transcriptStatus: "failed" })],
        }),
      ),
    );

    const [transcript] = await client().pbx.callRecords.transcripts(CALL_RECORD_ID);

    expect(transcript?.status).toBe("not_requested");
    expect(transcript?.transcriptStatus).toBe("failed");
  });

  it("reads the pending state with every other field null", async () => {
    // A capture with no words yet is still an ITEM in this collection —
    // `status: "pending"` and every field below it null — so a caller can
    // tell "no transcript yet" from "no recording at all".
    server.use(
      http.get(CALL_RECORD_TRANSCRIPTS_URL, () =>
        HttpResponse.json({
          data: [
            transcriptResource({
              status: "pending",
              language: null,
              duration: null,
            }),
          ],
        }),
      ),
    );

    const [transcript] = await client().pbx.callRecords.transcripts(CALL_RECORD_ID);

    expect(transcript?.status).toBe("pending");
    expect(transcript?.language).toBeNull();
    expect(transcript?.duration).toBeNull();
    expect(transcript?.channels).toBeNull();
  });

  it("has no download members, even when an older API still sends them", async () => {
    // The API removed `cccId`, `byteSize`, `sha256`, `contentUrl` and
    // `expiresAt` from a transcript on 2026-10-01 (0.16.0 here). They stay in
    // `raw` and reach no member.
    server.use(
      http.get(CALL_RECORD_TRANSCRIPTS_URL, () =>
        HttpResponse.json({
          data: [
            transcriptResource({
              cccId: "00b1",
              byteSize: 2048,
              sha256: "b".repeat(64),
              contentUrl: `${BASE_URL}/v1/pbx/transcripts-content/signed-token`,
              expiresAt: "2026-09-12T15:00:00Z",
            }),
          ],
        }),
      ),
    );

    const [transcript] = await client().pbx.callRecords.transcripts(CALL_RECORD_ID);

    const keys = Object.keys(transcript ?? {});
    for (const removed of ["cccId", "byteSize", "sha256", "contentUrl", "expiresAt"]) {
      expect(keys).not.toContain(removed);
    }
  });

  it("returns an empty array rather than an error when there are no captures", async () => {
    server.use(http.get(CALL_RECORD_TRANSCRIPTS_URL, () => HttpResponse.json({ data: [] })));

    const transcripts = await client().pbx.callRecords.transcripts(CALL_RECORD_ID);

    expect(transcripts).toEqual([]);
  });

  it("keeps a call record id inside its own path segment", async () => {
    const calls = new Calls();
    server.use(
      http.get(`${BASE_URL}/*`, async ({ request }) => {
        await calls.record(request);
        return HttpResponse.json({ data: [transcriptResource()] });
      }),
    );

    await client().pbx.callRecords.transcripts("../../faxes/secret");

    expect(calls.last.url.pathname).toBe(
      "/v1/pbx/call-records/..%2F..%2Ffaxes%2Fsecret/transcripts",
    );
  });

  it("refuses an empty id rather than reading the whole collection", async () => {
    await expect(client().pbx.callRecords.transcripts("")).rejects.toThrow(
      /a call record id is required/,
    );
  });

  it("raises a typed 404 for a call outside the caller's domains", async () => {
    server.use(
      http.get(CALL_RECORD_TRANSCRIPTS_URL, () =>
        HttpResponse.json(errorBody(404, "not_found", "No such record."), { status: 404 }),
      ),
    );

    await expect(client().pbx.callRecords.transcripts(CALL_RECORD_ID)).rejects.toMatchObject({
      statusCode: 404,
      code: "not_found",
    });
  });
});

describe("callRecords.transcript", () => {
  const SEGMENTS = [
    { speaker: "Speaker 1", start: 0.08, end: 2.4, text: "Acme Dental, how can I help?" },
    { speaker: "Speaker 2", start: 2.6, end: 5, text: "I need to move my appointment." },
  ];

  it("reads one transcript with its speaker turns", async () => {
    const calls = new Calls();
    server.use(
      http.get(CALL_RECORD_TRANSCRIPT_URL, async ({ request }) => {
        await calls.record(request);
        return HttpResponse.json({ data: transcriptResource({ segments: SEGMENTS }) });
      }),
    );

    const transcript = await client().pbx.callRecords.transcript(CALL_RECORD_ID, RECORDING_ID);

    expect(calls.last.request.headers.get("accept")).toBe(JSONAPI);
    expect(transcript.id).toBe(RECORDING_ID);
    expect(transcript.status).toBe("ready");
    expect(transcript.segments?.map(({ speaker, start, end, text }) => [speaker, start, end, text]))
      .toEqual([
        ["Speaker 1", 0.08, 2.4, "Acme Dental, how can I help?"],
        ["Speaker 2", 2.6, 5, "I need to move my appointment."],
      ]);
    expect(transcript.segments?.[0]?.raw).toEqual(SEGMENTS[0]);
    expect(Object.isFrozen(transcript.segments)).toBe(true);
    expect(Object.isFrozen(transcript.segments?.[0])).toBe(true);
  });

  it("reads each segment's channel and the channels with their roles", async () => {
    const channels = [
      { channel: 0, party: "105", role: "callee" },
      { channel: 1, party: "+15125550100", role: "caller" },
    ];
    server.use(
      http.get(CALL_RECORD_TRANSCRIPT_URL, () =>
        HttpResponse.json({
          data: transcriptResource({
            segments: [
              { speaker: "Speaker 1", channel: 1, start: 0, end: 1, text: "Hello" },
              { speaker: "Speaker 2", start: 1, end: 2, text: "No channel" },
            ],
            channels,
          }),
        }),
      ),
    );

    const transcript = await client().pbx.callRecords.transcript(CALL_RECORD_ID, RECORDING_ID);

    expect(transcript.segments?.map((segment) => segment.channel)).toEqual([1, null]);
    expect(transcript.channels?.map(({ channel, party, role }) => [channel, party, role])).toEqual([
      [0, "105", "callee"],
      [1, "+15125550100", "caller"],
    ]);
    expect(transcript.channels?.[0]?.raw).toEqual(channels[0]);
    expect(Object.isFrozen(transcript.channels)).toBe(true);
    expect(Object.isFrozen(transcript.channels?.[0])).toBe(true);
  });

  it("leaves role off a channel the call record could not place", async () => {
    server.use(
      http.get(CALL_RECORD_TRANSCRIPT_URL, () =>
        HttpResponse.json({
          data: transcriptResource({
            channels: [{ channel: 0, party: "105" }, { channel: 1, party: "106", role: "other" }],
          }),
        }),
      ),
    );

    const transcript = await client().pbx.callRecords.transcript(CALL_RECORD_ID, RECORDING_ID);

    expect(transcript.channels).toHaveLength(2);
    expect(Object.keys(transcript.channels?.[0] ?? {})).not.toContain("role");
    expect(transcript.channels?.[0]?.party).toBe("105");
    expect(transcript.channels?.[1]?.role).toBeUndefined();
  });

  it("reads a mono recording's channels as an empty array", async () => {
    server.use(
      http.get(CALL_RECORD_TRANSCRIPT_URL, () =>
        HttpResponse.json({
          data: transcriptResource({
            channels: [],
            segments: [{ speaker: "Speaker 1", channel: 0, start: 0, end: 1, text: "Hi" }],
          }),
        }),
      ),
    );

    const transcript = await client().pbx.callRecords.transcript(CALL_RECORD_ID, RECORDING_ID);

    expect(transcript.channels).toEqual([]);
    expect(transcript.segments?.[0]?.channel).toBe(0);
  });

  it("reads an empty turn list as an empty array — nobody spoke", async () => {
    server.use(
      http.get(CALL_RECORD_TRANSCRIPT_URL, () =>
        HttpResponse.json({ data: transcriptResource({ segments: [] }) }),
      ),
    );

    const transcript = await client().pbx.callRecords.transcript(CALL_RECORD_ID, RECORDING_ID);

    expect(transcript.segments).toEqual([]);
  });

  it("leaves segments null on the list, which does not serve them", async () => {
    server.use(
      http.get(CALL_RECORD_TRANSCRIPTS_URL, () =>
        HttpResponse.json({ data: [transcriptResource()] }),
      ),
    );

    const [transcript] = await client().pbx.callRecords.transcripts(CALL_RECORD_ID);

    expect(transcript?.segments).toBeNull();
  });

  it.each(["transcript_not_requested", "transcript_pending", "transcript_failed", "not_found"])(
    "hands the 404 code %s through",
    async (code) => {
      server.use(
        http.get(CALL_RECORD_TRANSCRIPT_URL, () =>
          HttpResponse.json(errorBody(404, code, "Nothing to serve."), { status: 404 }),
        ),
      );

      await expect(
        client().pbx.callRecords.transcript(CALL_RECORD_ID, RECORDING_ID),
      ).rejects.toMatchObject({ statusCode: 404, code });
    },
  );

  it("keeps both ids inside their own path segments", async () => {
    const calls = new Calls();
    server.use(
      http.get(`${BASE_URL}/*`, async ({ request }) => {
        await calls.record(request);
        return HttpResponse.json({ data: transcriptResource() });
      }),
    );

    await client().pbx.callRecords.transcript("../users/secret", "../x");

    expect(calls.last.url.pathname).toBe(
      "/v1/pbx/call-records/..%2Fusers%2Fsecret/transcripts/..%2Fx",
    );
  });

  it("refuses an empty id by its own name", async () => {
    await expect(client().pbx.callRecords.transcript("", RECORDING_ID)).rejects.toThrow(
      /a call record id is required/,
    );
    await expect(client().pbx.callRecords.transcript(CALL_RECORD_ID, "")).rejects.toThrow(
      /a recording id is required/,
    );
  });
});

describe("callRecords.requestTranscript", () => {
  const PENDING = {
    status: "pending",
    language: null,
    duration: null,
    byteSize: null,
    sha256: null,
    contentUrl: null,
    expiresAt: null,
  };

  function refusal(status: number, code: string, retryAfter?: string): Response {
    return HttpResponse.json(errorBody(status, code, "Refused."), {
      status,
      headers: retryAfter === undefined ? {} : { "Retry-After": retryAfter },
    });
  }

  it("posts no body to the capture's own URL and reads the pending 202", async () => {
    const calls = new Calls();
    server.use(
      http.post(CALL_RECORD_TRANSCRIPT_URL, async ({ request }) => {
        await calls.record(request);
        return HttpResponse.json({ data: transcriptResource(PENDING) }, { status: 202 });
      }),
    );

    const transcript = await client().pbx.callRecords.requestTranscript(
      CALL_RECORD_ID,
      RECORDING_ID,
    );

    expect(calls.last.request.method).toBe("POST");
    expect(calls.last.url.pathname).toBe(
      `/v1/pbx/call-records/${CALL_RECORD_ID}/transcripts/${RECORDING_ID}`,
    );
    expect(calls.last.body).toBe("");
    expect(calls.last.request.headers.get("accept")).toBe(JSONAPI);
    expect(transcript.id).toBe(RECORDING_ID);
    expect(transcript.status).toBe("pending");
    expect(transcript.channels).toBeNull();
  });

  it("hands back the ready transcript when the capture is already transcribed", async () => {
    server.use(
      http.post(CALL_RECORD_TRANSCRIPT_URL, () =>
        HttpResponse.json({ data: transcriptResource() }, { status: 200 }),
      ),
    );

    const transcript = await client().pbx.callRecords.requestTranscript(
      CALL_RECORD_ID,
      RECORDING_ID,
    );

    expect(transcript.status).toBe("ready");
  });

  it("throws RecordingAudioMissingError for a capture with no audio", async () => {
    server.use(
      http.post(CALL_RECORD_TRANSCRIPT_URL, () => refusal(409, "recording_audio_missing")),
    );

    const failure = await client()
      .pbx.callRecords.requestTranscript(CALL_RECORD_ID, RECORDING_ID)
      .catch((error: unknown) => error);

    expect(failure).toBeInstanceOf(RecordingAudioMissingError);
    expect(failure).toBeInstanceOf(ApiError);
    expect(failure).toMatchObject({ statusCode: 409, code: "recording_audio_missing" });
  });

  it("throws TranscriptionCappedError with its Retry-After for a spent budget", async () => {
    server.use(
      http.post(CALL_RECORD_TRANSCRIPT_URL, () => refusal(429, "transcription_capped", "3600")),
    );

    const failure = await client()
      .pbx.callRecords.requestTranscript(CALL_RECORD_ID, RECORDING_ID)
      .catch((error: unknown) => error);

    expect(failure).toBeInstanceOf(TranscriptionCappedError);
    expect(failure).toMatchObject({
      statusCode: 429,
      code: "transcription_capped",
      retryAfter: 3600,
    });
  });

  it("throws TranscriptRequestLimitedError with its Retry-After for a call asked about too often", async () => {
    server.use(
      http.post(CALL_RECORD_TRANSCRIPT_URL, () =>
        refusal(429, "transcript_request_limited", "120"),
      ),
    );

    const failure = await client()
      .pbx.callRecords.requestTranscript(CALL_RECORD_ID, RECORDING_ID)
      .catch((error: unknown) => error);

    expect(failure).toBeInstanceOf(TranscriptRequestLimitedError);
    expect(failure).toMatchObject({
      statusCode: 429,
      code: "transcript_request_limited",
      retryAfter: 120,
    });
  });

  it("leaves an ordinary refusal a plain ApiError", async () => {
    server.use(http.post(CALL_RECORD_TRANSCRIPT_URL, () => refusal(404, "transcript_failed")));

    const failure = await client()
      .pbx.callRecords.requestTranscript(CALL_RECORD_ID, RECORDING_ID)
      .catch((error: unknown) => error);

    expect(failure).toBeInstanceOf(ApiError);
    // The status class, and none of the three code classes.
    expect((failure as Error).constructor).toBe(NotFoundError);
    expect(failure).toMatchObject({ statusCode: 404, code: "transcript_failed" });
  });

  it("refuses an empty recording id by its own name", async () => {
    await expect(
      client().pbx.callRecords.requestTranscript(CALL_RECORD_ID, ""),
    ).rejects.toThrow(/a recording id is required/);
  });
});

describe("subscribers.list", () => {
  it("builds the filters and the page query", async () => {
    const calls = new Calls();
    server.use(
      http.get(PBX_USERS_URL, async ({ request }) => {
        await calls.record(request);
        return HttpResponse.json({ data: [] });
      }),
    );

    await client().pbx.subscribers.list({
      customer: CUSTOMER_ID,
      user: "101",
      search: "perkins",
      kind: "user",
      hasDevices: true,
      pageSize: 50,
      after: "0198c4a1-cursor",
    });

    const params = calls.last.url.searchParams;

    expect(calls.last.url.pathname).toBe("/v1/pbx/subscribers");
    expect(params.get("filter[customer]")).toBe(CUSTOMER_ID);
    expect(params.get("filter[user]")).toBe("101");
    expect(params.get("filter[search]")).toBe("perkins");
    expect(params.get("filter[kind]")).toBe("user");
    expect(params.get("filter[hasDevices]")).toBe("true");
    expect(params.get("page[size]")).toBe("50");
    expect(params.get("page[after]")).toBe("0198c4a1-cursor");
    expect(params.has("page[before]")).toBe(false);
  });

  it("sends kind as one comma list, from a string or an array", async () => {
    const calls = new Calls();
    server.use(
      http.get(PBX_USERS_URL, async ({ request }) => {
        await calls.record(request);
        return HttpResponse.json({ data: [] });
      }),
    );

    await client().pbx.subscribers.list({ kind: "call_queue,auto_attendant" });
    await client().pbx.subscribers.list({ kind: ["call_queue", "auto_attendant"] });
    await client().pbx.subscribers.list({ kind: [] });

    expect(calls.count).toBe(3);
    expect(calls.all[0]?.url.searchParams.get("filter[kind]")).toBe("call_queue,auto_attendant");
    expect(calls.all[1]?.url.searchParams.get("filter[kind]")).toBe("call_queue,auto_attendant");
    // An empty list is every kind: the member left off, never `filter[kind]=`.
    expect(calls.last.url.searchParams.has("filter[kind]")).toBe(false);
  });

  it("sends hasDevices: false as a value rather than dropping it", async () => {
    // `false` is "who has no phone"; dropping it would answer "everybody".
    const calls = new Calls();
    server.use(
      http.get(PBX_USERS_URL, async ({ request }) => {
        await calls.record(request);
        return HttpResponse.json({ data: [] });
      }),
    );

    await client().pbx.subscribers.list({ hasDevices: false });

    expect(calls.last.url.searchParams.get("filter[hasDevices]")).toBe("false");
  });

  it("sends no filter at all when none was named", async () => {
    const calls = new Calls();
    server.use(
      http.get(PBX_USERS_URL, async ({ request }) => {
        await calls.record(request);
        return HttpResponse.json({ data: [] });
      }),
    );

    await client().pbx.subscribers.list();

    expect(calls.count).toBe(1);
    expect([...calls.last.url.searchParams.keys()]).toEqual([]);
  });

  it("reads the subscribers and the nextCursor from meta.page", async () => {
    server.use(
      http.get(PBX_USERS_URL, () =>
        HttpResponse.json({
          data: [pbxUserResource()],
          links: { next: `${PBX_USERS_URL}?page%5Bafter%5D=0198c4a1-next` },
          meta: { page: { size: 25, nextCursor: "0198c4a1-next" } },
        }),
      ),
    );

    const page = await client().pbx.subscribers.list();

    expect(page.data).toHaveLength(1);
    expect(page.data[0]?.displayName).toBe("Ann Perkins");
    expect(page.data[0]?.kind).toBe("user");
    expect(page.nextCursor).toBe("0198c4a1-next");
  });
});

describe("subscribers.get", () => {
  it("reads the document into the public object", async () => {
    server.use(http.get(PBX_USER_URL, () => HttpResponse.json({ data: pbxUserResource() })));

    const user = await client().pbx.subscribers.get(PBX_USER_ID);

    expect(user.id).toBe(PBX_USER_ID);
    expect(user.user).toBe("101");
    expect(user.domain).toBe("acme.example");
    expect(user.displayName).toBe("Ann Perkins");
    expect(user.firstName).toBe("Ann");
    expect(user.lastName).toBe("Perkins");
    expect(user.email).toBe("ann@acme.example");
    expect(user.scope).toBe("Basic User");
    expect(user.group).toBe("sales");
    expect(user.site).toBe("HQ");
    expect(user.presence).toBe("open");
    expect(user.callerIdNumber).toBe("+14075550101");
    expect(user.callerIdName).toBe("Ann Perkins");
    expect(user.timeZone).toBe("US/Eastern");
    expect(user.kind).toBe("user");
    expect(Object.isFrozen(user)).toBe(true);
  });

  it("passes a kind this SDK does not know straight through", async () => {
    // WIDE ON PURPOSE, like `CallRecord.direction`: a word the API adds later
    // must arrive as itself rather than fail the read.
    server.use(
      http.get(PBX_USER_URL, () =>
        HttpResponse.json({ data: pbxUserResource({ kind: "paging_group" }) }),
      ),
    );

    const subscriber = await client().pbx.subscribers.get(PBX_USER_ID);

    expect(subscriber.kind).toBe("paging_group");
  });

  it("hands the phone system's timestamps back as UNPARSED TEXT", async () => {
    // The switch has never published the format it writes these in, so the
    // API serves them unparsed and so does this client. A mis-parse would be
    // silent — `new Date("2026-01-02 03:04:05")` yields a LOCAL-time Date, so
    // the same string would read as a different instant in another timezone.
    server.use(http.get(PBX_USER_URL, () => HttpResponse.json({ data: pbxUserResource() })));

    const user = await client().pbx.subscribers.get(PBX_USER_ID);

    expect(user.createdAt).toBe("2026-01-02 03:04:05");
    expect(user.updatedAt).toBe("2026-09-01 10:00:00");
    expect(user.createdAt).not.toBeInstanceOf(Date);
    expect(typeof user.createdAt).toBe("string");
  });

  it("reads the customer and the to-many devices linkage", async () => {
    server.use(http.get(PBX_USER_URL, () => HttpResponse.json({ data: pbxUserResource() })));

    const user = await client().pbx.subscribers.get(PBX_USER_ID);

    expect(user.customerId).toBe(CUSTOMER_ID);
    expect(user.deviceIds).toEqual([PBX_DEVICE_ID]);
  });

  it("tells an EMPTY devices linkage apart from an absent one", async () => {
    // Empty means this subscriber has registered nothing. Absent means the
    // server answered the relationship with `links` alone, which is legal
    // JSON:API and says nothing at all about their devices.
    server.use(
      http.get(PBX_USER_URL, () =>
        HttpResponse.json({
          data: { ...pbxUserResource(), relationships: { devices: { data: [] } } },
        }),
      ),
    );

    const none = await client().pbx.subscribers.get(PBX_USER_ID);
    expect(none.deviceIds).toEqual([]);

    server.use(
      http.get(PBX_USER_URL, () =>
        HttpResponse.json({
          data: {
            ...pbxUserResource(),
            relationships: { devices: { links: { self: `${PBX_USER_URL}/relationships/devices` } } },
          },
        }),
      ),
    );

    const unsaid = await client().pbx.subscribers.get(PBX_USER_ID);
    expect(unsaid.deviceIds).toBeNull();
  });

  it("keeps a subscriber id inside its own path segment", async () => {
    const calls = new Calls();
    server.use(
      http.get(`${BASE_URL}/*`, async ({ request }) => {
        await calls.record(request);
        return HttpResponse.json({ data: pbxUserResource() });
      }),
    );

    await client().pbx.subscribers.get("../devices/secret");

    expect(calls.last.url.pathname).toBe("/v1/pbx/subscribers/..%2Fdevices%2Fsecret");
  });

  it("refuses an empty id rather than reading the whole collection", async () => {
    await expect(client().pbx.subscribers.get("")).rejects.toThrow(/a pbx subscriber id is required/);
  });

  it("raises a typed 404 for a subscriber outside the caller's domains", async () => {
    server.use(
      http.get(PBX_USER_URL, () =>
        HttpResponse.json(errorBody(404, "not_found", "No such user."), { status: 404 }),
      ),
    );

    await expect(client().pbx.subscribers.get(PBX_USER_ID)).rejects.toMatchObject({
      statusCode: 404,
      code: "not_found",
    });
  });
});

describe("devices.list", () => {
  it("builds the three filters and the page query", async () => {
    const calls = new Calls();
    server.use(
      http.get(PBX_DEVICES_URL, async ({ request }) => {
        await calls.record(request);
        return HttpResponse.json({ data: [] });
      }),
    );

    await client().pbx.devices.list({
      customer: CUSTOMER_ID,
      subscriber: PBX_USER_ID,
      registered: true,
      pageSize: 10,
      before: "0198c4a1-earlier",
    });

    const params = calls.last.url.searchParams;

    expect(params.get("filter[customer]")).toBe(CUSTOMER_ID);
    expect(params.get("filter[subscriber]")).toBe(PBX_USER_ID);
    expect(params.has("filter[user]")).toBe(false);
    expect(params.get("filter[registered]")).toBe("true");
    expect(params.get("page[size]")).toBe("10");
    expect(params.get("page[before]")).toBe("0198c4a1-earlier");
    expect(params.has("page[after]")).toBe(false);
  });

  it("sends registered: false as a value rather than dropping it", async () => {
    // THE ONE THAT WOULD BITE. `false` asks for the EXPIRED registrations;
    // dropping it because it is falsy asks for all of them, and the answer is
    // a 200 full of the wrong rows rather than an error anybody would notice.
    const calls = new Calls();
    server.use(
      http.get(PBX_DEVICES_URL, async ({ request }) => {
        await calls.record(request);
        return HttpResponse.json({ data: [] });
      }),
    );

    await client().pbx.devices.list({ registered: false });

    expect(calls.last.url.searchParams.get("filter[registered]")).toBe("false");
  });

  it("sends no filter at all when none was named", async () => {
    const calls = new Calls();
    server.use(
      http.get(PBX_DEVICES_URL, async ({ request }) => {
        await calls.record(request);
        return HttpResponse.json({ data: [] });
      }),
    );

    await client().pbx.devices.list();

    expect(calls.count).toBe(1);
    expect([...calls.last.url.searchParams.keys()]).toEqual([]);
  });

  it("reads the devices and the nextCursor from meta.page", async () => {
    server.use(
      http.get(PBX_DEVICES_URL, () =>
        HttpResponse.json({
          data: [pbxDeviceResource()],
          meta: { page: { size: 25, nextCursor: "0198c4a1-next" } },
        }),
      ),
    );

    const page = await client().pbx.devices.list();

    expect(page.data).toHaveLength(1);
    expect(page.data[0]?.aor).toBe("sip:101@acme.example");
    expect(page.nextCursor).toBe("0198c4a1-next");
  });
});

describe("devices.get", () => {
  it("reads the document into the public object", async () => {
    server.use(http.get(PBX_DEVICE_URL, () => HttpResponse.json({ data: pbxDeviceResource() })));

    const device = await client().pbx.devices.get(PBX_DEVICE_ID);

    expect(device.id).toBe(PBX_DEVICE_ID);
    expect(device.aor).toBe("sip:101@acme.example");
    expect(device.user).toBe("101");
    expect(device.domain).toBe("acme.example");
    expect(device.mode).toBe("register");
    expect(device.userAgent).toBe("Polycom/6.4.2");
    expect(device.contact).toBe("sip:101@198.51.100.7:5060");
    expect(device.transport).toBe("udp");
    expect(device.receivedFrom).toBe("198.51.100.7:5060");
    expect(device.registered).toBe(true);
    expect(device.autoAnswer).toBe(false);
    expect(Object.isFrozen(device)).toBe(true);
  });

  it("hands the registration timestamps back as UNPARSED TEXT", async () => {
    server.use(http.get(PBX_DEVICE_URL, () => HttpResponse.json({ data: pbxDeviceResource() })));

    const device = await client().pbx.devices.get(PBX_DEVICE_ID);

    expect(device.registeredAt).toBe("2026-09-14 08:00:00");
    expect(device.registrationExpiresAt).toBe("2026-09-14 09:00:00");
    expect(device.createdAt).toBe("2026-01-02 03:04:05");
    expect(typeof device.registeredAt).toBe("string");
  });

  it("reads the subscriber relationship beside the `user` extension attribute", async () => {
    // `user` is already an attribute here — the extension — and JSON:API
    // forbids a relationship sharing the name, so the linkage is `subscriber`.
    server.use(http.get(PBX_DEVICE_URL, () => HttpResponse.json({ data: pbxDeviceResource() })));

    const device = await client().pbx.devices.get(PBX_DEVICE_ID);

    expect(device.user).toBe("101");
    expect(device.subscriberId).toBe(PBX_USER_ID);
    expect(device.customerId).toBe(CUSTOMER_ID);
  });

  it("keeps a device id inside its own path segment", async () => {
    const calls = new Calls();
    server.use(
      http.get(`${BASE_URL}/*`, async ({ request }) => {
        await calls.record(request);
        return HttpResponse.json({ data: pbxDeviceResource() });
      }),
    );

    await client().pbx.devices.get("../users/secret");

    expect(calls.last.url.pathname).toBe("/v1/pbx/devices/..%2Fusers%2Fsecret");
  });

  it("refuses an empty id rather than reading the whole collection", async () => {
    await expect(client().pbx.devices.get("")).rejects.toThrow(/a pbx device id is required/);
  });

  it("raises a typed 404 for a registration that has since gone", async () => {
    server.use(
      http.get(PBX_DEVICE_URL, () =>
        HttpResponse.json(errorBody(404, "not_found", "No such device."), { status: 404 }),
      ),
    );

    await expect(client().pbx.devices.get(PBX_DEVICE_ID)).rejects.toMatchObject({
      statusCode: 404,
      code: "not_found",
    });
  });
});

describe("subscribers.call", () => {
  function accepted(attributeOverrides: Record<string, unknown> = {}): object {
    return {
      data: {
        type: "calls",
        id: CALL_ID,
        attributes: {
          destination: "+13025556789",
          callerId: null,
          autoAnswer: false,
          device: null,
          status: "requested",
          requestedAt: "2026-09-15T04:30:00.000000Z",
          ...attributeOverrides,
        },
      },
    };
  }

  it("POSTs a JSON:API document to the user's own calls route", async () => {
    const calls = new Calls();
    server.use(
      http.post(PLACE_CALL_URL, async ({ request }) => {
        await calls.record(request);
        return HttpResponse.json(accepted(), { status: 202 });
      }),
    );

    await client().pbx.subscribers.call(PBX_USER_ID, { destination: "+13025556789" });

    expect(calls.last.request.method).toBe("POST");
    expect(calls.last.url.pathname).toBe(`/v1/pbx/subscribers/${PBX_USER_ID}/calls`);
    // BOTH headers, and the request half is the one that matters: a JSON:API
    // resource route answers 415 to the `application/json` a body with no
    // explicit type gets.
    expect(calls.last.request.headers.get("Content-Type")).toBe(JSONAPI);
    expect(calls.last.request.headers.get("Accept")).toBe(JSONAPI);
    expect(calls.last.request.headers.get("Authorization")).toBe("Bearer tok");
  });

  it("sends only the attributes the caller named, camelCased", async () => {
    const calls = new Calls();
    server.use(
      http.post(PLACE_CALL_URL, async ({ request }) => {
        await calls.record(request);
        return HttpResponse.json(accepted(), { status: 202 });
      }),
    );

    await client().pbx.subscribers.call(PBX_USER_ID, {
      destination: "1001",
      callerId: "+14075550101",
      autoAnswer: true,
      device: PBX_DEVICE_ID,
    });

    expect(JSON.parse(calls.last.body)).toEqual({
      data: {
        type: "calls",
        attributes: {
          destination: "1001",
          callerId: "+14075550101",
          autoAnswer: true,
          device: PBX_DEVICE_ID,
        },
      },
    });
  });

  it("omits what was not named, but always spells autoAnswer", async () => {
    // The spec requires `destination` alone and gives `autoAnswer` a
    // `default: false` — which the generated request type renders as a
    // non-optional member. Sending our own `false` is the reading that needs
    // no local alias widening that type, and the server reads it the same as
    // an absent member. `callerId` and `device` really are optional, and
    // stay out of the document when they were not named.
    const calls = new Calls();
    server.use(
      http.post(PLACE_CALL_URL, async ({ request }) => {
        await calls.record(request);
        return HttpResponse.json(accepted(), { status: 202 });
      }),
    );

    await client().pbx.subscribers.call(PBX_USER_ID, { destination: "+13025556789" });

    expect(JSON.parse(calls.last.body)).toEqual({
      data: {
        type: "calls",
        attributes: { destination: "+13025556789", autoAnswer: false },
      },
    });
  });

  it("sends autoAnswer: false when it was named explicitly", async () => {
    const calls = new Calls();
    server.use(
      http.post(PLACE_CALL_URL, async ({ request }) => {
        await calls.record(request);
        return HttpResponse.json(accepted(), { status: 202 });
      }),
    );

    await client().pbx.subscribers.call(PBX_USER_ID, {
      destination: "+13025556789",
      autoAnswer: false,
    });

    const body = JSON.parse(calls.last.body) as {
      data: { attributes: Record<string, unknown> };
    };
    expect(body.data.attributes.autoAnswer).toBe(false);
  });

  it("reads the 202 into a PbxCall", async () => {
    server.use(
      http.post(PLACE_CALL_URL, () =>
        HttpResponse.json(
          // `callerId` comes back WITHOUT the plus: the platform stores every
          // caller ID as E.164 without one and answers with the spelling the
          // called party will see, so this is not an echo of what was sent.
          accepted({ callerId: "14075550101", autoAnswer: true, device: PBX_DEVICE_ID }),
          { status: 202 },
        ),
      ),
    );

    const call = await client().pbx.subscribers.call(PBX_USER_ID, {
      destination: "+13025556789",
      callerId: "+14075550101",
      device: PBX_DEVICE_ID,
    });

    expect(call.id).toBe(CALL_ID);
    expect(call.destination).toBe("+13025556789");
    // Sent with a plus, answered without one. Passed through as it arrived.
    expect(call.callerId).toBe("14075550101");
    expect(call.autoAnswer).toBe(true);
    expect(call.device).toBe(PBX_DEVICE_ID);
    // NOT a call that happened — only one that was asked for.
    expect(call.status).toBe("requested");
    // Declared RFC 3339 by the spec, unlike a PbxUser's timestamps.
    expect(call.requestedAt).toBeInstanceOf(Date);
    expect(call.requestedAt?.toISOString()).toBe("2026-09-15T04:30:00.000Z");
    expect(Object.isFrozen(call)).toBe(true);
  });

  it("reads a null callerId as the subscriber's own being used", async () => {
    server.use(
      http.post(PLACE_CALL_URL, () => HttpResponse.json(accepted(), { status: 202 })),
    );

    const call = await client().pbx.subscribers.call(PBX_USER_ID, { destination: "+13025556789" });

    expect(call.callerId).toBeNull();
    expect(call.device).toBeNull();
  });

  it("always carries an idempotency key and honours the one given", async () => {
    // The header is REQUIRED on this endpoint — a request without one is
    // refused with a 400 `idempotency_key_required` — and it is what lets a
    // retry of a call whose answer was never seen return the first call
    // instead of ringing a real person a second time. A caller who passes no
    // key still gets one, fresh per call; a caller who means to retry passes
    // their own and reuses it.
    const calls = new Calls();
    server.use(
      http.post(PLACE_CALL_URL, async ({ request }) => {
        await calls.record(request);
        return HttpResponse.json(accepted(), { status: 202 });
      }),
    );

    const ringivo = client();
    await ringivo.pbx.subscribers.call(PBX_USER_ID, { destination: "+13025556789" });
    await ringivo.pbx.subscribers.call(PBX_USER_ID, { destination: "+13025556789" });
    await ringivo.pbx.subscribers.call(PBX_USER_ID, {
      destination: "+13025556789",
      idempotencyKey: "crm-task-8812-dial",
    });

    const keys = calls.all.map((call) => call.request.headers.get("idempotency-key"));

    expect(keys.every((key) => typeof key === "string" && key.length > 0)).toBe(true);
    expect(keys[0], "a generated key must not repeat across calls").not.toBe(keys[1]);
    expect(keys[2]).toBe("crm-task-8812-dial");
    // The key travels in the header only: the document is the spec's
    // `PbxCallRequest`, which has no member for it.
    expect(calls.last.body).not.toContain("idempotencyKey");
  });

  it("sends an empty key as given rather than replacing it", async () => {
    // AN EMPTY KEY IS SENT AS GIVEN, not swapped for a fresh one. The API
    // reads a blank key as a refusal (400 `idempotency_key_required`), never
    // as "no key"; a retry key that came out blank — a column defaulting to
    // "" — must fail loudly, not turn into a new key that does the act again.
    // The Python client does the same.
    const calls = new Calls();
    server.use(
      http.post(PLACE_CALL_URL, async ({ request }) => {
        await calls.record(request);
        return HttpResponse.json(
          { errors: [{ status: "400", code: "idempotency_key_required" }] },
          { status: 400 },
        );
      }),
    );

    await expect(
      client().pbx.subscribers.call(PBX_USER_ID, {
        destination: "+13025556789",
        idempotencyKey: "",
      }),
    ).rejects.toMatchObject({ statusCode: 400, code: "idempotency_key_required" });
    expect(calls.last.request.headers.get("idempotency-key")).toBe("");
  });

  it("sends the same key again on the 401 retry", async () => {
    // The 401 retry in client.ts is the ONE request this client ever repeats
    // by itself. It must repeat the call with the SAME key: a fresh key there
    // would make the server read the retry as a second call, which is the
    // double dial the key exists to prevent.
    const calls = new Calls();
    server.use(
      http.post(PLACE_CALL_URL, async ({ request }) => {
        await calls.record(request);
        return calls.count === 1
          ? HttpResponse.json({ errors: [{ status: "401", title: "Unauthorized" }] }, { status: 401 })
          : HttpResponse.json(accepted(), { status: 202 });
      }),
    );

    const call = await client().pbx.subscribers.call(PBX_USER_ID, { destination: "+13025556789" });

    const keys = calls.all.map((recorded) => recorded.request.headers.get("idempotency-key"));

    expect(calls.count).toBe(2);
    expect(keys[0]).toBeTruthy();
    expect(keys[1]).toBe(keys[0]);
    expect(call.id).toBe(CALL_ID);
  });

  it("reports whether the server replayed an earlier call", async () => {
    // `Idempotent-Replay: true` is the ONLY thing that tells a replay from a
    // fresh accept — the body is the first call's 202 either way, same id and
    // same `requestedAt` — so it would be unrecoverable if this client
    // dropped it.
    let answered = 0;
    server.use(
      http.post(PLACE_CALL_URL, () => {
        answered += 1;
        return HttpResponse.json(accepted(), {
          status: 202,
          ...(answered === 1 ? { headers: { "Idempotent-Replay": "true" } } : {}),
        });
      }),
    );

    const ringivo = client();
    const replayed = await ringivo.pbx.subscribers.call(PBX_USER_ID, {
      destination: "+13025556789",
      idempotencyKey: "crm-task-8812-dial",
    });
    const fresh = await ringivo.pbx.subscribers.call(PBX_USER_ID, { destination: "+13025556789" });

    expect(replayed.idempotentReplay).toBe(true);
    expect(replayed.id).toBe(CALL_ID);
    expect(fresh.idempotentReplay).toBe(false);
  });

  it("raises a typed 422 naming the header for a key reused on another call", async () => {
    // Same key, different request (another destination, another subscriber):
    // the server refuses it rather than replaying a call that was not asked
    // for, and nothing is dialled. The refusal points at the HEADER, not at
    // the document.
    server.use(
      http.post(PLACE_CALL_URL, () =>
        HttpResponse.json(
          {
            errors: [
              {
                status: "422",
                code: "idempotency_key_reused",
                title: "Idempotency-Key reused",
                detail: "This Idempotency-Key was already used with a different request.",
                source: { header: "Idempotency-Key" },
              },
            ],
          },
          { status: 422 },
        ),
      ),
    );

    const refusal = await client()
      .pbx.subscribers.call(PBX_USER_ID, {
        destination: "+13025550000",
        idempotencyKey: "crm-task-8812-dial",
      })
      .catch((error: unknown) => error);

    expect(refusal).toBeInstanceOf(ApiError);
    expect(refusal).toMatchObject({ statusCode: 422, code: "idempotency_key_reused" });
    expect((refusal as ApiError).errors[0]?.source).toEqual({ header: "Idempotency-Key" });
  });

  it("raises a typed 422 pointing at the device that is not this user's", async () => {
    server.use(
      http.post(PLACE_CALL_URL, () =>
        HttpResponse.json(
          {
            errors: [
              {
                status: "422",
                code: "validation_failed",
                title: "Unprocessable",
                detail: "That device does not belong to this user.",
                source: { pointer: "/data/attributes/device" },
              },
            ],
          },
          { status: 422 },
        ),
      ),
    );

    const refusal = await client()
      .pbx.subscribers.call(PBX_USER_ID, { destination: "+13025556789", device: PBX_DEVICE_ID })
      .catch((error: unknown) => error);

    expect(refusal).toBeInstanceOf(ApiError);
    expect(refusal).toMatchObject({ statusCode: 422, code: "validation_failed" });
    expect((refusal as ApiError).errors[0]?.source).toEqual({
      pointer: "/data/attributes/device",
    });
  });

  it("raises a typed 422 for a destination that is neither E.164 nor an extension", async () => {
    server.use(
      http.post(PLACE_CALL_URL, () =>
        HttpResponse.json(
          {
            errors: [
              {
                status: "422",
                code: "validation_failed",
                title: "Unprocessable",
                detail: "The destination must be E.164 or an extension of 2 to 7 digits.",
                source: { pointer: "/data/attributes/destination" },
              },
            ],
          },
          { status: 422 },
        ),
      ),
    );

    await expect(
      client().pbx.subscribers.call(PBX_USER_ID, { destination: "not-a-number" }),
    ).rejects.toMatchObject({ statusCode: 422, code: "validation_failed" });
  });

  it("surfaces the 502 a switch that refused the origination answers", async () => {
    server.use(
      http.post(PLACE_CALL_URL, () =>
        HttpResponse.json(
          {
            errors: [
              {
                status: "502",
                code: "upstream_refused",
                title: "Bad gateway",
                detail: "The phone system refused the call.",
                meta: { vendorStatus: 403 },
              },
            ],
          },
          { status: 502 },
        ),
      ),
    );

    await expect(
      client().pbx.subscribers.call(PBX_USER_ID, { destination: "+13025556789" }),
    ).rejects.toMatchObject({ statusCode: 502, code: "upstream_refused" });
  });

  it("raises a typed 404 for a subscriber outside the caller's domains", async () => {
    // 404 and not 403: a resource you may not reach does not resolve, rather
    // than being found and then refused.
    server.use(
      http.post(PLACE_CALL_URL, () =>
        HttpResponse.json(errorBody(404, "not_found", "No such user."), { status: 404 }),
      ),
    );

    await expect(
      client().pbx.subscribers.call(PBX_USER_ID, { destination: "+13025556789" }),
    ).rejects.toMatchObject({ statusCode: 404, code: "not_found" });
  });

  it("keeps a subscriber id inside its own path segment", async () => {
    const calls = new Calls();
    // Scoped to `/v1/pbx/`, not `${BASE_URL}/*`: a wildcard over the whole
    // host also claims `POST /oauth/token` and the client never gets a token.
    server.use(
      http.post(`${BASE_URL}/v1/pbx/*`, async ({ request }) => {
        await calls.record(request);
        return HttpResponse.json(accepted(), { status: 202 });
      }),
    );

    await client().pbx.subscribers.call("../../faxes/secret", { destination: "+13025556789" });

    expect(calls.last.url.pathname).toBe("/v1/pbx/subscribers/..%2F..%2Ffaxes%2Fsecret/calls");
  });

  it("refuses an empty user id rather than POSTing to a path nobody meant", async () => {
    await expect(
      client().pbx.subscribers.call("", { destination: "+13025556789" }),
    ).rejects.toThrow(/a pbx subscriber id is required/);
  });
});

describe("callRecords.downloadRecording()", () => {
  it("follows the recording's signed link with no bearer token", async () => {
    const downloads = new Calls();
    const contentUrl = `${BASE_URL}/v1/pbx/recordings/0198c4a1-rec/content?expires=1787057037&signature=abc`;
    server.use(
      http.get(`${BASE_URL}/v1/pbx/recordings/0198c4a1-rec/content`, async ({ request }) => {
        await downloads.record(request);
        return new HttpResponse(new Uint8Array([1, 2, 3]), { headers: { "Content-Type": "audio/webm" } });
      }),
    );

    const bytes = await client().pbx.callRecords.downloadRecording({ contentUrl });

    expect([...bytes]).toEqual([1, 2, 3]);
    expect(downloads.last.request.headers.get("authorization")).toBeNull();
  });

  it("refuses a recording with no link before anything is sent", async () => {
    await expect(client().pbx.callRecords.downloadRecording({ contentUrl: null })).rejects.toThrow(/no contentUrl/);
  });
});
