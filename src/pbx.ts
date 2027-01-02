/**
 * Your customers' phone systems: who has an extension, what is registered,
 * what was called — asking somebody's phone to place a call, and asking for a
 * call's transcript.
 *
 * -- ONE NAMESPACE, FIVE COLLECTIONS AND TWO ACTIONS ------------------------
 * `client.pbx.subscribers` are every extension on the phone system — people
 * AND machines, told apart by `kind` — `client.pbx.devices` the SIP
 * registrations their phones made, and `client.pbx.callRecords` the call log.
 * There are two actions. `client.pbx.subscribers.call()` has a subscriber's
 * phone place a call, so the call goes out as them.
 * `client.pbx.callRecords.requestTranscript()` asks the phone system to
 * transcribe one capture of a call. One setting is written too: a
 * subscriber's app page (`subscribers.setAppPage()`, `getAppPage()`,
 * `clearAppPage()`; appPages.ts), which needs `pbx-app-pages:write`.
 *
 * They sit under `client.pbx` rather than at the top level because `devices`
 * is a word other products use for other things. One namespace keeps the
 * phone system's collections reading as one subject.
 *
 * -- EVERY READ IS SCOPED, AND THERE IS NO UNSCOPED FORM --------------------
 * A `/v1/pbx/` read reaches the PBX domains of the customers your credential
 * may read, and nothing else. A credential that reaches no customer with a
 * phone system is refused with a **400** rather than handed an empty page, so
 * "nobody has a phone system yet" never reads as "nobody has any subscribers".
 * Narrow to one customer with `customer`.
 *
 * -- WHAT IS SPEC-TYPED, AND WHAT IS HAND-BUILT -----------------------------
 * The reads, `callRecords.requestTranscript()`, which sends no body, and the
 * three app page calls, whose set sends flat JSON, go through the
 * `openapi-fetch` client in client.ts, so `src/_generated/schema.d.ts`
 * type-checks their paths, their query members, the set's body and their
 * response bodies at compile time.
 *
 * `subscribers.call()` sends its document through `client.request()` instead, for
 * the one reason `faxAccountUsers.create()` does: a JSON:API resource route
 * answers 415 to the `application/json` a body with no explicit type gets,
 * and the shared transport is built with `Accept` alone. ITS BODY IS
 * SPEC-TYPED ALL THE SAME — the document is declared as the generated
 * `PbxCallRequest`, so a member this package spells wrongly is a compile
 * error rather than a 422 somebody reads out of a log.
 *
 * -- VOICEMAIL IS READ FROM THE PHONE SYSTEM, ONE MAILBOX AT A TIME ---------
 * `client.pbx.voicemails` is a collection too. A voicemail lives under
 * its subscriber, so each call names the subscriber, and the API keeps no
 * copy: every read asks the phone system, which can answer 503
 * `voicemail_source_unavailable`. It needs its own scopes:
 * `pbx-voicemails:read`, and `pbx-voicemails:write` for its two moves,
 * `save()` (or restore from the trash) and `delete()` (to the trash). The
 * reads and the moves are spec-typed like the others; the audio is a signed
 * link, followed without the bearer token.
 *
 * -- SHARED CONTACTS ARE READ AND WRITTEN -----------------------------------
 * `client.pbx.contacts` is the shared contact list of a customer
 * (pbxContacts.ts), with its own scopes, `pbx-contacts:read` and
 * `pbx-contacts:write`.
 *
 * -- THE WIRE IS camelCase HERE --------------------------------------------
 * `/v1/pbx/` attributes and filters are spelled `startedAfter`,
 * `displayName`, `includeHidden`, and the recordings and transcripts
 * documents `byteSize`, `contentUrl`, `expiresAt` — the API's own spelling
 * since its 2026-09 rename. The kebab-case names are no longer read.
 */
import type { components } from "./_generated/schema.js";
import type { Ringivo } from "./client.js";
import { callOptions, type RequestOptions, sendThrough } from "./client.js";
import { type PagePromise, paginate } from "./pagination.js";
import { JSON_MEDIA_TYPE, JSONAPI_MEDIA_TYPE, transportOf } from "./client.js";
import { appPageBody, type SetAppPageOptions } from "./appPages.js";
import { PbxContacts } from "./pbxContacts.js";
import {
  type AppPage,
  appPageFromResource,
  type CallRecord,
  type CallRecordPage,
  type PbxCall,
  type PbxDevice,
  type PbxDevicePage,
  type PbxSubscriber,
  type PbxSubscriberPage,
  type RawJson,
  type Recording,
  type Transcript,
  type Voicemail,
  type VoicemailList,
  type VoicemailTranscript,
  callRecordFromResource,
  callRecordPageFromDocument,
  isRecord,
  pbxCallFromResource,
  pbxDeviceFromResource,
  pbxDevicePageFromDocument,
  pbxSubscriberFromResource,
  pbxSubscriberPageFromDocument,
  recordingsFromDocument,
  transcriptFromResource,
  transcriptsFromDocument,
  voicemailFromResource,
  voicemailListFromDocument,
  voicemailTranscriptFromResource,
} from "./models.js";
import { downloadUnauthenticated } from "./download.js";
import { pathSegment } from "./pathSegment.js";

