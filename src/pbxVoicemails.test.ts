/**
 * A subscriber's voicemail, asserted on the WIRE.
 *
 * Four calls, and what is worth asserting differs between them:
 *
 * - `list()` builds one query member, `filter[state]`, from a word, a comma
 *   list or an array, and leaves it off for "all three". It also reads
 *   `meta.truncated`, the one sign that the mailbox held more than one read
 *   returns.
 * - `get()` reads the two members the list never carries: `contentType` and
 *   `contentUrl`.
 * - `transcript()` reads our transcript from its own sub-resource,
 *   `.../voicemails/{key}/transcript`: plain text, no turns.
 * - `get()`, `transcript()`, `save()` and `delete()` take `pbxHost`, the
 *   server a voicemail webhook named. It is one query parameter, and a webhook
 *   with no host must send none.
 * - `download()` follows the link WITHOUT the bearer token. The link is on
 *   the same API host the token goes to, which is why that is asserted.
 *
 * The wire shapes are the examples of `listVoicemails`, `getVoicemail` and
 * `getVoicemailTranscript` in the vendored spec.
 */
import { HttpResponse, http } from "msw";
import { beforeEach, describe, expect, it } from "vitest";

import { Calls, mockServer } from "../tests/msw.js";
import type { components } from "./_generated/schema.js";
import type { VoicemailRequestOptions } from "./index.js";
import {
  ApiConnectionError,
  InternalServerError,
  NotFoundError,
  PermissionDeniedError,
  Ringivo,
  VERSION,
  isRetryable,
  parseMessageEvent,
} from "./index.js";

const BASE_URL = "https://api.yourprovider.example";
const TOKEN_URL = `${BASE_URL}/oauth/token`;
const SUBSCRIBER_ID = "6f98cc5d-5248-5100-9967-8606e2993077";
const KEY = "vm-20261209153012004211-6cc082866aafdc5dee7a480c2d339c76";
const VOICEMAILS_URL = `${BASE_URL}/v1/pbx/subscribers/${SUBSCRIBER_ID}/voicemails`;
const VOICEMAIL_URL = `${VOICEMAILS_URL}/${KEY}`;
const TRANSCRIPT_URL = `${VOICEMAIL_URL}/transcript`;
const CONTENT_PATH = `${VOICEMAIL_URL}/content`;
const CONTENT_URL = `${CONTENT_PATH}?domain=acme.example&expires=1796942339&user=101&signature=c2lnbmVk`;
const PBX_HOST = "core1-west.pbx.example";
const TEXT = "Hi, it is Ada. Please call me back about the appointment.";

const server = mockServer();

beforeEach(() => {
  server.use(
    http.post(TOKEN_URL, () => HttpResponse.json({ token_type: "Bearer", access_token: "tok", expires_in: 3600 })),
  );
});

function client(): Ringivo {
  return new Ringivo({
    baseUrl: BASE_URL,
    clientId: "cid",
    clientSecret: "csecret",
    tenant: "0198c4a1-3d4e-7f50-a1b2-c3d4e5f6a7b8",
    scopes: ["pbx-voicemails:read"],
  });
}

/** One list item, as the `listVoicemails` example has it. */
function listItem(attributes: Record<string, unknown> = {}): Record<string, unknown> {
  return {
    type: "voicemails",
    id: `${SUBSCRIBER_ID}:${KEY}`,
    attributes: {
      state: "new",
      mailbox: "101",
      domain: "acme.example",
      fromNumber: "+15125550100",
      fromName: "Ada Lovelace",
      recordedAt: "2026-12-09T15:30:12Z",
      durationSeconds: 44,
      forwardedFrom: null,
      key: KEY,
      transcriptStatus: "available",
      ...attributes,
    },
    relationships: { subscriber: { data: { type: "subscribers", id: SUBSCRIBER_ID } } },
    links: { self: VOICEMAIL_URL },
  };
}

/** One voicemail as `getVoicemail` answers it: the list item plus its link, its media type and its turns. */
function read(attributes: Record<string, unknown> = {}): Record<string, unknown> {
  return {
    data: listItem({
      contentType: "audio/wav",
      contentUrl: CONTENT_URL,
      ...attributes,
    }),
  };
}

