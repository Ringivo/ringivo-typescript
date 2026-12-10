/**
 * Verified caller IDs: a number a customer does not hold here, proved by a
 * code sent to it, so the customer's phone system and SIP trunks may show it
 * as the caller on outbound calls.
 *
 *     const id = await client.verifiedCallerIds.create({
 *       customer: customer.id,
 *       e164: "+15105550119",
 *       rightToUseConfirmed: true,
 *     });
 *     await client.verifiedCallerIds.sendCode(id.id, { codeMethod: "call" });
 *     // the person at the number hears the 6-digit code
 *     const verified = await client.verifiedCallerIds.verify(id.id, { code: "407193" });
 *
 * -- THREE STEPS: ADD, SEND A CODE, ENTER IT -------------------------------
 * `create()` adds the number `unverified` and sends nothing. `sendCode()`
 * sends a 6-digit code by an automated call (`call`) or a text (`text`).
 * `verify()` takes the code; a correct one makes the number `verified`,
 * which has no expiry. A wrong code is an `UnprocessableEntityError` with
 * `code` `verification_code_wrong`, and its `errors[0].meta.attemptsLeft`
 * says how many tries are left; no open code is a `ConflictError`
 * `verification_code_closed`: send a new code.
 *
 * -- WHAT IS RESENT --------------------------------------------------------
 * `create()` is sent once: the API takes no `Idempotency-Key` on it, and a
 * second create answers a `ConflictError` `caller_id_exists` whose
 * `errors[0].meta.verifiedCallerId` is the id of the first.
 *
 * `sendCode()` costs money, so the API REQUIRES an `Idempotency-Key`. This
 * client makes one per call when you pass none, and sends the same key on
 * every retry, so a resend after no answer, a 429 or a 502 sends no second
 * code. Pass your own `idempotencyKey` to retry a call whose answer you
 * never saw. `VerifiedCallerId.idempotentReplay` is `true` on a replay.
 *
 * `verify()` takes no key and is resent on a transient failure: the API asks
 * for the same request again after a 502 (no try was used) and after a 503
 * (the number IS verified; a repeat asks the phone system again), and a
 * repeat on a `verified` caller ID answers 200 again. A resend after no
 * answer can use a second try of a code that was wrong.
 *
 * `update()`, `delete()` and the reads are resent like every PATCH, DELETE
 * and GET. A `delete()` answered 500 removed the caller ID, and its resend
 * answers 404: read a `NotFoundError` after a resend as "already removed".
 *
 * Needs `caller-ids:read` to read and `caller-ids:write` to change. Every
 * path answers 404 when verified caller IDs are not turned on for your
 * account.
 */
import type { components, paths } from "./_generated/schema.js";
import { JSONAPI_MEDIA_TYPE, JSON_MEDIA_TYPE, type RequestOptions, type Ringivo, callOptions, transportOf } from "./client.js";
import {
  type CallerIdSubscriber,
  type RawJson,
  type VerifiedCallerId,
  callerIdSubscriberPageFromDocument,
  isRecord,
  verifiedCallerIdFromResource,
  verifiedCallerIdPageFromDocument,
} from "./models.js";
import { type PagePromise, paginate } from "./pagination.js";
import { pathSegment } from "./pathSegment.js";

type ListQuery = NonNullable<paths["/v1/verified-caller-ids"]["get"]["parameters"]["query"]>;
type CreateRequest = components["schemas"]["VerifiedCallerIdCreateRequest"];
type UpdateRequest = components["schemas"]["VerifiedCallerIdUpdateRequest"];
type SendCodeRequest = components["schemas"]["SendCodeRequest"];

/** What `verifiedCallerIds.list()` accepts. */
export interface ListVerifiedCallerIdsOptions {
  /** Only this customer's caller IDs. */
  customer?: string;
  /** The caller IDs for this number, in E.164 with its `+`. */
  e164?: string;
  /** `unverified` or `verified`. */
  state?: "unverified" | "verified";
  /** `createdAt` or `id`, with a leading `-` to reverse. Newest first by default. */
  sort?: string;
  /** Start after this cursor: a page's `nextCursor`. Cannot be combined with `before`. */
  after?: string;
  /** Read the rows that arrived since a cursor you hold. One page; cannot be combined with `after`. */
  before?: string;
  /** Rows per page. The default is 25 and the ceiling is 100. */
  pageSize?: number;
}