/** What `pbx.callRecords.list()` accepts. Every member narrows the log. */
export interface ListCallRecordsOptions {
  /** Only the calls on this customer's PBX domain. */
  customer?: string;
  /**
   * Calls that started at or after this moment, RFC 3339.
   *
   * **The range decides which months are read at all.** The switch keeps one
   * table per month, so this and `startedBefore` pick the tables that are
   * opened: with no range you get the current and the previous month, and a
   * range wider than 13 months is refused with a 400.
   */
  startedAfter?: string;
  /** Calls that started at or before this moment, RFC 3339. */
  startedBefore?: string;
  /**
   * Which way the call went.
   *
   * **Narrow on purpose.** A word outside this list is refused with a 400
   * rather than answered with an empty page, so widening the option to
   * `string` would invite a value the server will not take. `CallRecord`'s
   * own `direction` IS wide, because the switch may record an integer this
   * API has no word for — the two differ deliberately.
   */
  direction?: "inbound" | "outbound" | "internal";
  /**
   * Ask for the EXTENDED tier: the member names to serve, in the API's own
   * camelCase — `["direction", "startedAt", "vendorId", "terminatedTo"]`.
   *
   * **A sparse fieldset NARROWS rather than adds**: name the standard members
   * you still want beside the extended ones, or they come back null. Leave it
   * off for the standard tier. A name the API does not publish is a 400.
   */
  fields?: readonly string[];
  /**
   * Calls with this PBX **subscriber id** on either leg — placed by them or
   * taken by them. The id of a `pbx.subscribers` row, never an extension.
   */
  subscriber?: string;
  /**
   * The records that carry ONE call id: the `id` that
   * `pbx.subscribers.call()` returned, a leg's SIP Call-ID (`origCallId` or
   * `termCallId` on a record), or the `callId` of a `pbx.recording.created`
   * or `pbx.transcript.created` webhook. A click-to-dial call's record
   * appears once the call has ended.
   *
   * **The date range still applies.** The call id is matched only inside the
   * months `startedAfter` and `startedBefore` cover, and with neither that is
   * the current and the previous month. To find an older call, pass a range
   * that covers when it was placed.
   *
   * An empty page means the call has not ended yet, it was placed outside the
   * range, or the id names no call. It is never an error.
   *
   * One click-to-dial call writes two records — the phone system rings the
   * subscriber first, then dials out — and by default the list returns the visible
   * dial-out record. The hidden leg that rang the subscriber comes back only
   * with `includeHidden: true`.
   */
  callId?: string;
  /**
   * Also return the records the phone system marks hidden.
   *
   * They are left out of a list and served on a direct `get()`, which is the
   * asymmetry the phone system's own portal has. Pass `true` to put them back
   * into the list.
   */
  includeHidden?: boolean;
  /**
   * Walk forward: the previous page's `CallRecordPage.nextCursor`. Cannot be
   * combined with `before`.
   */
  after?: string;
  /**
   * Walk backward from a cursor you already hold — this is how you poll for
   * rows that arrived since your last read. Cannot be combined with `after`.
   */
  before?: string;
  /**
   * `-startedAt` (the default, newest first) or `startedAt`. A cursor belongs
   * to the order that made it, so keep `sort` the same while you walk a list.
   */
  sort?: "-startedAt" | "startedAt";
  /** Rows per page. The default is 25 and the ceiling is 100. */
  pageSize?: number;
}

/** What `pbx.subscribers.list()` accepts. Every member narrows the collection. */
export interface ListPbxSubscribersOptions {
  /** Only the subscribers of this customer's PBX domain. */
  customer?: string;
  /** Exact match on the EXTENSION. `101` does not match `1010`. */
  user?: string;
  /**
   * Case-insensitive substring match on the display name, first name, last
   * name or extension — the one parameter behind a directory search box.
   */
  search?: string;
  /**
   * Only these kinds: one word (`"user"`), a comma list
   * (`"call_queue,auto_attendant"`) or an array of words. See
   * `PbxSubscriber.kind` for the words. A word the API does not know is
   * refused with a 400 that names the accepted words, never answered with an
   * empty page.
   *
   * `string` rather than a union on purpose: the vocabulary may grow, and a
   * word the server accepts tomorrow should not need a new SDK today.
   */
  kind?: string | readonly string[];
  /**
   * `true` for subscribers with at least one device registration, `false`
   * for those with none. A click-to-call picker sends
   * `{ kind: "user", hasDevices: true }`.
   */
  hasDevices?: boolean;
  /**
   * Walk forward: the previous page's `PbxSubscriberPage.nextCursor`. Cannot be
   * combined with `before`.
   */
  after?: string;
  /**
   * Walk backward from a cursor you already hold — this is how you poll for
   * rows that arrived since your last read. Cannot be combined with `after`.
   */
  before?: string;
  /**
   * `user` (the default) or `displayName`, either reversed with a leading
   * `-`. Keep `sort` the same while you walk a list.
   */
  sort?: "user" | "-user" | "displayName" | "-displayName";
  /** Rows per page. The default is 25 and the ceiling is 100. */
  pageSize?: number;
}

/** What `pbx.devices.list()` accepts. Every member narrows the collection. */
export interface ListPbxDevicesOptions {
  /** Only the registrations on this customer's PBX domain. */
  customer?: string;
  /**
   * Only the registrations belonging to this PBX **subscriber id** — the id
   * of a `pbx.subscribers` row, not an extension. An id you cannot reach
   * answers an empty page rather than a refusal.
   */
  subscriber?: string;
  /** `true` for registrations that have not expired, `false` for the rest. */
  registered?: boolean;
  /**
   * Walk forward: the previous page's `PbxDevicePage.nextCursor`. Cannot be
   * combined with `before`.
   */
  after?: string;
  /**
   * Walk backward from a cursor you already hold — this is how you poll for
   * rows that arrived since your last read. Cannot be combined with `after`.
   */
  before?: string;
  /** `aor` (the default) or `-aor`. Keep `sort` the same while you walk a list. */
  sort?: "aor" | "-aor";
  /** Rows per page. The default is 25 and the ceiling is 100. */
  pageSize?: number;
}