function transcriptDocument(attributes: Record<string, unknown> = {}): Record<string, unknown> {
  return {
    data: {
      type: "voicemail-transcripts",
      id: `${SUBSCRIBER_ID}:${KEY}`,
      attributes: { text: TEXT, language: "en-US", createdAt: "2026-12-09T15:31:02Z", ...attributes },
      relationships: { voicemail: { data: { type: "voicemails", id: `${SUBSCRIBER_ID}:${KEY}` } } },
      links: { self: TRANSCRIPT_URL },
    },
  };
}

function refusal(status: number, code: string | null, headers: Record<string, string> = {}): Response {
  return HttpResponse.json(
    { errors: [{ status: String(status), title: "Refused", ...(code === null ? {} : { code }) }] },
    { status, headers: { "Content-Type": "application/vnd.api+json", ...headers } },
  );
}

describe("voicemails.list", () => {
  it.each<[string, string | readonly string[] | undefined, string | null]>([
    ["no state", undefined, null],
    ["one word", "new", "new"],
    ["a comma list", "new,saved", "new,saved"],
    ["an array", ["saved", "deleted"], "saved,deleted"],
    ["an empty array", [], null],
  ])("sends %s as filter[state]", async (_name, state, sent) => {
    const calls = new Calls();
    server.use(
      http.get(VOICEMAILS_URL, async ({ request }) => {
        await calls.record(request);
        return HttpResponse.json({ data: [] });
      }),
    );

    await client().pbx.voicemails.list(SUBSCRIBER_ID, state === undefined ? {} : { state });

    expect(calls.last.url.searchParams.get("filter[state]")).toBe(sent);
    expect(calls.last.request.headers.get("authorization")).toBe("Bearer tok");
  });

  it("reads every item in the server's order, with no link", async () => {
    const older = listItem({ key: "vm-older", state: "saved", recordedAt: "2026-12-01T09:00:00Z" });
    server.use(http.get(VOICEMAILS_URL, () => HttpResponse.json({ data: [listItem(), older] })));

    const mailbox = await client().pbx.voicemails.list(SUBSCRIBER_ID);

    expect(mailbox.data.map((voicemail) => voicemail.key)).toEqual([KEY, "vm-older"]);
    expect(mailbox.truncated).toBe(false);
    const [first] = mailbox.data;
    expect(first?.id).toBe(`${SUBSCRIBER_ID}:${KEY}`);
    expect(first?.subscriberId).toBe(SUBSCRIBER_ID);
    expect(first?.state).toBe("new");
    expect(first?.mailbox).toBe("101");
    expect(first?.domain).toBe("acme.example");
    expect(first?.fromNumber).toBe("+15125550100");
    expect(first?.fromName).toBe("Ada Lovelace");
    expect(first?.recordedAt?.toISOString()).toBe("2026-12-09T15:30:12.000Z");
    expect(first?.durationSeconds).toBe(44);
    expect(first?.forwardedFrom).toBeNull();
    expect(first?.transcriptStatus).toBe("available");
    // The list serves neither: null means "not served here".
    expect(first?.contentType).toBeNull();
    expect(first?.contentUrl).toBeNull();
    expect(Object.isFrozen(first)).toBe(true);
    expect(Object.isFrozen(mailbox.data)).toBe(true);
  });

  it("reads truncated from meta", async () => {
    server.use(http.get(VOICEMAILS_URL, () => HttpResponse.json({ data: [listItem()], meta: { truncated: true } })));

    expect((await client().pbx.voicemails.list(SUBSCRIBER_ID)).truncated).toBe(true);
  });

  it("answers an empty mailbox with an empty array, not an error", async () => {
    server.use(http.get(VOICEMAILS_URL, () => HttpResponse.json({ data: [] })));

    const mailbox = await client().pbx.voicemails.list(SUBSCRIBER_ID, { state: "deleted" });

    expect(mailbox.data).toEqual([]);
    expect(mailbox.truncated).toBe(false);
  });

  it("throws a subscriber that is not yours as a 404 not_found", async () => {
    server.use(http.get(VOICEMAILS_URL, () => refusal(404, "not_found")));

    const error = await client().pbx.voicemails.list(SUBSCRIBER_ID).catch((caught: unknown) => caught);

    expect(error).toBeInstanceOf(NotFoundError);
    expect((error as NotFoundError).code).toBe("not_found");
  });

  it("throws no answer as an ApiConnectionError, which may be sent again", async () => {
    // Node's fetch on a refused connection: a TypeError whose cause names the code.
    const refused = new TypeError("fetch failed", {
      cause: Object.assign(new Error("connect ECONNREFUSED"), { code: "ECONNREFUSED" }),
    });
    const ringivo = new Ringivo({
      baseUrl: BASE_URL,
      clientId: "cid",
      clientSecret: "csecret",
      tenant: "0198c4a1-3d4e-7f50-a1b2-c3d4e5f6a7b8",
      scopes: ["pbx-voicemails:read"],
      fetch: (request: Request) => (request.url === TOKEN_URL ? fetch(request) : Promise.reject(refused)),
    });

    const error = await ringivo.pbx.voicemails
      .list(SUBSCRIBER_ID, {}, { maxRetries: 0 })
      .catch((caught: unknown) => caught);

    expect(error).toBeInstanceOf(ApiConnectionError);
    expect(isRetryable(error)).toBe(true);
  });
});