/** What `verifiedCallerIds.create()` accepts. */
export interface CreateVerifiedCallerIdOptions {
  /** The customer that will show the number. */
  customer: string;
  /**
   * A North American number: `+1` and 10 digits. A common written form
   * (`(510) 555-0119`) is accepted and stored as E.164.
   */
  e164: string;
  /** Your own name for the number, up to 80 characters. */
  label?: string | null;
  /**
   * Must be `true`: you confirm the customer has the right to use the number
   * as its caller ID. The API keeps who sent it and when.
   */
  rightToUseConfirmed: true;
}

/** What `verifiedCallerIds.update()` accepts: only the label can change. */
export interface UpdateVerifiedCallerIdOptions {
  /** The new label, or `null` to remove it. */
  label: string | null;
}

/** What `verifiedCallerIds.subscribers()` accepts. */
export interface ListCallerIdSubscribersOptions {
  after?: string;
  before?: string;
  pageSize?: number;
}

/** What `verifiedCallerIds.sendCode()` accepts. */
export interface SendVerificationCodeOptions {
  /**
   * `call`: an automated call says the code (a landline, a mobile, or a
   * number behind a menu). `text`: a text message, for a number that can get
   * one. You may change the method each time.
   */
  codeMethod: "call" | "text";
  /**
   * For `call` only: keys to press after the call is answered, for a number
   * a menu answers. Digits, `A` to `D`, `*` and `#` are pressed; `w` waits
   * half a second and `W` one second (`ww2`). At most 20 characters.
   */
  extension?: string | null;
  /**
   * Your key for this request, sent as the `Idempotency-Key` header: 1 to
   * 255 printable ASCII characters. **A fresh UUID is made when you pass
   * none.** Pass your own, and reuse it, to retry a request whose answer you
   * never saw: the API answers the first request again and sends no second
   * code. The same key with another body is a 422 `idempotency_key_reused`.
   */
  idempotencyKey?: string;
}

/** What `verifiedCallerIds.verify()` accepts. */
export interface VerifyCallerIdOptions {
  /** The 6-digit code the call or the text gave, as a string so a leading zero is kept. */
  code: string;
}

/** The `client.verifiedCallerIds` namespace. */
export class VerifiedCallerIds {
  constructor(private readonly client: Ringivo) {}

  /**
   * One page of caller IDs, newest first. A credential issued for one
   * customer lists that customer's only.
   *
   * Needs `caller-ids:read`.
   */
  list(options: ListVerifiedCallerIdsOptions = {}, requestOptions?: RequestOptions): PagePromise<VerifiedCallerId> {
    return paginate(
      async (after) => {
        const query: ListQuery = {
          "page[after]": after,
          "page[before]": options.before,
          "page[size]": options.pageSize,
          sort: options.sort,
          "filter[customer]": options.customer,
          "filter[e164]": options.e164,
          "filter[state]": options.state,
        };
        const { data } = await transportOf(this.client)["/v1/verified-caller-ids"].GET({
          ...callOptions(this.client, requestOptions),
          params: { query },
        });
        return verifiedCallerIdPageFromDocument(isRecord(data) ? data : {});
      },
      { after: options.after, backward: options.before !== undefined },
    );
  }

  /**
   * Read one caller ID, to see its `state`. One of another customer or
   * account answers 404.
   *
   * Needs `caller-ids:read`.
   */
  async get(verifiedCallerId: string, requestOptions?: RequestOptions): Promise<VerifiedCallerId> {
    const { data } = await transportOf(this.client)["/v1/verified-caller-ids/{verifiedCallerId}"].GET({
      ...callOptions(this.client, requestOptions),
      params: { path: { verifiedCallerId: callerId(verifiedCallerId) } },
    });
    return verifiedCallerIdFromResource(dataObject(data));
  }