/** What `pbx.subscribers.call()` accepts. Only `destination` is required. */
export interface PlaceCallOptions {
  /**
   * Who to call: E.164 with a leading `+`, or an extension of 2 to 7 digits.
   * Anything else is refused with a 422 pointing at
   * `/data/attributes/destination`.
   */
  destination: string;
  /**
   * The number the called party sees — E.164, with or without the `+`. A ten
   * digit North American number is accepted too and answered with its country
   * code. A value that is not a telephone number is refused rather than
   * ignored. Omit it to use the subscriber's own caller ID.
   *
   * **`PbxCall.callerId` is not an echo of what you sent**: the platform
   * stores caller IDs as E.164 WITHOUT the plus, and answers with the
   * spelling the called party will see.
   */
  callerId?: string;
  /**
   * Ask the subscriber's device to answer automatically, where it supports
   * that. `false` unless you say otherwise.
   */
  autoAnswer?: boolean;
  /**
   * Which of the subscriber's registrations to place the call from, by its
   * `pbx.devices` id.
   *
   * **The device must be that subscriber's own** — one that is not is
   * refused with a 422 pointing at `/data/attributes/device`, whether it
   * belongs to somebody else or does not exist, and nothing is dialled. The
   * two are deliberately one answer: a device id is a client-supplied name
   * for hardware on a shared platform, and telling them apart would say
   * whose it is. The check includes a subscriber with the SAME EXTENSION on
   * another domain, which is the case that would otherwise reach a stranger. Omit
   * it and the platform chooses.
   */
  device?: string;
  /**
   * Your key for this call, sent as the `Idempotency-Key` header: 1 to 255
   * printable ASCII characters, such as a UUID or your own reference
   * (`crm-task-8812-dial`). **A fresh UUID is generated when you do not pass
   * one**, which makes a single call safe; pass your own — and reuse it — if
   * you intend to retry a call whose answer you never saw. The same key with
   * the same request replays the first call instead of dialling again.
   *
   * The key belongs to this endpoint and to the customer or tenant your
   * credential acts for, and the API keeps it for at least 24 hours. The same
   * key with a different request (another destination, another subscriber) is
   * a **422** `idempotency_key_reused`; the same key while the first request
   * still runs is a **409** `idempotency_key_in_use`, whose `retryAfter` says
   * when to send it again, with the same key (`isRetryable()` is `true` for
   * it). Spaces around the key are trimmed (by `Headers`, and again by the
   * API). A key that is blank after that, `""` included, is sent as given and
   * refused with a **400** `idempotency_key_required` — it is never replaced
   * with a fresh one. A key longer than 255 characters, or with a character
   * that is not printable ASCII, is a **400** `idempotency_key_invalid`; a
   * character above U+00FF never leaves this client, because `Headers`
   * throws a `TypeError` first. Nothing is dialled on any of these refusals.
   */
  idempotencyKey?: string;
}

/**
 * The click-to-dial document as the spec declares it.
 *
 * Local and unexported, so nothing generated crosses the public boundary —
 * the same shape `faxAccountUsers.ts` and `webhookEndpoints.ts` use for
 * their write documents. What it buys is that a member misspelled here is a
 * compile error rather than a 422 read back out of a log.
 */
type CallRequest = components["schemas"]["PbxCallRequest"];

/** The `client.pbx.callRecords` namespace. */
export class CallRecords {
  constructor(private readonly client: Ringivo) {}

  /**
   * One page of call records, newest first.
   *
   * **Name a date range unless you mean the last two months.** The switch
   * keeps one table per month and the range picks which are opened, so the
   * default is the current month and the previous one — not "everything".
   * A range wider than 13 months is refused with a 400.
   *
   * Hidden records are left out here and served by `get()`.
   *
   * `callId` finds the records that carry one call id — what a click-to-dial
   * became (pass the `id` that `pbx.subscribers.call()` returned, once the
   * call has ended), a leg's SIP Call-ID, or a recording webhook's `callId`.
   * The date range above still applies to it, so name one that covers an
   * older call.
   *
   * Needs `pbx-call-records:read`.
   */
  list(options: ListCallRecordsOptions = {}, requestOptions?: RequestOptions): PagePromise<CallRecord> {
    return paginate(
      async (after) => {
        const { data } = await transportOf(this.client)["/v1/pbx/call-records"].GET({
          params: {
            query: {
              "page[after]": after,
              "page[before]": options.before,
              "page[size]": options.pageSize,
              sort: options.sort,
              "filter[customer]": options.customer,
              "filter[startedAfter]": options.startedAfter,
              "filter[startedBefore]": options.startedBefore,
              "filter[direction]": options.direction,
              "fields[call-records]": joinedList(options.fields),
              "filter[subscriber]": options.subscriber,
              "filter[callId]": options.callId,
              "filter[includeHidden]": options.includeHidden,
            },
          },
          ...callOptions(this.client, requestOptions),
        });

        return callRecordPageFromDocument(isRecord(data) ? data : {});
      },
      { after: options.after, backward: options.before !== undefined },
    );
  }

  /**
   * Read one call record.
   *
   * A record the phone system marks hidden IS served here — the list leaves
   * it out, a direct read does not, which is what the phone system's own
   * portal does. A record outside your customers' domains answers 404.
   *
   * Needs `pbx-call-records:read`.
   */
  async get(callRecordId: string, requestOptions?: RequestOptions): Promise<CallRecord> {
    const { data } = await transportOf(this.client)["/v1/pbx/call-records/{callRecord}"].GET({
      ...callOptions(this.client, requestOptions),
      params: { path: { callRecord: idParam(callRecordId, "a call record id is required") } },
    });

    return callRecordFromResource(dataObject(data));
  }

  /**
   * Every capture of one call, each with a freshly minted content link.
   *
   * **NOT PAGINATED, and deliberately so**: this is the captures of ONE
   * call — bounded by its two legs, not a walk over a growing table — so
   * there is no `after`/`before` cursor to pass and nothing beyond this
   * array to walk. The console's own schema agrees: its collection
   * document carries no `links.next` or `meta.page` at all.
   *
   * Each `Recording.contentUrl` is short-lived. Call this again for a
   * fresh one rather than caching a URL past its `expiresAt`.
   *
   * A call outside your customers' domains answers **404**, not 403 — the
   * same posture `get()` has, so a stranger's call cannot be told apart
   * from one that does not exist anywhere.
   *
   * Needs `pbx-call-records:read` — the same scope `get()` and `list()`
   * need. Recording media is not a second resource to be granted: it is
   * the audio of a call log entry you can already read.
   */
  async recordings(callRecordId: string, requestOptions?: RequestOptions): Promise<readonly Recording[]> {
    const { data } = await transportOf(this.client)[
      "/v1/pbx/call-records/{callRecord}/recordings"
    ].GET({
      ...callOptions(this.client, requestOptions),
      params: { path: { callRecord: idParam(callRecordId, "a call record id is required") } },
    });

    return recordingsFromDocument(isRecord(data) ? data : {});
  }