describe("voicemails.get", () => {
  it("reads the link and the media type", async () => {
    const calls = new Calls();
    server.use(
      http.get(VOICEMAIL_URL, async ({ request }) => {
        await calls.record(request);
        return HttpResponse.json(read());
      }),
    );

    const voicemail = await client().pbx.voicemails.get(SUBSCRIBER_ID, KEY);

    expect(calls.last.request.headers.get("authorization")).toBe("Bearer tok");
    expect(voicemail.key).toBe(KEY);
    expect(voicemail.subscriberId).toBe(SUBSCRIBER_ID);
    expect(voicemail.contentType).toBe("audio/wav");
    expect(voicemail.contentUrl).toBe(CONTENT_URL);
    expect(voicemail.transcriptStatus).toBe("available");
  });

  it("reads the call record that left the message, and null when the API names none", async () => {
    const callRecordId = "0b0e5a4e-6f5c-5a1e-9d3c-2f4a8b1c7d90";
    server.use(http.get(VOICEMAIL_URL, () => HttpResponse.json(read({ callRecordId }))));
    const named = await client().pbx.voicemails.get(SUBSCRIBER_ID, KEY);

    server.use(http.get(VOICEMAIL_URL, () => HttpResponse.json(read({ callRecordId: null }))));
    const unnamed = await client().pbx.voicemails.get(SUBSCRIBER_ID, KEY);

    server.use(http.get(VOICEMAIL_URL, () => HttpResponse.json(read())));
    const absent = await client().pbx.voicemails.get(SUBSCRIBER_ID, KEY);

    expect(named.callRecordId).toBe(callRecordId);
    expect(unnamed.callRecordId).toBeNull();
    expect(absent.callRecordId).toBeNull();
  });

  it("reads a forwarded copy's source mailbox, and a caller that is not a number as null", async () => {
    server.use(http.get(VOICEMAIL_URL, () => HttpResponse.json(read({ forwardedFrom: "102", fromNumber: null }))));

    const voicemail = await client().pbx.voicemails.get(SUBSCRIBER_ID, KEY);

    expect(voicemail.forwardedFrom).toBe("102");
    expect(voicemail.fromNumber).toBeNull();
  });

  it("keeps a key inside its own path segment", async () => {
    const calls = new Calls();
    server.use(
      http.get(`${VOICEMAILS_URL}/:key`, async ({ request }) => {
        await calls.record(request);
        return refusal(404, "voicemail_not_found");
      }),
    );

    await client().pbx.voicemails.get(SUBSCRIBER_ID, "../../devices").catch(() => undefined);

    expect(calls.last.url.pathname).toBe(`/v1/pbx/subscribers/${SUBSCRIBER_ID}/voicemails/..%2F..%2Fdevices`);
  });

  it("throws a voicemail that left the mailbox as a 404 voicemail_not_found", async () => {
    server.use(http.get(VOICEMAIL_URL, () => refusal(404, "voicemail_not_found")));

    const error = await client().pbx.voicemails.get(SUBSCRIBER_ID, KEY).catch((caught: unknown) => caught);

    expect(error).toBeInstanceOf(NotFoundError);
    expect((error as NotFoundError).code).toBe("voicemail_not_found");
    expect(isRetryable(error)).toBe(false);
  });

  it("throws a credential without the scope as a 403", async () => {
    server.use(http.get(VOICEMAIL_URL, () => refusal(403, "forbidden")));

    const error = await client().pbx.voicemails.get(SUBSCRIBER_ID, KEY).catch((caught: unknown) => caught);

    expect(error).toBeInstanceOf(PermissionDeniedError);
  });

  it("throws the phone system not answering as a 503 with its Retry-After", async () => {
    server.use(http.get(VOICEMAIL_URL, () => refusal(503, "voicemail_source_unavailable", { "Retry-After": "7" })));

    const error = await client()
      .pbx.voicemails.get(SUBSCRIBER_ID, KEY, { maxRetries: 0 })
      .catch((caught: unknown) => caught);

    expect(error).toBeInstanceOf(InternalServerError);
    expect((error as InternalServerError).statusCode).toBe(503);
    expect((error as InternalServerError).code).toBe("voicemail_source_unavailable");
    expect((error as InternalServerError).retryAfter).toBe(7);
    expect(isRetryable(error)).toBe(true);
  });

  it("sends a read again after a 503, and answers the voicemail that follows", async () => {
    const calls = new Calls();
    const answers = [
      () => refusal(503, "voicemail_source_unavailable", { "Retry-After": "0" }),
      () => HttpResponse.json(read()),
    ];
    server.use(
      http.get(VOICEMAIL_URL, async ({ request }) => {
        await calls.record(request);
        return answers.shift()!();
      }),
    );

    const voicemail = await client().pbx.voicemails.get(SUBSCRIBER_ID, KEY);

    expect(voicemail.key).toBe(KEY);
    expect(calls.count).toBe(2);
  });
});