  /**
   * Add a number for one customer (step 1). It answers `unverified`, and
   * nothing is sent to the number: send a code with `sendCode()`.
   *
   * Refused with an `UnprocessableEntityError`: a number that is not `+1`
   * and 10 digits or is a `+1 900` number (`validation_failed`), one of this
   * customer's own numbers (`number_already_yours`), a number held for
   * another account (`number_not_available`), and a customer at its limit of
   * caller IDs (`caller_id_limit_reached`). The same number twice for one
   * customer is a `ConflictError` `caller_id_exists`, whose
   * `errors[0].meta.verifiedCallerId` is the first one's id. A customer that
   * is not yours answers 404. Sent once, never resent.
   *
   * Needs `caller-ids:write`.
   */
  async create(options: CreateVerifiedCallerIdOptions, requestOptions?: RequestOptions): Promise<VerifiedCallerId> {
    const body: CreateRequest = {
      data: {
        type: "verified-caller-ids",
        attributes: {
          e164: options.e164,
          rightToUseConfirmed: options.rightToUseConfirmed,
          ...(options.label !== undefined ? { label: options.label } : {}),
        },
        relationships: {
          customer: { data: { type: "customers", id: pathSegment(options.customer, "a customer id is required") } },
        },
      },
    };
    const { data } = await transportOf(this.client)["/v1/verified-caller-ids"].POST({
      ...callOptions(this.client, requestOptions),
      headers: { "Content-Type": JSONAPI_MEDIA_TYPE },
      body,
    });
    return verifiedCallerIdFromResource(dataObject(data));
  }

  /**
   * Change the label. Nothing else can change: to show another number, add
   * it as a new caller ID.
   *
   * Needs `caller-ids:write`.
   */
  async update(
    verifiedCallerId: string,
    options: UpdateVerifiedCallerIdOptions,
    requestOptions?: RequestOptions,
  ): Promise<VerifiedCallerId> {
    const id = callerId(verifiedCallerId);
    const body: UpdateRequest = { data: { type: "verified-caller-ids", id, attributes: { label: options.label } } };
    const { data } = await transportOf(this.client)["/v1/verified-caller-ids/{verifiedCallerId}"].PATCH({
      ...callOptions(this.client, requestOptions, true),
      headers: { "Content-Type": JSONAPI_MEDIA_TYPE },
      params: { path: { verifiedCallerId: id } },
      body,
    });
    return verifiedCallerIdFromResource(dataObject(data));
  }

  /**
   * Remove a caller ID. The customer's SIP trunks stop showing it in less
   * than 2 minutes, and it leaves the caller ID list of the phone system.
   *
   * A caller ID that phone-system users still show is not removed: a
   * `ConflictError` `caller_id_in_use`, whose `errors[0].meta.subscriberCount`
   * says how many. `subscribers()` lists them; change their caller ID in the
   * phone system first. A 500 means the caller ID WAS removed and the phone
   * system was not told (support repairs it); the client resends like any
   * DELETE, and the resend answers a `NotFoundError`.
   *
   * Needs `caller-ids:write`.
   */
  async delete(verifiedCallerId: string, requestOptions?: RequestOptions): Promise<void> {
    await transportOf(this.client)["/v1/verified-caller-ids/{verifiedCallerId}"].DELETE({
      ...callOptions(this.client, requestOptions),
      params: { path: { verifiedCallerId: callerId(verifiedCallerId) } },
    });
  }

  /**
   * The users of the customer's phone system that show this number,
   * extension first. An empty list means `delete()` can remove it. A 503
   * means the users could not be read, never an empty list.
   *
   * Needs `caller-ids:read`.
   */
  subscribers(
    verifiedCallerId: string,
    options: ListCallerIdSubscribersOptions = {},
    requestOptions?: RequestOptions,
  ): PagePromise<CallerIdSubscriber> {
    const id = callerId(verifiedCallerId);
    return paginate(
      async (after) => {
        const { data } = await transportOf(this.client)["/v1/verified-caller-ids/{verifiedCallerId}/subscribers"].GET({
          ...callOptions(this.client, requestOptions),
          params: {
            path: { verifiedCallerId: id },
            query: { "page[after]": after, "page[before]": options.before, "page[size]": options.pageSize },
          },
        });
        return callerIdSubscriberPageFromDocument(isRecord(data) ? data : {});
      },
      { after: options.after, backward: options.before !== undefined },
    );
  }