  /**
   * One recording's audio: follows `recording.contentUrl` with NO bearer
   * token — the link is pre-signed — through the same path as
   * `faxes.media()`. The link expires (`recording.expiresAt`); read
   * `recordings()` again for a fresh one. `recording.contentType` names the
   * format of the bytes.
   *
   * Needs nothing beyond the link: the scope was spent minting it.
   */
  async downloadRecording(recording: Pick<Recording, "contentUrl">, requestOptions?: RequestOptions): Promise<Uint8Array> {
    const contentUrl: unknown = recording.contentUrl;
    if (typeof contentUrl !== "string" || contentUrl === "") {
      throw new Error(
        "this recording has no contentUrl, so there is nothing to download: read it with " +
          "callRecords.recordings() for a fresh link.",
      );
    }
    return downloadUnauthenticated(this.client, contentUrl, requestOptions);
  }

  /**
   * One item per capture of the call, with the state of its transcript.
   *
   * **One item per RECORDING, not one per transcript that exists**: a
   * capture with no words yet still appears, as a `Transcript` with
   * `status: "not_requested"` or `"pending"` and every other field null, so
   * you can tell "no
   * transcript yet" from "no recording at all". **NOT PAGINATED**, for the
   * same reason `recordings()` is not: the console's own transcript
   * collection document carries no `links.next` or `meta.page`.
   *
   * Each `Transcript.contentUrl` is short-lived, the same rule
   * `Recording.contentUrl` follows: call this again for a fresh one.
   *
   * This is the collection read only: `status` is `ready`, `pending` or
   * `not_requested`, and it carries no speaker turns. `transcript()` reads one
   * capture with its turns, and says when a transcription permanently gave up.
   * `requestTranscript()` asks for one.
   *
   * A call outside your customers' domains answers **404**, not 403 — the
   * same posture `get()` and `recordings()` have.
   *
   * Needs BOTH `pbx-call-records:read` AND `pbx-transcripts:read`, asked
   * in that order: the first decides whether you may see the call at all,
   * and the second — a separate grant, because the words of a call are
   * searchable and cheap to mine at scale in a way the call log itself is
   * not — decides whether you may see that anyone spoke. A caller without
   * it learns nothing about which captures have words.
   */
  async transcripts(callRecordId: string, requestOptions?: RequestOptions): Promise<readonly Transcript[]> {
    const { data } = await transportOf(this.client)[
      "/v1/pbx/call-records/{callRecord}/transcripts"
    ].GET({
      ...callOptions(this.client, requestOptions),
      params: { path: { callRecord: idParam(callRecordId, "a call record id is required") } },
    });

    return transcriptsFromDocument(isRecord(data) ? data : {});
  }

  /**
   * Read one capture's transcript, with its speaker turns.
   *
   * `recordingId` is the `id` of an item from `transcripts()` or
   * `recordings()` — the same id on both. The answer carries `segments`, the
   * turns of the conversation in the order they were spoken.
   *
   * **A 404 is not always "no such thing"**, and `ApiError.code` says which:
   * `transcript_not_requested` (nobody asked — call `requestTranscript()`),
   * `transcript_pending` (asked for, not written yet — ask again in a few
   * minutes), `transcript_failed` (transcription gave up; there is nothing to
   * wait for) or `not_found` (no such call of yours, or no such capture of it).
   *
   * Needs BOTH `pbx-call-records:read` AND `pbx-transcripts:read`.
   */
  async transcript(callRecordId: string, recordingId: string, requestOptions?: RequestOptions): Promise<Transcript> {
    const { data } = await transportOf(this.client)[
      "/v1/pbx/call-records/{callRecord}/transcripts/{recording}"
    ].GET({
      ...callOptions(this.client, requestOptions), params: { path: transcriptPath(callRecordId, recordingId) } });

    return transcriptFromResource(dataObject(data));
  }

  /**
   * Ask for one capture's transcript. The work is asynchronous.
   *
   * Returns at once. A **202** answers a `Transcript` with `status: "pending"`:
   * poll `transcript()` or `transcripts()` until it is `ready`, or subscribe to
   * the `pbx.transcript.created` webhook. A capture that is already
   * transcribed answers **200** with the `ready` transcript, and starts
   * nothing new.
   *
   * **It is safe to repeat.** A capture already asked for answers 202 again and
   * starts no second transcription.
   *
   * The refusals are typed, and both 429s carry `retryAfter` in seconds:
   *
   *  - `RecordingAudioMissingError` — 409: there is no audio for this capture.
   *  - `TranscriptionCappedError` — 429: the daily transcription budget is
   *    spent; it resets at 00:00 UTC.
   *  - `TranscriptRequestLimitedError` — 429: this call was asked about the
   *    maximum number of times in the window (3 a day by default, counted
   *    across all of the call's captures).
   *
   * Anything else is a plain `ApiError`: 404 `transcript_failed` when this
   * capture's transcription already gave up, or `not_found`; 503
   * `transcription_unavailable` when transcription on demand is not available.
   *
   * Needs `pbx-call-records:read` AND `pbx-transcripts:write`.
   */
  async requestTranscript(callRecordId: string, recordingId: string, requestOptions?: RequestOptions): Promise<Transcript> {
    const { data } = await transportOf(this.client)[
      "/v1/pbx/call-records/{callRecord}/transcripts/{recording}"
    ].POST({
      ...callOptions(this.client, requestOptions), params: { path: transcriptPath(callRecordId, recordingId) } });

    return transcriptFromResource(dataObject(data));
  }
}

/** The two path members of one voicemail, each refused by its own name when empty. */
function voicemailPath(subscriberId: string, key: string): { subscriber: string; key: string } {
  return {
    subscriber: idParam(subscriberId, "a pbx subscriber id is required"),
    key: idParam(key, "a voicemail key is required"),
  };
}

/** `pbxHost` as the query member, or no member: a webhook that names no server carries `null`. */
function pbxHostQuery(options: VoicemailRequestOptions = {}): { pbxHost?: string } {
  return typeof options.pbxHost === "string" ? { pbxHost: options.pbxHost } : {};
}