describe("voicemails.transcript", () => {
  it("reads the plain text from the voicemail's own transcript sub-resource", async () => {
    const calls = new Calls();
    server.use(
      http.get(TRANSCRIPT_URL, async ({ request }) => {
        await calls.record(request);
        return HttpResponse.json(transcriptDocument());
      }),
    );

    const transcript = await client().pbx.voicemails.transcript(SUBSCRIBER_ID, KEY);

    expect(calls.last.request.headers.get("authorization")).toBe("Bearer tok");
    expect(transcript.id).toBe(`${SUBSCRIBER_ID}:${KEY}`);
    expect(transcript.voicemailId).toBe(`${SUBSCRIBER_ID}:${KEY}`);
    expect(transcript.text).toBe(TEXT);
    expect(transcript.language).toBe("en-US");
    expect(transcript.createdAt?.toISOString()).toBe("2026-12-09T15:31:02.000Z");
  });

  it("reads a message with no speech as an empty text, not null", async () => {
    server.use(http.get(TRANSCRIPT_URL, () => HttpResponse.json(transcriptDocument({ text: "" }))));

    const transcript = await client().pbx.voicemails.transcript(SUBSCRIBER_ID, KEY);

    expect(transcript.text).toBe("");
  });

  it("throws a voicemail we did not transcribe as a 404 voicemail_transcript_not_found", async () => {
    server.use(http.get(TRANSCRIPT_URL, () => refusal(404, "voicemail_transcript_not_found")));

    const error = await client().pbx.voicemails.transcript(SUBSCRIBER_ID, KEY).catch((caught: unknown) => caught);

    expect(error).toBeInstanceOf(NotFoundError);
    expect((error as NotFoundError).code).toBe("voicemail_transcript_not_found");
    expect(isRetryable(error)).toBe(false);
  });

  it("keeps a key inside its own path segment", async () => {
    const calls = new Calls();
    server.use(
      http.get(`${VOICEMAILS_URL}/:key/transcript`, async ({ request }) => {
        await calls.record(request);
        return refusal(404, "voicemail_not_found");
      }),
    );

    await client().pbx.voicemails.transcript(SUBSCRIBER_ID, "../../devices").catch(() => undefined);

    expect(calls.last.url.pathname).toBe(
      `/v1/pbx/subscribers/${SUBSCRIBER_ID}/voicemails/..%2F..%2Fdevices/transcript`,
    );
  });
});