  /**
   * Send a 6-digit code to the number (step 2). Answers the caller ID, still
   * `unverified`, with `codeExpiresAt`; a code sent before stops.
   *
   * **An `Idempotency-Key` goes with every request** (yours, or a fresh
   * UUID), and the same one with every retry: no answer, a 429, a 502 (the
   * service that sends the code did not answer; send the same request again)
   * and the 409 `idempotency_key_in_use` are resent with it. A 429
   * (`rate_limited`; `errors[0].meta.limit` names the limit) whose
   * `Retry-After` is longer than 60 seconds is thrown at once with
   * `retryAfter`.
   *
   * Refused, and not resent: a `verified` caller ID (`ConflictError`
   * `caller_id_already_verified`), and a number the service cannot reach
   * this way (`UnprocessableEntityError` `code_not_deliverable`: use the
   * other `codeMethod`).
   *
   * Needs `caller-ids:write`.
   */
  async sendCode(
    verifiedCallerId: string,
    options: SendVerificationCodeOptions,
    requestOptions?: RequestOptions,
  ): Promise<VerifiedCallerId> {
    const body: SendCodeRequest = { codeMethod: options.codeMethod };
    if (options.extension !== undefined) {
      body.extension = options.extension;
    }
    const { data, response } = await transportOf(this.client)[
      "/v1/verified-caller-ids/{verifiedCallerId}/send-code"
    ].POST({
      ...callOptions(this.client, requestOptions),
      // FLAT JSON, not a JSON:API document.
      headers: { "Content-Type": JSON_MEDIA_TYPE },
      params: {
        path: { verifiedCallerId: callerId(verifiedCallerId) },
        // MADE HERE, ONCE PER CALL: every retry of this request sends the
        // same key, so the API reads it as a retry and sends no second code.
        header: { "Idempotency-Key": options.idempotencyKey ?? globalThis.crypto.randomUUID() },
      },
      body,
    });
    return verifiedCallerIdFromResource(dataObject(data), {
      idempotentReplay: response.headers.get("Idempotent-Replay") === "true",
    });
  }

  /**
   * Enter the code (step 3). A correct code answers the caller ID
   * `verified`, and the customer's SIP trunks can send it in less than 2
   * minutes. The phone system's caller ID list is a step that is not live
   * yet: until it is, `phoneSystemListState` stays `null`. When it is live,
   * the phone system adds the number to that list (`phoneSystemListState`).
   *
   * A wrong code is an `UnprocessableEntityError` `verification_code_wrong`
   * (`errors[0].meta.attemptsLeft`; after 5 the code is closed). No open
   * code is a `ConflictError` `verification_code_closed`: send a new code.
   * Resent on a 502 and a 503, as the API asks, and on no answer.
   *
   * Needs `caller-ids:write`.
   */
  async verify(
    verifiedCallerId: string,
    options: VerifyCallerIdOptions,
    requestOptions?: RequestOptions,
  ): Promise<VerifiedCallerId> {
    const { data } = await transportOf(this.client)["/v1/verified-caller-ids/{verifiedCallerId}/verify"].POST({
      // Resendable: the API asks for the same request again after a 502 or
      // a 503, and a repeat on a verified caller ID answers 200 again.
      ...callOptions(this.client, requestOptions, true),
      headers: { "Content-Type": JSON_MEDIA_TYPE },
      params: { path: { verifiedCallerId: callerId(verifiedCallerId) } },
      body: { code: options.code },
    });
    return verifiedCallerIdFromResource(dataObject(data));
  }
}

function callerId(value: string): string {
  return pathSegment(value, "a verified caller id is required");
}

function dataObject(payload: unknown): RawJson {
  if (!isRecord(payload)) {
    return {};
  }
  const data = payload.data;
  return isRecord(data) ? data : {};
}