/** The two path members of one transcript, each refused by its own name when empty. */
function transcriptPath(
  callRecordId: string,
  recordingId: string,
): { callRecord: string; recording: string } {
  return {
    callRecord: idParam(callRecordId, "a call record id is required"),
    recording: idParam(recordingId, "a recording id is required"),
  };
}

/** The `client.pbx.subscribers` namespace. */
export class PbxSubscribers {
  constructor(private readonly client: Ringivo) {}

  /**
   * One page of subscribers — people and machines — by extension.
   *
   * `search` is the directory box — one substring across the display name,
   * both parts of the person's name and the extension. `user` is the exact
   * extension instead, and `101` does not match `1010`. `kind` and
   * `hasDevices` narrow to the rows a click-to-call picker wants:
   * `{ kind: "user", hasDevices: true }`.
   *
   * Needs `pbx-users:read`.
   */
  list(options: ListPbxSubscribersOptions = {}, requestOptions?: RequestOptions): PagePromise<PbxSubscriber> {
    return paginate(
      async (after) => {
        const { data } = await transportOf(this.client)["/v1/pbx/subscribers"].GET({
          params: {
            query: {
              "page[after]": after,
              "page[before]": options.before,
              "page[size]": options.pageSize,
              sort: options.sort,
              "filter[customer]": options.customer,
              "filter[user]": options.user,
              "filter[search]": options.search,
              "filter[kind]": joinedList(options.kind),
              "filter[hasDevices]": options.hasDevices,
            },
          },
          ...callOptions(this.client, requestOptions),
        });

        return pbxSubscriberPageFromDocument(isRecord(data) ? data : {});
      },
      { after: options.after, backward: options.before !== undefined },
    );
  }

  /**
   * Read one subscriber.
   *
   * A subscriber outside your customers' domains answers **404**, not 403 —
   * the same answer an id that names nothing gives.
   *
   * Needs `pbx-users:read`.
   */
  async get(subscriberId: string, requestOptions?: RequestOptions): Promise<PbxSubscriber> {
    const { data } = await transportOf(this.client)["/v1/pbx/subscribers/{subscriber}"].GET({
      ...callOptions(this.client, requestOptions),
      params: {
        path: { subscriber: idParam(subscriberId, "a pbx subscriber id is required") },
      },
    });

    return pbxSubscriberFromResource(dataObject(data));
  }

  /**
   * Have this subscriber's phone place a call — click-to-dial.
   *
   * The platform has that subscriber's phone place the call to
   * `destination`, so the call goes out as them rather than as you.
   *
   * **THE 202 IS NOT A CALL THAT HAPPENED.** It comes back the moment the
   * platform has accepted the request, so the `PbxCall` you get says
   * `status: "requested"` and nothing about how the call went. Its `id` is
   * the id the request was placed under, and it is how you find what the
   * call became: `pbx.callRecords.list({ callId: call.id })` returns its
   * record once the call has ended. A `CallRecord`'s own id comes from the
   * vendor row, so the two ids differ.
   *
   * **This is not undoable.** There is no cancel: once the request is
   * accepted, the call is out of your hands.
   *
   * **RETRY ONLY WITH THE SAME KEY.** Every request carries an
   * `Idempotency-Key`, which the API requires here: a request without one is
   * refused with a **400** `idempotency_key_required`. This method makes a
   * fresh key for each call when you pass no `idempotencyKey`, and sends the
   * same key again on the one retry it makes by itself (after a 401). That
   * makes ONE call safe, but a second `call()` with no key is a second phone
   * call to a real person. To retry a call whose answer you never saw — a
   * timeout, a dropped connection — pass your own `idempotencyKey` and send
   * the same request with it again: the API returns the first call's 202,
   * with the same id, and dials nothing. `PbxCall.idempotentReplay` is `true`
   * on that answer. Only a 202 is kept against a key, so after a refusal the
   * same key may be sent again.
   *
   * **A refused retry does not prove that nothing rang.** The API checks the
   * subscriber (404), your scope (403) and that the phone can be called (422
   * `Not Callable`) BEFORE it looks at the key, so a retry after the phone
   * went offline gets that 422 even when the first request placed the call. The **502** below says by itself that nothing
   * was dialled.
   *
   * A subscriber outside your customers' domains answers **404**, not 403.
   * A `device` that is not this subscriber's own is a **422** pointing at
   * `/data/attributes/device` — including one that belongs to a subscriber
   * with the same extension on another domain — and nothing is dialled. A phone system
   * that refuses or cannot be reached answers **502**, with its own status
   * in `errors[0].meta.vendor_status`.
   *
   * Needs `pbx-calls:write`.
   */
  async call(subscriberId: string, options: PlaceCallOptions, requestOptions?: RequestOptions): Promise<PbxCall> {
    const id = idParam(subscriberId, "a pbx subscriber id is required");

    // `autoAnswer` IS ALWAYS SENT, and the other two only when named.
    //
    // The spec requires `destination` alone and gives `autoAnswer` a
    // `default: false`, which openapi-typescript renders as a NON-optional
    // member — a property with a default always has a value once the server
    // has read the document. Spelling our own `false` is therefore the one
    // reading that needs no local alias widening the generated type, and it
    // says the same thing to the server as leaving it out.
    const attributes: CallRequest["data"]["attributes"] = {
      destination: options.destination,
      autoAnswer: options.autoAnswer ?? false,
    };
    if (options.callerId !== undefined) {
      attributes.callerId = options.callerId;
    }
    if (options.device !== undefined) {
      attributes.device = options.device;
    }

    const document: CallRequest = { data: { type: "calls", attributes } };

    const response = await sendThrough(this.client, new Request(`${this.client.baseUrl}/v1/pbx/subscribers/${encodeURIComponent(id)}/calls`, {
        method: "POST",
        // THE KEY IS MADE HERE, ONCE PER `call()`, before the request exists.
        // So the one request this client repeats by itself — the 401 retry in
        // client.ts, which resends a clone of this request — carries the same
        // key, and the API reads it as a retry of this call rather than a
        // second call. A key made per attempt would be the double dial the
        // key exists to prevent.
        headers: new Headers({
          Accept: JSONAPI_MEDIA_TYPE,
          "Content-Type": JSONAPI_MEDIA_TYPE,
          "Idempotency-Key": options.idempotencyKey ?? globalThis.crypto.randomUUID(),
        }),
        body: JSON.stringify(document),
      }), requestOptions ?? {}, false);

    // `Idempotent-Replay: true` is the ONLY thing that tells a replay from a
    // fresh accept — the body is the first call's 202 either way.
    return pbxCallFromResource(dataObject(await response.json()), {
      idempotentReplay: response.headers.get("Idempotent-Replay") === "true",
    });
  }