describe("voicemails.download", () => {
  it("follows the voicemail's signed link with no bearer token, exactly as minted", async () => {
    const downloads = new Calls();
    server.use(
      http.get(VOICEMAIL_URL, () => HttpResponse.json(read())),
      http.get(CONTENT_PATH, async ({ request }) => {
        await downloads.record(request);
        return new HttpResponse(new Uint8Array([0x52, 0x49, 0x46, 0x46]), { headers: { "Content-Type": "audio/wav" } });
      }),
    );
    const ringivo = client();

    const bytes = await ringivo.pbx.voicemails.download(await ringivo.pbx.voicemails.get(SUBSCRIBER_ID, KEY));

    expect([...bytes]).toEqual([0x52, 0x49, 0x46, 0x46]);
    expect(downloads.last.request.headers.get("authorization")).toBeNull();
    expect(downloads.last.request.headers.get("range")).toBeNull();
    // It drops the token and nothing else: the User-Agent stays.
    expect(downloads.last.request.headers.get("user-agent")).toBe(`Ringivo/TS ${VERSION}`);
    expect(downloads.last.request.url).toBe(CONTENT_URL);
  });

  it.each([null, ""])("refuses a voicemail whose contentUrl is %j before anything is sent", async (contentUrl) => {
    const calls = new Calls();
    server.use(
      http.get(`${BASE_URL}/*`, async ({ request }) => {
        await calls.record(request);
        return HttpResponse.json({});
      }),
    );

    await expect(client().pbx.voicemails.download({ contentUrl })).rejects.toThrow(/pbx\.voicemails\.get\(\)/);
    expect(calls.count).toBe(0);
  });

  it("throws an expired or changed link as a 403", async () => {
    server.use(http.get(CONTENT_PATH, () => refusal(403, null)));

    const error = await client().pbx.voicemails.download({ contentUrl: CONTENT_URL }).catch((caught: unknown) => caught);

    expect(error).toBeInstanceOf(PermissionDeniedError);
    expect(isRetryable(error)).toBe(false);
  });

  it("throws a message that left the mailbox after the read as a 404", async () => {
    server.use(http.get(CONTENT_PATH, () => refusal(404, "not_found")));

    const error = await client().pbx.voicemails.download({ contentUrl: CONTENT_URL }).catch((caught: unknown) => caught);

    expect(error).toBeInstanceOf(NotFoundError);
  });
});