  /**
   * Set or replace the app page of one subscriber. It outranks the
   * customer's page for this subscriber, which is how you show a page to one
   * user first. The same page goes to the iOS app, the Android app and the
   * web phone.
   *
   * The apps load `url` as you set it and add nothing about the user, so your
   * page signs its users in itself. Never put a secret in `url`: anyone can
   * read it. appPages.ts says more.
   *
   * Resent on a transient failure, the 502 that says the phone system failed
   * part way included: a set the phone system already holds changes nothing.
   * A `ConflictError` titled `Change in progress` is not resent, and
   * `isRetryable()` is `false` for it (it has no `code`; match its title):
   * send it again yourself in a moment. A refused member is an `UnprocessableEntityError`
   * whose `source.pointer` names it. A subscriber outside your customers'
   * domains answers **404**.
   *
   * Answers the `AppPage` as written: an echo of the set, not a read.
   * `complete` is always `true` there, and `effective` is the page you sent.
   * A page your provider set for many customers (`source` `default`)
   * outranks it, and only `getAppPage()` shows that. To see the change
   * applied, read the page a few seconds later and compare `page` with what
   * you sent.
   *
   * Needs `pbx-app-pages:write`, on a credential for your whole account.
   */
  async setAppPage(
    subscriberId: string,
    options: SetAppPageOptions,
    requestOptions?: RequestOptions,
  ): Promise<AppPage> {
    const { data } = await transportOf(this.client)["/v1/pbx/subscribers/{subscriber}/app-page"].POST({
      // Resendable: the API says a repeated set changes nothing.
      ...callOptions(this.client, requestOptions, true),
      // FLAT JSON: a JSON:API document (a top-level `data`) is a 422 here.
      headers: { "Content-Type": JSON_MEDIA_TYPE },
      params: {
        path: { subscriber: idParam(subscriberId, "a pbx subscriber id is required") },
      },
      body: appPageBody(options),
    });

    return appPageFromResource(dataObject(data));
  }

  /**
   * Read the app page of one subscriber. `page` is its own page, or `null`
   * when it has none; `effective` is what its apps show, and `source` says
   * where that comes from: `subscriber`, `customer` or `default`.
   *
   * Needs `pbx-app-pages:read`.
   */
  async getAppPage(subscriberId: string, requestOptions?: RequestOptions): Promise<AppPage> {
    const { data } = await transportOf(this.client)["/v1/pbx/subscribers/{subscriber}/app-page"].GET({
      ...callOptions(this.client, requestOptions),
      params: {
        path: { subscriber: idParam(subscriberId, "a pbx subscriber id is required") },
      },
    });

    return appPageFromResource(dataObject(data));
  }

  /**
   * Remove the app page of one subscriber. The subscriber then gets the
   * customer's page. 204 also when there was no page.
   *
   * Needs `pbx-app-pages:write`.
   */
  async clearAppPage(subscriberId: string, requestOptions?: RequestOptions): Promise<void> {
    await transportOf(this.client)["/v1/pbx/subscribers/{subscriber}/app-page"].DELETE({
      ...callOptions(this.client, requestOptions),
      params: {
        path: { subscriber: idParam(subscriberId, "a pbx subscriber id is required") },
      },
    });
  }
}

/** The `client.pbx.devices` namespace. */
export class PbxDevices {
  constructor(private readonly client: Ringivo) {}

  /**
   * One page of registrations, by address of record.
   *
   * A row is here because something sent a SIP REGISTER, so this is what is
   * reachable right now rather than what hardware was bought. `registered:
   * false` is the half that has expired — a phone that was unplugged.
   *
   * Needs `pbx-users:read`, the same scope as the subscribers themselves.
   */
  list(options: ListPbxDevicesOptions = {}, requestOptions?: RequestOptions): PagePromise<PbxDevice> {
    return paginate(
      async (after) => {
        const { data } = await transportOf(this.client)["/v1/pbx/devices"].GET({
          params: {
            query: {
              "page[after]": after,
              "page[before]": options.before,
              "page[size]": options.pageSize,
              sort: options.sort,
              "filter[customer]": options.customer,
              "filter[subscriber]": options.subscriber,
              "filter[registered]": options.registered,
            },
          },
          ...callOptions(this.client, requestOptions),
        });

        return pbxDevicePageFromDocument(isRecord(data) ? data : {});
      },
      { after: options.after, backward: options.before !== undefined },
    );
  }

  /**
   * Read one registration.
   *
   * A registration outside your customers' domains answers **404**, not 403.
   * So does one that has since disappeared, which is what a registration
   * does when nothing renews it.
   *
   * Needs `pbx-users:read`.
   */
  async get(pbxDeviceId: string, requestOptions?: RequestOptions): Promise<PbxDevice> {
    const { data } = await transportOf(this.client)["/v1/pbx/devices/{device}"].GET({
      ...callOptions(this.client, requestOptions),
      params: { path: { device: idParam(pbxDeviceId, "a pbx device id is required") } },
    });

    return pbxDeviceFromResource(dataObject(data));
  }
}

/** What `pbx.voicemails.list()` accepts. */
export interface ListVoicemailsOptions {
  /**
   * Only these states: one word (`"new"`), a comma list (`"new,saved"`) or an
   * array of words. The words are `new`, `saved` and `deleted`. A word outside
   * them is refused with a 400 that names the accepted words. Left off, or an
   * empty array, is all three.
   */
  state?: string | readonly string[];
}

/** What the calls that name one voicemail take last: every `RequestOptions` member, and `pbxHost`. */
export interface VoicemailRequestOptions extends RequestOptions {
  /**
   * The phone system server to ask first. When you act on a voicemail webhook,
   * send back the `pbxHost` of its `data`, as it is: that server has the
   * change first.
   *
   * **You never need it.** Left off, `null` (nothing is sent) or empty, the API
   * asks the customer's primary server. It chooses which server is asked
   * first, and never what the answer is. A host name that is no server now is
   * ignored, so an old webhook never makes a request fail.
   *
   * A value that is not one host name is refused with a 400: letters, digits,
   * `.` and `-`, at most 253 characters.
   *
   * `undefined` is in the type by name, because a webhook body can lack the
   * member: `{ pbxHost: event.data.pbxHost }` also compiles in a project with
   * `exactOptionalPropertyTypes`.
   */
  pbxHost?: string | null | undefined;
}

/**
 * The `client.pbx.voicemails` namespace: one subscriber's mailbox.
 *
 * A voicemail lives under its subscriber, so every call names the subscriber
 * first: `list(subscriberId)`, `get(subscriberId, key)`. The subscriber's id
 * is from `client.pbx.subscribers`.
 *
 * **We keep no copy.** Every read asks the phone system, so a list is what
 * the mailbox holds now. When the phone system does not answer, the API
 * answers **503** with `code === "voicemail_source_unavailable"` and a
 * `Retry-After`. These are reads, so the client sends them again by itself
 * (ADR-0001: 2 more times, waiting a `Retry-After` of 60 s or less); the last
 * refusal is thrown as an `InternalServerError` with `retryAfter`.
 *
 * Needs `pbx-voicemails:read` to read, and `pbx-voicemails:write` (which
 * includes the read) for `save()` and `delete()`. A credential for one customer
 * can hold either. The download itself needs no scope: the link is the
 * authorization.
 */
export class PbxVoicemails {
  constructor(private readonly client: Ringivo) {}

  /**
   * The voicemails in one subscriber's mailbox, newest first.
   *
   * **NOT PAGED**: the API reads a mailbox whole, up to 200 messages in each
   * state, and `VoicemailList.truncated` is `true` when a state held more.
   * The items carry no audio link; read one with `get()` for it. An empty
   * `data` array is a normal answer.
   *
   * A subscriber that is not yours answers **404** `not_found`, the same as
   * one that does not exist.
   *
   * Needs `pbx-voicemails:read`.
   */
  async list(
    subscriberId: string,
    options: ListVoicemailsOptions = {},
    requestOptions?: RequestOptions,
  ): Promise<VoicemailList> {
    const { data } = await transportOf(this.client)["/v1/pbx/subscribers/{subscriber}/voicemails"].GET({
      ...callOptions(this.client, requestOptions),
      params: {
        path: { subscriber: idParam(subscriberId, "a pbx subscriber id is required") },
        query: { "filter[state]": joinedList(options.state) },
      },
    });

    return voicemailListFromDocument(isRecord(data) ? data : {});
  }

  /**
   * Read one voicemail, with its audio link. The words are not on it: when
   * `transcriptStatus` is `available`, read them with `transcript()`.
   *
   * `key` is the `key` of a `list()` item: the file name without `.wav`. The
   * answer carries `contentUrl` (a new five-minute link on every read;
   * `download()` follows it). Every read writes an audit entry that names
   * your credential.
   *
   * **A 404 says which nothing**: `code === "voicemail_not_found"` when the
   * mailbox holds no voicemail with that key now (a deleted one stays one or
   * two nights), `not_found` when no subscriber of yours has that id.
   *
   * After a voicemail webhook, pass the `pbxHost` of its `data` as
   * `{ pbxHost }`: the server that has the change first is asked first.
   *
   * Needs `pbx-voicemails:read`.
   */
  async get(subscriberId: string, key: string, requestOptions?: VoicemailRequestOptions): Promise<Voicemail> {
    const { data } = await transportOf(this.client)["/v1/pbx/subscribers/{subscriber}/voicemails/{key}"].GET({
      ...callOptions(this.client, requestOptions),
      params: { path: voicemailPath(subscriberId, key), query: pbxHostQuery(requestOptions) },
    });

    return voicemailFromResource(dataObject(data));
  }

  /**
   * Read our transcript of one voicemail, as plain text.
   *
   * `text` is the words of the message, with no speaker labels, and an empty
   * string when nobody spoke. It is never the phone system's own transcript.
   * A read that returns words writes an audit entry that names your
   * credential.
   *
   * **There is one only when `transcriptStatus` is `available`.** For a
   * message we did not transcribe (`none`) the API answers 404 with
   * `code === "voicemail_transcript_not_found"`. A new message can be
   * transcribed about a minute after it was left; the
   * `pbx.voicemail_transcript.created` webhook says when. A 404
   * `voicemail_not_found` means the mailbox holds no voicemail with that key
   * now (the transcript goes with the message), `not_found` that no
   * subscriber of yours has that id, or that the transcript cannot be read
   * now (ask again later).
   *
   * Needs `pbx-voicemails:read`.
   */
  async transcript(
    subscriberId: string,
    key: string,
    requestOptions?: VoicemailRequestOptions,
  ): Promise<VoicemailTranscript> {
    const { data } = await transportOf(this.client)["/v1/pbx/subscribers/{subscriber}/voicemails/{key}/transcript"].GET({
      ...callOptions(this.client, requestOptions),
      params: { path: voicemailPath(subscriberId, key), query: pbxHostQuery(requestOptions) },
    });

    return voicemailTranscriptFromResource(dataObject(data));
  }