describe("voicemails.save", () => {
  it("posts no body to the save URL and reads the saved voicemail", async () => {
    const calls = new Calls();
    server.use(
      http.post(`${VOICEMAIL_URL}/save`, async ({ request }) => {
        await calls.record(request);
        // The `saveVoicemail` example: a list item, saved, with no link and no turns.
        return HttpResponse.json({ data: listItem({ state: "saved" }) });
      }),
    );

    const voicemail = await client().pbx.voicemails.save(SUBSCRIBER_ID, KEY);

    expect(calls.count).toBe(1);
    expect(calls.last.body).toBe("");
    expect(calls.last.request.headers.get("authorization")).toBe("Bearer tok");
    expect(voicemail.key).toBe(KEY);
    expect(voicemail.state).toBe("saved");
    expect(voicemail.contentUrl).toBeNull();
  });

  it("is sent again after a 503, as the API asks, and answers the saved voicemail", async () => {
    const calls = new Calls();
    const answers = [
      () => refusal(503, "voicemail_source_unavailable", { "Retry-After": "0" }),
      () => HttpResponse.json({ data: listItem({ state: "saved" }) }),
    ];
    server.use(
      http.post(`${VOICEMAIL_URL}/save`, async ({ request }) => {
        await calls.record(request);
        return answers.shift()!();
      }),
    );

    const voicemail = await client().pbx.voicemails.save(SUBSCRIBER_ID, KEY);

    expect(voicemail.state).toBe("saved");
    expect(calls.count).toBe(2);
  });

  it("throws the last 503 with its Retry-After when no retry is left", async () => {
    server.use(
      http.post(`${VOICEMAIL_URL}/save`, () => refusal(503, "voicemail_source_unavailable", { "Retry-After": "5" })),
    );

    const error = await client()
      .pbx.voicemails.save(SUBSCRIBER_ID, KEY, { maxRetries: 0 })
      .catch((caught: unknown) => caught);

    expect(error).toBeInstanceOf(InternalServerError);
    expect((error as InternalServerError).code).toBe("voicemail_source_unavailable");
    expect((error as InternalServerError).retryAfter).toBe(5);
  });

  it("throws a message the phone system already removed as a 404 voicemail_not_found, sent once", async () => {
    const calls = new Calls();
    server.use(
      http.post(`${VOICEMAIL_URL}/save`, async ({ request }) => {
        await calls.record(request);
        return refusal(404, "voicemail_not_found");
      }),
    );

    const error = await client().pbx.voicemails.save(SUBSCRIBER_ID, KEY).catch((caught: unknown) => caught);

    expect(error).toBeInstanceOf(NotFoundError);
    expect((error as NotFoundError).code).toBe("voicemail_not_found");
    expect(calls.count).toBe(1);
  });
});

describe("voicemails.delete", () => {
  it("sends a DELETE to the voicemail and resolves on the 204", async () => {
    const calls = new Calls();
    server.use(
      http.delete(VOICEMAIL_URL, async ({ request }) => {
        await calls.record(request);
        return new HttpResponse(null, { status: 204 });
      }),
    );

    await expect(client().pbx.voicemails.delete(SUBSCRIBER_ID, KEY)).resolves.toBeUndefined();
    expect(calls.count).toBe(1);
    expect(calls.last.request.headers.get("authorization")).toBe("Bearer tok");
  });

  it("is sent again after a 503, and resolves on the 204 that follows", async () => {
    const calls = new Calls();
    const answers = [
      () => refusal(503, "voicemail_source_unavailable", { "Retry-After": "0" }),
      () => new HttpResponse(null, { status: 204 }),
    ];
    server.use(
      http.delete(VOICEMAIL_URL, async ({ request }) => {
        await calls.record(request);
        return answers.shift()!();
      }),
    );

    await expect(client().pbx.voicemails.delete(SUBSCRIBER_ID, KEY)).resolves.toBeUndefined();
    expect(calls.count).toBe(2);
  });

  it("throws a credential with the read scope only as a 403, sent once", async () => {
    const calls = new Calls();
    server.use(
      http.delete(VOICEMAIL_URL, async ({ request }) => {
        await calls.record(request);
        return refusal(403, "forbidden");
      }),
    );

    const error = await client().pbx.voicemails.delete(SUBSCRIBER_ID, KEY).catch((caught: unknown) => caught);

    expect(error).toBeInstanceOf(PermissionDeniedError);
    expect(calls.count).toBe(1);
  });
});