  /**
   * Save one voicemail, or restore a deleted one.
   *
   * Moves the message to the saved folder, as the phone's own save does: a
   * `new` message becomes `saved`, and a `deleted` one (in the trash) is
   * restored and becomes `saved`. No body is sent.
   *
   * **The answer is what the mailbox shows after the change.** The API moves
   * the message, reads the mailbox again, and answers the voicemail in the
   * shape of a `list()` item: `contentUrl` is null (read it with `get()` for
   * a link). **Safe to send again**: a message that is
   * already saved answers at once and changes nothing, so this POST is resent
   * like a read (ADR-0001 decision 1) after no answer, a 429 or a 5xx — among
   * them the 503 `voicemail_source_unavailable` the API answers when the
   * mailbox still shows the message where it was.
   *
   * A 404 says which nothing: `code === "voicemail_not_found"` when the
   * mailbox holds no voicemail with that key now (a message the phone system
   * already removed from the trash cannot be restored), `not_found` when no
   * subscriber of yours has that id.
   *
   * `list()` always reads the customer's primary server, so for a moment after
   * a save or a delete with `pbxHost`, it can still show the message where it
   * was.
   *
   * Needs `pbx-voicemails:write`.
   */
  async save(subscriberId: string, key: string, requestOptions?: VoicemailRequestOptions): Promise<Voicemail> {
    const { data } = await transportOf(this.client)["/v1/pbx/subscribers/{subscriber}/voicemails/{key}/save"].POST({
      // Resendable: the API says a repeated save changes nothing.
      ...callOptions(this.client, requestOptions, true),
      params: { path: voicemailPath(subscriberId, key), query: pbxHostQuery(requestOptions) },
    });

    return voicemailFromResource(dataObject(data));
  }

  /**
   * Delete one voicemail: move it to the trash.
   *
   * As the phone's own delete does: its `state` becomes `deleted`, and
   * `list(id, { state: "deleted" })` shows it. The phone system removes it one
   * or two nights later; until then, `save()` restores it. This never removes
   * a message at once.
   *
   * Resolves once the mailbox shows the message deleted (204). **Safe to send
   * again**: a message that is already deleted answers 204 at once. A DELETE
   * is resent by the client like a read, also after the 503
   * `voicemail_source_unavailable` the API answers when the mailbox still
   * shows the message where it was. A 404 `voicemail_not_found` means the
   * phone system already removed it from the trash.
   *
   * Needs `pbx-voicemails:write`.
   */
  async delete(subscriberId: string, key: string, requestOptions?: VoicemailRequestOptions): Promise<void> {
    await transportOf(this.client)["/v1/pbx/subscribers/{subscriber}/voicemails/{key}"].DELETE({
      ...callOptions(this.client, requestOptions),
      params: { path: voicemailPath(subscriberId, key), query: pbxHostQuery(requestOptions) },
    });
  }

  /**
   * One voicemail's audio, `audio/wav`: follows `voicemail.contentUrl` with NO
   * bearer token — the link is pre-signed — through the same path as
   * `faxes.media()`. The link is followed exactly as minted and works for five
   * minutes after the `get()` that made it.
   *
   * A changed or expired link is a 403 `PermissionDeniedError` (call `get()`
   * again for a fresh one); a message that left the mailbox after the read is
   * a 404; a 503 `voicemail_source_unavailable` is sent again, as any read.
   *
   * Needs nothing beyond the link: the scope was spent minting it.
   */
  async download(voicemail: Pick<Voicemail, "contentUrl">, requestOptions?: RequestOptions): Promise<Uint8Array> {
    const contentUrl: unknown = voicemail.contentUrl;
    if (typeof contentUrl !== "string" || contentUrl === "") {
      throw new Error(
        "this voicemail has no contentUrl, so there is nothing to download: a list() item carries " +
          "none. Read it with pbx.voicemails.get() for a fresh link.",
      );
    }
    return downloadUnauthenticated(this.client, contentUrl, requestOptions);
  }
}

/** The `client.pbx` namespace: the five collections and the two actions. */
export class Pbx {
  /** Your customers' call log. */
  readonly callRecords: CallRecords;

  /** Every subscriber on their phone systems, and click-to-dial. */
  readonly subscribers: PbxSubscribers;

  /** The SIP registrations their phones have made. */
  readonly devices: PbxDevices;

  /** One subscriber's mailbox: list, read, read the transcript, save, delete, and download the audio. */
  readonly voicemails: PbxVoicemails;

  /** Your customers' shared contacts: list, read, add, change and delete. */
  readonly contacts: PbxContacts;

  constructor(client: Ringivo) {
    this.callRecords = new CallRecords(client);
    this.subscribers = new PbxSubscribers(client);
    this.devices = new PbxDevices(client);
    this.voicemails = new PbxVoicemails(client);
    this.contacts = new PbxContacts(client);
  }
}

/**
 * One path segment, refused when it is empty.
 *
 * `openapi-fetch` runs `encodeURIComponent` over every path parameter, so `/`
 * is already `%2F` by the time a typed URL is built — and `call()`, which
 * builds its own URL, runs it itself for the same reason. An unescaped
 * `../call-records/secret` normalises ON THE WIRE to a different endpoint,
 * read with this client's token.
 *
 * What this adds is the REFUSAL. An empty id would collapse
 * `/v1/pbx/subscribers/{subscriber}` into `/v1/pbx/subscribers` — the
 * COLLECTION, which answers 200 with a page a caller would read as the one
 * row they asked for. On `call()` it would collapse
 * `/v1/pbx/subscribers//calls` instead, which is a request nobody meant to
 * send.
 */
function idParam(value: string, refusal: string): string {
  return pathSegment(value, refusal);
}

/**
 * A list-valued query member as the one comma-joined string the API reads,
 * or left off. A `string` passes through as it is, so `"user"` and
 * `"call_queue,auto_attendant"` both work; an empty array is "no opinion", the
 * member left off rather than sent empty (an empty word would be a 400).
 */
function joinedList(value: string | readonly string[] | undefined): string | undefined {
  if (value === undefined || typeof value === "string") {
    return value === "" ? undefined : value;
  }
  return value.length > 0 ? value.join(",") : undefined;
}

function dataObject(payload: unknown): RawJson {
  if (!isRecord(payload)) {
    return {};
  }
  const data = payload.data;
  return isRecord(data) ? data : {};
}