describe("pbxHost, the server a voicemail webhook named", () => {
  /** Answers every voicemail call, and records it. */
  function answerEverything(): Calls {
    const calls = new Calls();
    server.use(
      http.all(`${BASE_URL}/v1/*`, async ({ request }) => {
        await calls.record(request);
        return HttpResponse.json(read());
      }),
    );
    return calls;
  }

  const CALLS: Record<string, (options?: VoicemailRequestOptions) => Promise<unknown>> = {
    get: (options) => client().pbx.voicemails.get(SUBSCRIBER_ID, KEY, options),
    transcript: (options) => client().pbx.voicemails.transcript(SUBSCRIBER_ID, KEY, options),
    save: (options) => client().pbx.voicemails.save(SUBSCRIBER_ID, KEY, options),
    delete: (options) => client().pbx.voicemails.delete(SUBSCRIBER_ID, KEY, options),
  };

  describe.each([
    ["get", "GET", VOICEMAIL_URL],
    ["transcript", "GET", TRANSCRIPT_URL],
    ["save", "POST", `${VOICEMAIL_URL}/save`],
    ["delete", "DELETE", VOICEMAIL_URL],
  ])("on voicemails.%s", (call, method, url) => {
    it.each<[string, VoicemailRequestOptions | undefined, string]>([
      ["a host as one query parameter", { pbxHost: PBX_HOST }, `?pbxHost=${PBX_HOST}`],
      ["null as no parameter", { pbxHost: null }, ""],
      ["undefined as no parameter", { pbxHost: undefined }, ""],
      ["no parameter for a call written before it existed", { maxRetries: 0 }, ""],
      ["no parameter for a call with no options", undefined, ""],
    ])("sends %s", async (_name, options, query) => {
      const calls = answerEverything();

      await CALLS[call]!(options);

      expect(calls.last.request.method).toBe(method);
      expect(calls.last.request.url).toBe(`${url}${query}`);
    });
  });

  it("keeps the per-call options beside it", async () => {
    const calls = answerEverything();

    await client().pbx.voicemails.get(SUBSCRIBER_ID, KEY, {
      pbxHost: PBX_HOST,
      headers: { "X-Correlation-Id": "job-7" },
    });

    expect(calls.last.url.searchParams.get("pbxHost")).toBe(PBX_HOST);
    expect(calls.last.request.headers.get("x-correlation-id")).toBe("job-7");
  });

  // The three bodies a receiver can get, typed against the generated shapes:
  // `npm run typecheck` fails the day a sync makes `pbxHost` required, or no
  // longer nullable. The last one is a body made before the API sent the
  // member (a delivery that is sent again keeps the body it was made with).
  const NAMES_A_SERVER: components["schemas"]["VoicemailEvent"] = {
    eventId: "9c3e2a71-4b5d-5e6f-8a9b-0c1d2e3f4a5b",
    type: "pbx.voicemail.created",
    occurredAt: "2026-12-11T15:30:12+00:00",
    data: { subscriberId: SUBSCRIBER_ID, key: KEY, pbxHost: PBX_HOST },
  };
  const NAMES_NONE: components["schemas"]["VoicemailTranscriptCreatedEvent"] = {
    eventId: "6f1c2b8e-0a4d-5e7f-9b3a-1c2d3e4f5a6b",
    type: "pbx.voicemail_transcript.created",
    occurredAt: "2026-12-11T15:30:41+00:00",
    data: { subscriberId: SUBSCRIBER_ID, key: KEY, pbxHost: null },
  };
  const MADE_BEFORE_THE_MEMBER: components["schemas"]["VoicemailEvent"] = {
    eventId: "1a2b3c4d-5e6f-5a7b-8c9d-0e1f2a3b4c5d",
    type: "pbx.voicemail.saved",
    occurredAt: "2026-12-11T16:02:47+00:00",
    data: { subscriberId: SUBSCRIBER_ID, key: KEY },
  };

  it.each([
    ["a host", NAMES_A_SERVER, `?pbxHost=${PBX_HOST}`],
    ["null", NAMES_NONE, ""],
    ["no member", MADE_BEFORE_THE_MEMBER, ""],
  ])("goes back on the read from a webhook body with %s", async (_name, body, query) => {
    const calls = answerEverything();

    // A voicemail event is no message event: the parser hands its body back whole.
    const event = parseMessageEvent(JSON.parse(JSON.stringify(body)));
    const { subscriberId, key, pbxHost } = event.raw.data as typeof body.data;
    await client().pbx.voicemails.get(subscriberId, key, { pbxHost });

    expect(event.type).toBeNull();
    expect(event.raw).toEqual(body);
    expect(calls.last.request.url).toBe(`${VOICEMAIL_URL}${query}`);
  });
});
