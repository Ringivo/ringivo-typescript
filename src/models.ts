/**
 * What this client hands back: frozen, camelCased, and ours.
 *
 * Nothing generated ever crosses the public boundary. The types under
 * `src/_generated` are regenerated wholesale from the spec, so a caller who
 * held one would be holding a type whose members, names and nullability can
 * change with a tool upgrade they never asked for. The interfaces here
 * change only when this package decides they do.
 *
 * They are FROZEN — `Object.freeze`, not only `readonly` — because a fax is
 * a record of something that already happened, and because `readonly` is
 * erased at compile time: it stops TypeScript, it does not stop JavaScript.
 * Assigning to one would look like it changed the fax and would change
 * nothing at all, so it throws in strict mode instead.
 *
 * Every model keeps the JSON object it was built from in `raw`. A member the
 * API adds after this release still reaches the caller through it, so a new
 * server field never has to wait for a new SDK.
 *
 * -- WHY `null` AND NOT `undefined` -----------------------------------------
 * A member the API did not carry reads `null`, never `undefined`. One
 * spelling for "absent" means `fax.completedAt === null` is the whole check;
 * two spellings mean every caller has to remember which one this SDK picked
 * for which field. `undefined` is kept for the other direction — an OPTION
 * the caller did not pass.
 */

import type { Page, PageParts } from "./pagination.js";

/** The JSON object a model was built from, exactly as it arrived. */
export type RawJson = Readonly<Record<string, unknown>>;

/**
 * One of a fax's documents, described but never reachable from here.
 *
 * No object key and no URL is published on a fax. The bytes are reached only
 * through `client.faxes.media()`, which mints a short-lived link and records
 * who asked.
 */
export interface FaxDocument {
  readonly kind: string | null;
  readonly ordinal: number | null;
  readonly contentType: string | null;
  readonly byteSize: number | null;
  readonly sha256: string | null;
  readonly pages: number | null;
  readonly raw: RawJson;
}

/**
 * One fax, inbound or outbound.
 *
 * `from` is spelled plainly: it is a reserved word in JavaScript but a legal
 * property name, so the trailing underscore the Python client carries is not
 * needed here. Every other name is the API's own attribute name.
 *
 * `faxes.get()`, `list()`, `send()` and `cancel()` all return a complete fax:
 * the last two ask for JSON:API and read the same `faxes` resource. Against an
 * older server that still answers the flat acknowledgement, `send()` and
 * `cancel()` fall back to it — the members it does not carry are `null`, and
 * `faxes.get()` is where the rest lives.
 */
export interface Fax {
  readonly id: string;
  readonly status: string | null;
  readonly direction: string | null;
  readonly from: string | null;
  readonly to: string | null;
  readonly failureCode: string | null;
  readonly pagesTotal: number | null;
  readonly pagesTransferred: number | null;
  readonly partial: boolean | null;
  readonly attemptCount: number | null;
  readonly resolution: string | null;
  readonly clientReference: string | null;
  readonly coverPage: RawJson | null;
  readonly read: boolean | null;
  readonly archived: boolean | null;
  readonly tags: RawJson | null;
  readonly documents: readonly FaxDocument[];
  readonly createdAt: Date | null;
  readonly completedAt: Date | null;
  /**
   * `true` when the server said this response replays an earlier send — the
   * only thing that tells the two apart, because the body is the same fax
   * either way. `null` on a fax that was read rather than sent.
   */
  readonly idempotentReplay: boolean | null;
  readonly raw: RawJson;
}

/**
 * One page of `faxes.list()`, newest first.
 *
 * `nextCursor` is the server's own cursor, lifted out of `meta.page` —
 * never one this client built. The cursor encodes the row AND the direction,
 * and its meaning belongs to the server; pass it straight back as `after`
 * to read the following page. It is `null` on the last page.
 */
export type FaxPage = Page<Fax>;

/**
 * A short-lived capability, plus the facts about what is behind it.
 *
 * Every call mints a fresh one and writes an audit entry naming who asked,
 * so do not cache it past `expiresAt` or pass it on: anyone holding this URL
 * reads that document with no further authorization.
 *
 * `id`, `kind` (`pdf`, `tiff` or `thumb`) and `contentType` come from the
 * `fax-documents` resource a JSON:API answer carries; they are `null` on the
 * older flat answer, which does not have them.
 */
export interface MediaLink {
  readonly id: string | null;
  readonly kind: string | null;
  readonly contentType: string | null;
  readonly url: string;
  readonly expiresAt: Date | null;
  readonly byteSize: number | null;
  readonly sha256: string | null;
  readonly raw: RawJson;
}

export function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function text(source: RawJson, key: string): string | null {
  const value = source[key];
  return typeof value === "string" ? value : null;
}

function integer(source: RawJson, key: string): number | null {
  const value = source[key];
  return typeof value === "number" && Number.isInteger(value) ? value : null;
}

function boolean(source: RawJson, key: string): boolean | null {
  const value = source[key];
  return typeof value === "boolean" ? value : null;
}

/**
 * A list of strings off one attribute, or null.
 *
 * Null for an ABSENT member and for an explicit `null`, like every other
 * reader here — the two are told apart in `raw`. A non-string item is dropped
 * rather than passed on: the list is handed to callers as `readonly string[]`,
 * and one stray number in it would be a value no caller's type admits.
 */
function textList(source: RawJson, key: string): readonly string[] | null {
  const value = source[key];
  if (!Array.isArray(value)) {
    return null;
  }
  return Object.freeze(value.filter((item): item is string => typeof item === "string"));
}

function nested(source: RawJson, key: string): RawJson | null {
  const value = source[key];
  return isRecord(value) ? value : null;
}

/**
 * The id inside a to-one relationship's linkage, or null.
 *
 * THE LINKAGE IS OPTIONAL IN THE DOCUMENT, so null here does not mean the
 * resource has no such relation. JSON:API lets a server answer a
 * relationship with `links` alone and no `data` member at all, and this
 * API's own schema marks the member optional. So null reads "the server did
 * not send the linkage on this response", never "there is no customer" —
 * and `raw` still carries whatever did arrive.
 */
function relationshipId(resource: RawJson, name: string): string | null {
  const relationships = nested(resource, "relationships");
  const relation = relationships ? nested(relationships, name) : null;
  const data = relation ? nested(relation, "data") : null;
  return data ? text(data, "id") : null;
}

/**
 * The ids inside a to-many relationship's linkage, or null.
 *
 * The same rule as `relationshipId` above, for the plural case: null reads
 * "the server did not send the linkage", never "there are none" — and an
 * EMPTY ARRAY is the answer that does mean none, so the two stay apart. A
 * member of the array with no `id` is dropped rather than passed on as an
 * empty string, because the list is handed to callers as `readonly string[]`.
 */
function relationshipIds(resource: RawJson, name: string): readonly string[] | null {
  const relationships = nested(resource, "relationships");
  const relation = relationships ? nested(relationships, name) : null;
  const data = relation ? relation.data : undefined;
  if (!Array.isArray(data)) {
    return null;
  }

  return Object.freeze(
    data
      .filter(isRecord)
      .map((identifier) => text(identifier, "id"))
      .filter((id): id is string => id !== null),
  );
}

/**
 * An ISO-8601 instant as the API writes it, or null.
 *
 * The API writes both `...T11:02:31.000000Z` and `...T11:02:31+00:00`, and
 * `new Date(string)` reads both. An unparseable value yields null instead of
 * an Invalid Date: a `Date` whose every method answers NaN is a value that
 * fails somewhere far from here, and the original string is still in `raw`.
 */
function instant(value: unknown): Date | null {
  if (typeof value !== "string" || value === "") {
    return null;
  }

  const parsed = new Date(value);
  return Number.isNaN(parsed.getTime()) ? null : parsed;
}

/** Build from a JSON:API resource object — `faxes.get()`/`list()`. */
export function faxFromResource(
  resource: RawJson,
  options: { idempotentReplay?: boolean } = {},
): Fax {
  const attributes = nested(resource, "attributes") ?? {};
  const documents = attributes.documents;

  return Object.freeze({
    id: text(resource, "id") ?? "",
    status: text(attributes, "status"),
    direction: text(attributes, "direction"),
    from: text(attributes, "from"),
    to: text(attributes, "to"),
    failureCode: text(attributes, "failureCode"),
    pagesTotal: integer(attributes, "pagesTotal"),
    pagesTransferred: integer(attributes, "pagesTransferred"),
    partial: boolean(attributes, "partial"),
    attemptCount: integer(attributes, "attemptCount"),
    resolution: text(attributes, "resolution"),
    clientReference: text(attributes, "clientReference"),
    coverPage: nested(attributes, "coverPage"),
    read: boolean(attributes, "read"),
    archived: boolean(attributes, "archived"),
    tags: nested(attributes, "tags"),
    documents: Object.freeze(
      (Array.isArray(documents) ? documents : []).filter(isRecord).map(faxDocumentFromJson),
    ),
    createdAt: instant(attributes.createdAt),
    completedAt: instant(attributes.completedAt),
    idempotentReplay: options.idempotentReplay ?? null,
    raw: resource,
  });
}

/**
 * Build from the flat `data` object an older server's `send` and `cancel`
 * answer — plain JSON, not a JSON:API resource, which is why this is a second
 * builder rather than a flag on the first one. The SDK falls back to it only
 * when the answer's `data` has no `attributes`. The members are camelCase
 * (`clientReference`, `createdAt`).
 */
export function faxFromAcknowledgement(
  payload: RawJson,
  options: { idempotentReplay?: boolean } = {},
): Fax {
  return Object.freeze({
    id: text(payload, "id") ?? "",
    status: text(payload, "status"),
    direction: text(payload, "direction"),
    from: text(payload, "from"),
    to: text(payload, "to"),
    failureCode: null,
    pagesTotal: null,
    pagesTransferred: null,
    partial: null,
    attemptCount: null,
    resolution: null,
    clientReference: text(payload, "clientReference"),
    coverPage: null,
    read: null,
    archived: null,
    tags: null,
    documents: Object.freeze([]),
    createdAt: instant(payload.createdAt),
    completedAt: null,
    idempotentReplay: options.idempotentReplay ?? null,
    raw: payload,
  });
}

export function faxDocumentFromJson(source: RawJson): FaxDocument {
  return Object.freeze({
    kind: text(source, "kind"),
    ordinal: integer(source, "ordinal"),
    contentType: text(source, "contentType"),
    byteSize: integer(source, "byteSize"),
    sha256: text(source, "sha256"),
    pages: integer(source, "pages"),
    raw: source,
  });
}

/**
 * Build from a media-link answer: the JSON:API `{"data": {"type":
 * "fax-documents", ...}}` document (`contentUrl` is the link), or the older
 * flat `{url, expiresAt, byteSize, sha256}` body.
 */
export function mediaLinkFromJson(payload: RawJson): MediaLink {
  const resource = nested(payload, "data");
  const attributes = resource === null ? null : nested(resource, "attributes");
  if (resource !== null && attributes !== null) {
    return Object.freeze({
      id: text(resource, "id"),
      kind: text(attributes, "kind"),
      contentType: text(attributes, "contentType"),
      url: text(attributes, "contentUrl") ?? "",
      expiresAt: instant(attributes["expiresAt"]),
      byteSize: integer(attributes, "byteSize"),
      sha256: text(attributes, "sha256"),
      raw: payload,
    });
  }
  return Object.freeze({
    id: null,
    kind: null,
    contentType: null,
    url: text(payload, "url") ?? "",
    expiresAt: instant(payload.expiresAt),
    byteSize: integer(payload, "byteSize"),
    sha256: text(payload, "sha256"),
    raw: payload,
  });
}

/**
 * One fax account: a customer's container for numbers, faxes and settings.
 *
 * `retentionDays` and `retentionPages` are the two prune rules, and **null
 * means the rule is OFF** — the pages are kept for ever, or without a count
 * limit. The API writes `null` for that, so null is the honest reading of
 * it; it is also what you get if a server stops sending the member at all,
 * and `raw` is where the two can be told apart.
 *
 * `customerId` is the customer this account belongs to, when the server
 * sends the relationship linkage. An account is never moved between
 * customers: every fax it holds carries the customer it was sent or
 * received for.
 */
export interface FaxAccount {
  readonly id: string;
  readonly name: string | null;
  readonly headerText: string | null;
  readonly defaultFromE164: string | null;
  readonly retentionDays: number | null;
  readonly retentionPages: number | null;
  readonly status: string | null;
  readonly customerId: string | null;
  readonly createdAt: Date | null;
  readonly updatedAt: Date | null;
  readonly raw: RawJson;
}

/**
 * One page of `faxAccounts.list()`, newest first.
 *
 * `nextCursor` is the server's own cursor, lifted out of `meta.page` —
 * never one this client built — and it is null on the last page. `nextUrl`
 * mirrors `links.next`, which is absent rather than null at the end.
 */
export type FaxAccountPage = Page<FaxAccount>;

/**
 * One number routed to a fax account.
 *
 * It is a `phone-numbers` resource — the routing API's own object, read
 * here through the account it points at. This model carries the members a
 * fax integration needs and leaves the rest in `raw`, which is where a
 * number's messaging and voice blocks stay.
 */
export interface FaxAccountNumber {
  readonly id: string;
  readonly e164: string | null;
  readonly status: string | null;
  readonly country: string | null;
  readonly activatedAt: Date | null;
  readonly createdAt: Date | null;
  readonly raw: RawJson;
}

/**
 * One grant: this person may read this fax account's faxes.
 *
 * A grant is a pair of foreign keys and a fact — it exists or it does not.
 * There is nothing on it to change, which is why the API publishes no
 * update route and this package no `update()`.
 *
 * It is NOT what lets somebody administer the account. Administering one is
 * permission-gated on the person's role; reading its CONTENT is gated on a
 * grant. So the two answer different questions, and a manager who can
 * rename an account may hold no grant on it at all.
 *
 * `userEmail` is the whole reason a grant list is worth reading: the
 * question is "who can see this?", and a page of ids answers nothing.
 *
 * `faxAccountId` and `userId` come from the relationship linkages, so both
 * read null when the server answered a relationship with `links` alone —
 * which is legal JSON:API and says nothing about the grant. `raw` still
 * carries whatever did arrive.
 */
export interface FaxAccountUser {
  readonly id: string;
  readonly userEmail: string | null;
  readonly faxAccountId: string | null;
  readonly userId: string | null;
  readonly createdAt: Date | null;
  readonly updatedAt: Date | null;
  readonly raw: RawJson;
}

/**
 * One page of `faxAccountUsers.list()`, newest first.
 *
 * The rows are called `grants` rather than `users`, because that is what
 * they are: `grants[0].userId` is the person and `grants[0].id` is the
 * grant, and naming the page after the person would make those two look
 * like the same id.
 *
 * `nextCursor` is the server's own cursor, lifted out of `meta.page` —
 * never one this client built — and it is null on the last page. `nextUrl`
 * mirrors `links.next`, which is absent rather than null at the end.
 */
export type FaxAccountUserPage = Page<FaxAccountUser>;

/** Build from a JSON:API resource object — every fax-account call. */
export function faxAccountFromResource(resource: RawJson): FaxAccount {
  const attributes = nested(resource, "attributes") ?? {};

  return Object.freeze({
    id: text(resource, "id") ?? "",
    name: text(attributes, "name"),
    headerText: text(attributes, "headerText"),
    defaultFromE164: text(attributes, "defaultFromE164"),
    retentionDays: integer(attributes, "retentionDays"),
    retentionPages: integer(attributes, "retentionPages"),
    status: text(attributes, "status"),
    customerId: relationshipId(resource, "customer"),
    createdAt: instant(attributes.createdAt),
    updatedAt: instant(attributes.updatedAt),
    raw: resource,
  });
}

/** Build from a `phone-numbers` resource object — `faxAccounts.numbers()`. */
export function faxAccountNumberFromResource(resource: RawJson): FaxAccountNumber {
  const attributes = nested(resource, "attributes") ?? {};

  return Object.freeze({
    id: text(resource, "id") ?? "",
    e164: text(attributes, "e164"),
    status: text(attributes, "status"),
    country: text(attributes, "country"),
    activatedAt: instant(attributes.activatedAt),
    createdAt: instant(attributes.createdAt),
    raw: resource,
  });
}

export function faxAccountPageFromDocument(document: RawJson): PageParts<FaxAccount> {
  const data = document.data;
  const accounts = (Array.isArray(data) ? data : []).filter(isRecord).map(faxAccountFromResource);

  return {
    data: accounts,
    nextUrl: nextLink(document),
    nextCursor: nextCursorOf(document),
    raw: document,
  };
}

/** The `phone-numbers` resources in one page of the numbers relationship. */
export function faxAccountNumbersFromDocument(document: RawJson): readonly FaxAccountNumber[] {
  const data = document.data;
  return (Array.isArray(data) ? data : []).filter(isRecord).map(faxAccountNumberFromResource);
}

/** Build from a JSON:API resource object — every fax-account-user call. */
export function faxAccountUserFromResource(resource: RawJson): FaxAccountUser {
  const attributes = nested(resource, "attributes") ?? {};

  return Object.freeze({
    id: text(resource, "id") ?? "",
    userEmail: text(attributes, "userEmail"),
    faxAccountId: relationshipId(resource, "faxAccount"),
    userId: relationshipId(resource, "user"),
    createdAt: instant(attributes.createdAt),
    updatedAt: instant(attributes.updatedAt),
    raw: resource,
  });
}

export function faxAccountUserPageFromDocument(document: RawJson): PageParts<FaxAccountUser> {
  const data = document.data;
  const grants = (Array.isArray(data) ? data : []).filter(isRecord).map(faxAccountUserFromResource);

  return {
    data: grants,
    nextUrl: nextLink(document),
    nextCursor: nextCursorOf(document),
    raw: document,
  };
}

/**
 * `meta.page.nextCursor` off any collection document.
 *
 * Exported for `faxAccounts.numbers()`, which walks the numbers collection
 * itself rather than handing back a page object — the cursor reader is the
 * same one every other page uses, and there is no second copy of it.
 */
export function nextCursorOfDocument(document: RawJson): string | null {
  return nextCursorOf(document);
}

export function faxPageFromDocument(document: RawJson): PageParts<Fax> {
  const data = document.data;
  const faxes = (Array.isArray(data) ? data : []).filter(isRecord).map((resource) => faxFromResource(resource));

  return {
    data: faxes,
    nextUrl: nextLink(document),
    nextCursor: nextCursorOf(document),
    raw: document,
  };
}

/**
 * One webhook endpoint: where we POST, what it hears about, and its switch.
 *
 * `secret` IS THE SIGNING SECRET, and it is non-null in exactly two places:
 * the `webhookEndpoints.create()` that registered the endpoint and the
 * `rotateSecret()` that minted a new one. Every other read is `null` —
 * the platform keeps no readable copy, so that null is an honest statement
 * and not a missing field. Store it when you first see it.
 *
 * `events` is the list the endpoint asked for, published back verbatim, and it
 * names at least one type: the platform requires a non-empty list on
 * registration and on every change. **`null` here is a response that carried
 * no list** — a sparse fieldset, say — rather than an endpoint that hears
 * about everything, which is what it used to mean.
 *
 * `secretPreviousExpiresAt` is the deadline of a rotation's 24-hour grace
 * window: until then the PREVIOUS secret still signs, and a delivery carries
 * two signatures. It is null outside a rotation.
 *
 * `scopeType` and `scopeId` say what the endpoint hears about and never
 * change: the delivery history is the record of what THAT scope was told.
 */
export interface WebhookEndpoint {
  readonly id: string;
  readonly scopeType: string | null;
  readonly scopeId: string | null;
  readonly url: string | null;
  readonly events: readonly string[] | null;
  readonly active: boolean | null;
  readonly secret: string | null;
  readonly secretPreviousExpiresAt: Date | null;
  readonly createdAt: Date | null;
  readonly updatedAt: Date | null;
  readonly raw: RawJson;
}

/**
 * One page of `webhookEndpoints.list()`, newest first.
 *
 * `nextCursor` is the server's own cursor, lifted out of `meta.page` — never
 * one this client built — and it is null on the last page. `nextUrl` mirrors
 * `links.next`, which is absent rather than null at the end.
 */
export type WebhookEndpointPage = Page<WebhookEndpoint>;

/**
 * One failed delivery attempt — evidence, not a history.
 *
 * A delivery that lands leaves no row at all, so every object here is
 * something still owed to you (`status: "pending"`, still on the retry
 * ladder) or something given up on (`status: "dead"`). There is no
 * `delivered`.
 *
 * There is deliberately no `deliveredAt` on this model. The API still
 * publishes the attribute so that a client generated against an older spec
 * goes on parsing, and it is ALWAYS null — nothing sets it any more. A member
 * that can only ever be null is a member a caller would read as a status and
 * be wrong about, so it stays in `raw` and out of here; `status` is the
 * status.
 *
 * `endpointId` comes from the `endpoint` relationship's linkage, and it is
 * null when the server answered that relationship with `links` alone — which
 * is legal and says nothing about the endpoint.
 *
 * `payloadSha256` is the digest of the exact bytes we signed; the body itself
 * is never published here. `statusCode` is what your server answered, null
 * when we never reached it, and `error` is why we could not.
 */
export interface WebhookDelivery {
  readonly id: string;
  readonly endpointId: string | null;
  readonly eventId: string | null;
  readonly eventType: string | null;
  readonly payloadSha256: string | null;
  readonly status: string | null;
  readonly attemptNo: number | null;
  readonly statusCode: number | null;
  readonly durationMs: number | null;
  readonly error: string | null;
  readonly nextAttemptAt: Date | null;
  readonly deadAt: Date | null;
  readonly createdAt: Date | null;
  readonly updatedAt: Date | null;
  readonly raw: RawJson;
}

/** One page of `webhookDeliveries.list()`, newest first. */
export type WebhookDeliveryPage = Page<WebhookDelivery>;

/** Build from a JSON:API resource object — every webhook-endpoint call. */
export function webhookEndpointFromResource(resource: RawJson): WebhookEndpoint {
  const attributes = nested(resource, "attributes") ?? {};

  return Object.freeze({
    id: text(resource, "id") ?? "",
    scopeType: text(attributes, "scopeType"),
    scopeId: text(attributes, "scopeId"),
    url: text(attributes, "url"),
    events: textList(attributes, "events"),
    active: boolean(attributes, "active"),
    secret: text(attributes, "secret"),
    secretPreviousExpiresAt: instant(attributes.secretPreviousExpiresAt),
    createdAt: instant(attributes.createdAt),
    updatedAt: instant(attributes.updatedAt),
    raw: resource,
  });
}

export function webhookEndpointPageFromDocument(document: RawJson): PageParts<WebhookEndpoint> {
  const data = document.data;
  const endpoints = (Array.isArray(data) ? data : [])
    .filter(isRecord)
    .map(webhookEndpointFromResource);

  return {
    data: endpoints,
    nextUrl: nextLink(document),
    nextCursor: nextCursorOf(document),
    raw: document,
  };
}

/** Build from a JSON:API resource object — every webhook-delivery call. */
export function webhookDeliveryFromResource(resource: RawJson): WebhookDelivery {
  const attributes = nested(resource, "attributes") ?? {};

  return Object.freeze({
    id: text(resource, "id") ?? "",
    endpointId: relationshipId(resource, "endpoint"),
    eventId: text(attributes, "eventId"),
    eventType: text(attributes, "eventType"),
    payloadSha256: text(attributes, "payloadSha256"),
    status: text(attributes, "status"),
    attemptNo: integer(attributes, "attemptNo"),
    statusCode: integer(attributes, "statusCode"),
    durationMs: integer(attributes, "durationMs"),
    error: text(attributes, "error"),
    nextAttemptAt: instant(attributes.nextAttemptAt),
    deadAt: instant(attributes.deadAt),
    createdAt: instant(attributes.createdAt),
    updatedAt: instant(attributes.updatedAt),
    raw: resource,
  });
}

export function webhookDeliveryPageFromDocument(document: RawJson): PageParts<WebhookDelivery> {
  const data = document.data;
  const deliveries = (Array.isArray(data) ? data : [])
    .filter(isRecord)
    .map(webhookDeliveryFromResource);

  return {
    data: deliveries,
    nextUrl: nextLink(document),
    nextCursor: nextCursorOf(document),
    raw: document,
  };
}

/**
 * The result of one test event — `webhookEndpoints.sendTest()` and every
 * `webhookTestDeliveries` call.
 *
 * `id` is also the `eventId` of the body sent to your endpoint, so a receiver
 * that logs `eventId` can find this result from its own log.
 *
 * `status` is `pending` until the one attempt is made — normally a few
 * seconds — then `delivered` (your server answered 2XX) or `failed` (any
 * other answer, or none). The API marks a test that has had no result for 2
 * minutes `failed`, with an `error` that says so. A 202 that is ALREADY
 * `failed` means the test could not be queued: send it again later. It is a
 * `string` rather than a union of the three, like `WebhookDelivery.status`,
 * so a value the API adds later arrives as itself.
 *
 * `statusCode`, `durationMs` and `responseBody` are what your server
 * answered, how long it took, and the first 1 KiB of the answer as text. All
 * three are null while pending, and `statusCode` stays null when we never
 * reached your server — `error` then says why (a TLS or connection error, a
 * timeout, an address we do not send to). A test that cannot reach your
 * server is a result here, not an error of the request that sent it.
 *
 * `endpointId` is the id of the endpoint the test was sent to, read from the
 * `endpoint` relationship's linkage. The API sends that linkage on every
 * answer about a test — the 202, `get()` and `list()` — so it is always
 * there; it reads null only for a body that does not carry it.
 */
export interface WebhookTestDelivery {
  readonly id: string;
  readonly endpointId: string | null;
  readonly eventType: string | null;
  readonly status: string | null;
  readonly statusCode: number | null;
  readonly durationMs: number | null;
  readonly responseBody: string | null;
  readonly error: string | null;
  readonly attemptedAt: Date | null;
  readonly createdAt: Date | null;
  readonly updatedAt: Date | null;
  readonly raw: RawJson;
}

/** One page of `webhookTestDeliveries.list()`, newest first. */
export type WebhookTestDeliveryPage = Page<WebhookTestDelivery>;

/** Build from a JSON:API resource object — every test-event call. */
export function webhookTestDeliveryFromResource(resource: RawJson): WebhookTestDelivery {
  const attributes = nested(resource, "attributes") ?? {};

  return Object.freeze({
    id: text(resource, "id") ?? "",
    endpointId: relationshipId(resource, "endpoint"),
    eventType: text(attributes, "eventType"),
    status: text(attributes, "status"),
    statusCode: integer(attributes, "statusCode"),
    durationMs: integer(attributes, "durationMs"),
    responseBody: text(attributes, "responseBody"),
    error: text(attributes, "error"),
    attemptedAt: instant(attributes.attemptedAt),
    createdAt: instant(attributes.createdAt),
    updatedAt: instant(attributes.updatedAt),
    raw: resource,
  });
}

export function webhookTestDeliveryPageFromDocument(document: RawJson): PageParts<WebhookTestDelivery> {
  const data = document.data;
  const deliveries = (Array.isArray(data) ? data : [])
    .filter(isRecord)
    .map(webhookTestDeliveryFromResource);

  return {
    data: deliveries,
    nextUrl: nextLink(document),
    nextCursor: nextCursorOf(document),
    raw: document,
  };
}

/**
 * One subscriber on a customer's phone system — a person or a machine.
 *
 * -- `kind` SAYS WHAT THIS ROW IS -------------------------------------------
 * A phone system holds people AND machines: auto attendants, call queues, AI
 * agents, the domain's settings template. `kind` is `user` for a person, and
 * otherwise one of `auto_attendant`, `call_queue`, `ai_agent`, `conference`,
 * `department`, `site`, `ring_group`, `trunk`, `time_of_day`, `domain` or
 * `system`. `system` is any machine the platform has no word for yet — an
 * unknown marker is never read as `user`. It is a `string`, WIDE ON PURPOSE
 * like `CallRecord.direction`: a word the API adds later arrives as itself.
 * Read a word you do not know as `system`.
 *
 * For a click-to-call picker, list with `{ kind: "user", hasDevices: true }`:
 * a subscriber with no device cannot place a call.
 *
 * -- WHY THE TIMESTAMPS HERE ARE STRINGS ------------------------------------
 * `createdAt` and `updatedAt` are `string`, not `Date`, and they are the only
 * two in this package that are. They come straight out of the phone system,
 * which has never published the format it writes them in, so the API serves
 * them UNPARSED and this client hands them on the same way. A mis-parse would
 * be silent — a date a year out reads exactly like a date that is right — and
 * a string a caller can see is better than a `Date` they cannot check. Parse
 * them yourself if you know your switch's format.
 *
 * `presence` is the phone system's own word, verbatim. There is deliberately
 * no derived `online` flag: the vocabulary is longer than two states, and
 * which of its words mean "available" is your decision rather than ours.
 *
 * `customerId` and `deviceIds` come from the relationship linkages, so both
 * read null when the server answered a relationship with `links` alone. An
 * EMPTY `deviceIds` array is different: it means this subscriber has no
 * registration at all.
 */
export interface PbxSubscriber {
  readonly id: string;
  /** The extension. */
  readonly user: string | null;
  readonly domain: string | null;
  readonly displayName: string | null;
  readonly firstName: string | null;
  readonly lastName: string | null;
  readonly email: string | null;
  /** The phone system's own permission tier for this person. */
  readonly scope: string | null;
  readonly group: string | null;
  readonly site: string | null;
  readonly presence: string | null;
  readonly callerIdNumber: string | null;
  readonly callerIdName: string | null;
  readonly timeZone: string | null;
  /** As the phone system stores it — TEXT, not RFC 3339. See above. */
  readonly createdAt: string | null;
  /** As the phone system stores it — TEXT, not RFC 3339. See above. */
  readonly updatedAt: string | null;
  /** What this subscriber is — `user` for a person. See above. */
  readonly kind: string | null;
  readonly customerId: string | null;
  readonly deviceIds: readonly string[] | null;
  readonly raw: RawJson;
}

/**
 * One page of `pbx.subscribers.list()`, by extension.
 *
 * `nextCursor` is the server's own cursor, lifted out of `meta.page` — never
 * one this client built — and it is null on the last page. `nextUrl` mirrors
 * `links.next`, which is absent rather than null at the end.
 */
export type PbxSubscriberPage = Page<PbxSubscriber>;

/**
 * One REGISTRATION, not one handset.
 *
 * The row exists because something sent a SIP REGISTER, and it disappears
 * when nothing does. So a phone that is unplugged leaves no device here, and
 * a phone that registered twice leaves two.
 *
 * `registered` is derived by the server — is `registrationExpiresAt` still in
 * the future? — which is why it is worth reading rather than recomputing:
 * the three timestamps on this model are the phone system's own TEXT and
 * carry no zone, exactly as on `PbxSubscriber`.
 *
 * `subscriberId` is the `pbx.subscribers` resource this registration belongs
 * to, off the `subscriber` relationship. `user` beside it is the extension.
 */
export interface PbxDevice {
  readonly id: string;
  /** The address of record that registered. */
  readonly aor: string | null;
  /** The subscriber's extension. */
  readonly user: string | null;
  readonly domain: string | null;
  readonly mode: string | null;
  /** What the phone said it is. */
  readonly userAgent: string | null;
  readonly contact: string | null;
  readonly transport: string | null;
  /** The address the registration arrived from. */
  readonly receivedFrom: string | null;
  /** As the phone system stores it — TEXT, not RFC 3339. */
  readonly registeredAt: string | null;
  /** As the phone system stores it — TEXT, not RFC 3339. */
  readonly registrationExpiresAt: string | null;
  /** Derived by the server: has the registration not expired? */
  readonly registered: boolean | null;
  readonly autoAnswer: boolean | null;
  /** As the phone system stores it — TEXT, not RFC 3339. */
  readonly createdAt: string | null;
  readonly customerId: string | null;
  readonly subscriberId: string | null;
  readonly raw: RawJson;
}

/** One page of `pbx.devices.list()`, by address of record. */
export type PbxDevicePage = Page<PbxDevice>;

/**
 * One person or company on a customer's shared contact list.
 *
 * A number is E.164 with its `+`. A contact that somebody typed into the phone
 * system by hand can hold text that is no phone number, and it arrives as it
 * is. `updatedAt` is when the contact was added or last changed; the phone
 * system keeps more than one copy, so two reads of one contact can differ by a
 * second.
 */
export interface PbxContact {
  /** Stable for the life of the contact. Treat it as opaque text. */
  readonly id: string;
  readonly firstName: string | null;
  readonly lastName: string | null;
  readonly email: string | null;
  readonly workNumber: string | null;
  readonly mobileNumber: string | null;
  readonly homeNumber: string | null;
  readonly faxNumber: string | null;
  readonly updatedAt: Date | null;
  readonly customerId: string | null;
  readonly raw: RawJson;
}

/** One page of `pbx.contacts.list()`, by last name. */
export type PbxContactPage = Page<PbxContact>;

/**
 * One call, as the phone system recorded it.
 *
 * **0.11.0 rebuilt this model to the API's one clean camelCase shape.**
 * `vendorType`, `fromUser`, `fromUri`, `toUser`, `toUri`, `dialed`, `byUser`,
 * `termUser`, `tag`, `duration` and `talkTime` are gone; reach for the
 * extended tier below for the raw values they carried.
 *
 * -- TWO TIERS ---------------------------------------------------------------
 * Everything from `direction` through `hidden` is the STANDARD set and is on
 * every response. `vendorId` onward through `rawRequestUser` is the EXTENDED
 * tier — the phone system's own raw values — and each is null unless you
 * named it in `fields` on `list()`. A sparse fieldset NARROWS rather than
 * adds, so naming one extended field without the standard ones you want
 * leaves the rest of this object null too.
 *
 * -- THE THREE INSTANTS ARE REAL DATES --------------------------------------
 * Unlike `PbxSubscriber` and `PbxDevice`, whose timestamps are the switch's
 * own text, `startedAt`, `answeredAt` and `releasedAt` are RFC 3339 in UTC:
 * the switch stores them as Unix epochs. `answeredAt` is null when nobody
 * answered.
 *
 * -- direction AND disposition ARE WIDE ON PURPOSE --------------------------
 * The switch records ONE integer carrying which way the call went and whether
 * anybody answered. `direction` is `inbound`, `outbound` or `internal` (a
 * call that stayed inside one domain); `disposition` is `answered` or
 * `missed`. An integer this API has no word for is served as its own digits
 * in `direction` rather than as null, so these are `string`: compare against
 * the words you know and treat anything else as unrecognised.
 *
 * -- A `*Number` FIELD IS E.164 OR NOTHING -----------------------------------
 * `fromNumber`, `toNumber` and `dialedNumber` carry `+14075550101` or null —
 * never an extension, a dial code or a star code. An extension is in
 * `fromExtension`, `routedByExtension` or `answeringExtension` instead.
 *
 * -- recordingStatus AND transcriptStatus SAY WHERE THE MEDIA STANDS -------
 * `recordingStatus` is `none`, `processing`, `available` or `failed`.
 * `available` means a recording is HELD — it is not itself the audio: fetch
 * the call's captures with `pbx.callRecords.recordings(record.id)`.
 * `processing` means the phone system captured audio and it has not reached
 * us yet (it lands about a minute after the call ends — ask again). `failed`
 * means it had not arrived 15 minutes after the call ended; it can still
 * become `available` later. `none` means nothing was recorded. When a call
 * was captured more than once, the most useful answer wins.
 *
 * `transcriptStatus` is `none`, `requested`, `processing`, `available` or
 * `failed`; read the transcript itself with
 * `pbx.callRecords.transcripts(record.id)`. It is null unless your
 * credential holds `pbx-transcripts:read`.
 *
 * Both are `string`, like `direction`: a value this release has no word for
 * still arrives as itself, so match on the values you know.
 *
 * `hasRecording` is DEPRECATED — read `recordingStatus`.
 *
 * `fromSubscriberId` and `toSubscriberId` are the `pbx.subscribers`
 * resources on the two legs, off the `fromSubscriber` and `toSubscriber`
 * relationships. Null when a leg has no subscriber — an outside caller — and
 * also null when the server answered the relationship with `links` alone.
 */
export interface CallRecord {
  readonly id: string;
  readonly direction: string | null;
  readonly disposition: string | null;
  readonly tenantId: string | null;
  readonly domain: string | null;
  readonly territory: string | null;
  readonly fromNumber: string | null;
  readonly fromExtension: string | null;
  readonly fromName: string | null;
  readonly toNumber: string | null;
  readonly dialedNumber: string | null;
  readonly routedByExtension: string | null;
  readonly answeringExtension: string | null;
  readonly startedAt: Date | null;
  /** Null when nobody answered. */
  readonly answeredAt: Date | null;
  readonly releasedAt: Date | null;
  /** Seconds, end to end. */
  readonly durationSeconds: number | null;
  /** Seconds anybody was actually talking. */
  readonly talkSeconds: number | null;
  readonly releaseCode: string | null;
  readonly releaseText: string | null;
  /**
   * The `key` of the voicemail this call left: pass it to
   * `pbx.voicemails.get(toSubscriberId, voicemailKey)`. Null unless the call
   * ended at the voicemail recorder of a mailbox in this record's domain.
   * It is a pointer, not a proof: a caller can hang up before the tone, and
   * then the read answers 404 `voicemail_not_found`.
   */
  readonly voicemailKey: string | null;
  /**
   * @deprecated Read `recordingStatus`. True exactly when `recordingStatus`
   * is `available`, so it cannot tell "on its way" from "never recorded" from
   * "lost". The API still serves it until a later, announced release.
   */
  readonly hasRecording: boolean | null;
  /** `none`, `processing`, `available` or `failed`. */
  readonly recordingStatus: string | null;
  /**
   * `none`, `requested`, `processing`, `available` or `failed`. Null unless
   * your credential holds `pbx-transcripts:read`.
   */
  readonly transcriptStatus: string | null;
  /** Does the phone system hide this record from its own call log? */
  readonly hidden: boolean | null;
  // -- EXTENDED: served only when named in `fields` on list() ---------------
  readonly vendorId: string | null;
  readonly origCallId: string | null;
  readonly termCallId: string | null;
  readonly byAction: string | null;
  readonly terminatedTo: string | null;
  readonly codec: string | null;
  readonly hostname: string | null;
  readonly rawFromUri: string | null;
  readonly rawFromUser: string | null;
  readonly rawToUser: string | null;
  readonly rawRequestUser: string | null;
  readonly customerId: string | null;
  readonly fromSubscriberId: string | null;
  readonly toSubscriberId: string | null;
  readonly raw: RawJson;
}

/** One page of `pbx.callRecords.list()`, newest first. */
export type CallRecordPage = Page<CallRecord>;

/**
 * One capture of a call, from `pbx.callRecords.recordings()`.
 *
 * **There is no page here, on purpose.** `recordings()` answers every
 * capture of ONE call — bounded by that call's own two legs, never a
 * growing table — so this package returns a plain `readonly Recording[]`
 * rather than a `...Page` with a cursor. The console's own schema calls
 * this out the same way: its collection document carries no `links` or
 * `meta.page` member to walk.
 *
 * `id` is derived from the phone system's own `(call id, capture id)`
 * pair, so it is stable across regions and a supersede reuses it rather
 * than minting a new one.
 *
 * `contentUrl` is a signed, time-limited link to the audio, freshly minted
 * on every call to `recordings()` — do not cache it past `expiresAt` or
 * hand it to anyone else; whoever holds the URL can fetch the audio with
 * no further authorization. `duration` is null when the phone system never
 * reported one for this capture, which is not the same as a missing
 * recording — `byteSize` still describes real bytes.
 *
 * `superseded` is false on a first capture and becomes true once a longer
 * capture of the same call replaced the audio behind this same `id` — the
 * id does not change, but `byteSize` and `sha256` do.
 */
export interface Recording {
  readonly id: string;
  readonly duration: number | null;
  readonly byteSize: number | null;
  readonly sha256: string | null;
  readonly superseded: boolean | null;
  readonly contentUrl: string | null;
  readonly expiresAt: Date | null;
  /**
   * The media type `contentUrl` serves: `audio/webm` (two-channel Opus — the
   * first channel is the call's first leg, the second the other party) for
   * new recordings, `audio/wav` for older ones. Pick a file extension from
   * this, never from a guess.
   */
  readonly contentType: string | null;
  /**
   * Always `available` here — an item of this list is a recording the API
   * holds. The same member, with the same vocabulary, as
   * `CallRecord.recordingStatus`.
   */
  readonly recordingStatus: string | null;
  /**
   * The ONE call record this capture belongs to — the leg the phone system
   * recorded. It need not be the record you read this list through. Null
   * when that record is in a domain your credential cannot read, or the
   * phone system has not written it yet.
   */
  readonly callRecordId: string | null;
  readonly raw: RawJson;
}

/**
 * The transcript of one capture of a call.
 *
 * `pbx.callRecords.transcripts()` answers one of these per RECORDING of the
 * call, not one per transcript that exists: a capture with no words still
 * appears, so a caller can tell "no transcript yet" from "no recording at
 * all". `pbx.callRecords.transcript()` answers one, with its `segments`, and
 * `pbx.callRecords.requestTranscript()` answers the one it asked for.
 *
 * `status` is the member to branch on. `ready` means the words are held and
 * every field is filled. `not_requested` means nobody has asked for this
 * capture's transcript — ask with `requestTranscript()`. `pending` means it was
 * asked for and is on its way. Every field but `id` and `status` is
 * null unless `status` is `ready`. A transcription that permanently gave up is
 * not a status on the list: `transcript()` answers it as a 404 `ApiError` with
 * `code === "transcript_failed"`.
 *
 * **No page here either**, for the same reason `Recording` has none: this
 * is the captures of one call, and the console's own transcript collection
 * document carries no `links` or `meta.page` to walk.
 *
 * `id` is the RECORDING's id, not a separate transcript id — a transcript
 * is keyed one-to-one by the capture it is of, so it is the same id
 * `recordings()` published for the same capture.
 *
 * There is no `provider` or `model`, and no `cccId`, `byteSize`, `sha256`,
 * `contentUrl` or `expiresAt`: 0.16.0 removed them, with the API and with the
 * transcript download. The words are served only as `segments`.
 *
 * `segments` is the turns of the conversation, and only `transcript()` serves
 * them: it is null on every other answer, which means "not served here",
 * while an empty array means nobody spoke.
 *
 * `channels` says who is on each channel of the recording, and only
 * `transcript()` serves it: it is null on the list and on the
 * `requestTranscript()` answer, which means "not served here", while an empty
 * array is a one-channel (mono) recording.
 */
export interface Transcript {
  readonly id: string;
  /** @deprecated Read `transcriptStatus`. */
  readonly status: string | null;
  readonly language: string | null;
  readonly duration: number | null;
  readonly segments: readonly TranscriptSegment[] | null;
  readonly channels: readonly TranscriptChannel[] | null;
  /**
   * The same vocabulary as `CallRecord.transcriptStatus`. `status` answers
   * "may I ask for it?" and this answers "where is it?", so they differ in
   * one case: after a request that ended without words, `status` is
   * `not_requested` (you may ask again) and `transcriptStatus` is `failed`.
   */
  readonly transcriptStatus: string | null;
  /**
   * The ONE call record the capture — and so this transcript — belongs to.
   * Same rule and same null as `Recording.callRecordId`.
   */
  readonly callRecordId: string | null;
  readonly raw: RawJson;
}

/**
 * Who is on one channel of a two-channel recording, from
 * `pbx.callRecords.transcript()`.
 *
 * `party` is the extension (`105`) or the phone number in E.164
 * (`+15125550100`). `role` says whether that person placed (`caller`) or
 * received (`callee`) the call; it is absent when the call record does not
 * say. **Which side is on which channel is NOT fixed** — read `role`, never
 * assume channel 0 is the caller.
 */
export interface TranscriptChannel {
  readonly channel: number | null;
  readonly party: string | null;
  readonly role?: "caller" | "callee";
  readonly raw: RawJson;
}

/**
 * One turn of a conversation, from `pbx.callRecords.transcript()`.
 *
 * `speaker` is a label, not an identity: `Speaker 1`, `Speaker 2`, and so on.
 * It is stable within one transcript and means nothing across two. `start`
 * and `end` are seconds from the start of the recording. `channel` is the
 * recording channel the turn was heard on (0 or 1; always 0 on a mono
 * recording) and matches a `TranscriptChannel.channel`.
 */
export interface TranscriptSegment {
  readonly speaker: string | null;
  readonly channel: number | null;
  readonly start: number | null;
  readonly end: number | null;
  readonly text: string | null;
  readonly raw: RawJson;
}

/**
 * One voicemail in one subscriber's mailbox, from `pbx.voicemails`.
 *
 * `list()` answers these without a link: `contentType` and `contentUrl` are
 * null there, which means "not served here". `get()` serves both.
 *
 * `key` is the voicemail's file name without `.wav` (`vm-<call id>`), and it
 * is what `get(subscriberId, key)` takes. It does not change when the message
 * is saved or deleted. A copy that a forward put in a second mailbox has the
 * same `key` there, so a voicemail is named by the subscriber AND the key,
 * never by the key alone. `id` is `<subscriber id>:<key>`: treat it as
 * opaque. `subscriberId` is the mailbox's subscriber, read off the resource's
 * relationship.
 *
 * `contentUrl` is a signed link to the audio, on your own API host, for five
 * minutes. `pbx.voicemails.download()` follows it with no `Authorization`
 * header. Every `get()` makes a new one: do not cache it, do not change it
 * (the signature covers all of it), and do not hand it to anyone else.
 */
export interface Voicemail {
  readonly id: string;
  readonly key: string | null;
  readonly subscriberId: string | null;
  /**
   * `new`, `saved` or `deleted`. A `deleted` message waits in the trash for
   * one or two nights, then the phone system removes it.
   */
  readonly state: string | null;
  /** The extension of the mailbox: the subscriber's `user`. */
  readonly mailbox: string | null;
  readonly domain: string | null;
  /**
   * E.164. Null when the caller was not a number (an extension of the same
   * phone system, for example).
   */
  readonly fromNumber: string | null;
  readonly fromName: string | null;
  readonly recordedAt: Date | null;
  readonly durationSeconds: number | null;
  /** On a copy that a forward made: the mailbox it came from. Null on the message the call left. */
  readonly forwardedFrom: string | null;
  /**
   * The id of the call record of the call that left the message
   * (`pbx.callRecords.get()`). On a forwarded copy, the call that left the
   * original. Null when we hold no record of that call: a message older than
   * our call records, or a call whose record has not arrived yet.
   */
  readonly callRecordId: string | null;
  /**
   * `available` or `none`. `available`: we transcribed the message; read its
   * words with `pbx.voicemails.transcript(subscriberId, key)`. `none`: we did
   * not (an older message, transcription off, or not transcribed yet); it
   * can become `available` about a minute after the message was left. The
   * words are never on the voicemail itself, and the phone system's own
   * transcript is never served.
   */
  readonly transcriptStatus: string | null;
  /** The media type `contentUrl` serves, `audio/wav`. `get()` only. */
  readonly contentType: string | null;
  readonly contentUrl: string | null;
  readonly raw: RawJson;
}

/**
 * Our transcript of one voicemail, from `pbx.voicemails.transcript()`.
 *
 * `text` is the words of the message as plain text, with no speaker labels:
 * a voicemail is one speaker. It is an empty string when nobody spoke in the
 * message. `language` is the language it was transcribed in, as a BCP 47 tag
 * (`en-US`). `createdAt` is when we made it.
 *
 * `id` is the voicemail's own id, `<subscriber id>:<key>` (a voicemail has at
 * most one transcript): treat it as opaque. `voicemailId` is the same id,
 * read off the resource's relationship. It is never the phone system's own
 * transcript.
 */
export interface VoicemailTranscript {
  readonly id: string;
  readonly voicemailId: string | null;
  readonly text: string | null;
  readonly language: string | null;
  readonly createdAt: Date | null;
  readonly raw: RawJson;
}

/**
 * One subscriber's mailbox, from `pbx.voicemails.list()`.
 *
 * **Not a `Page`**: the API reads a mailbox whole and has no cursor. The
 * voicemails are newest first by `recordedAt`; an empty array is a normal
 * answer. `truncated` is `true` when one state held more messages than one
 * read returns (200 in each state), so the oldest may be missing.
 */
export interface VoicemailList {
  readonly data: readonly Voicemail[];
  readonly truncated: boolean;
  readonly raw: RawJson;
}

/**
 * A call this client ASKED FOR — the answer to `pbx.subscribers.call()`.
 *
 * It is an intent, not a call that happened. The server answers **202** the
 * moment it has accepted the request, so `status` is `requested` here and
 * nothing on this object says how the call went. That story is a
 * `CallRecord`, minutes later.
 *
 * **`id` is the id the request was placed under, and it finds that record.**
 * Pass it to `pbx.callRecords.list({ callId: call.id })`: the record appears
 * once the call has ended, and by default the list returns the visible
 * dial-out record — the hidden leg that rang the subscriber comes back only
 * with `includeHidden: true`. **The list's date range still applies:** with no
 * `startedAfter` or `startedBefore` only the current and the previous month
 * are read, so for an older call pass a range that covers when it was placed.
 * An empty page means the call has not ended yet, it was placed outside the
 * range, or the id names no call. It is never an error.
 * A `CallRecord`'s own id is computed from the vendor row it was read out of,
 * so it never equals this one.
 *
 * **A retry is safe only with the same `Idempotency-Key`.** Every
 * `call()` sends one — yours, or a fresh UUID — and the same key with the
 * same request returns the first call's 202 instead of dialling again. A
 * second `call()` with no key is a second call to a real person, so a
 * `PbxCall` you never received is repeated with the key you sent, never
 * without one. `idempotentReplay` is `true` when this answer replays an
 * earlier call (nothing was dialled this time) and `false` for a call the
 * API accepted now; the body is the same either way, so it is the only
 * thing that tells the two apart.
 *
 * **These values are what was SENT to the phone system, not what you typed.**
 * `callerId` is the clearest case: the platform stores caller IDs as E.164
 * without the plus and answers with the spelling the called party will see,
 * so a `+1…` you passed comes back as `1…`. It is null when the
 * subscriber's own caller ID was used.
 *
 * `device` is the `pbx.devices` id the call originates from, and null when
 * none was named — an ATTRIBUTE rather than a relationship, the same as it
 * is on the way in. `status` is `requested` and nothing else from this
 * endpoint.
 *
 * `requestedAt` is a real instant: the API declares it RFC 3339, unlike a
 * `PbxSubscriber`'s timestamps, which come from the phone system as unparsed text.
 */
export interface PbxCall {
  readonly id: string;
  readonly destination: string | null;
  readonly callerId: string | null;
  readonly autoAnswer: boolean | null;
  readonly device: string | null;
  readonly status: string | null;
  readonly requestedAt: Date | null;
  /**
   * `true` when the API said this 202 replays an earlier call sent with the
   * same `Idempotency-Key`, `false` for a call it accepted now. `null` only
   * on a `PbxCall` built by hand from a resource.
   */
  readonly idempotentReplay: boolean | null;
  readonly raw: RawJson;
}

/** Build from a JSON:API resource object — every PBX-subscriber read. */
export function pbxSubscriberFromResource(resource: RawJson): PbxSubscriber {
  const attributes = nested(resource, "attributes") ?? {};

  return Object.freeze({
    id: text(resource, "id") ?? "",
    user: text(attributes, "user"),
    domain: text(attributes, "domain"),
    displayName: text(attributes, "displayName"),
    firstName: text(attributes, "firstName"),
    lastName: text(attributes, "lastName"),
    email: text(attributes, "email"),
    scope: text(attributes, "scope"),
    group: text(attributes, "group"),
    site: text(attributes, "site"),
    presence: text(attributes, "presence"),
    callerIdNumber: text(attributes, "callerIdNumber"),
    callerIdName: text(attributes, "callerIdName"),
    timeZone: text(attributes, "timeZone"),
    createdAt: text(attributes, "createdAt"),
    updatedAt: text(attributes, "updatedAt"),
    kind: text(attributes, "kind"),
    customerId: relationshipId(resource, "customer"),
    deviceIds: relationshipIds(resource, "devices"),
    raw: resource,
  });
}

export function pbxSubscriberPageFromDocument(document: RawJson): PageParts<PbxSubscriber> {
  const data = document.data;
  const subscribers = (Array.isArray(data) ? data : [])
    .filter(isRecord)
    .map(pbxSubscriberFromResource);

  return {
    data: subscribers,
    nextUrl: nextLink(document),
    nextCursor: nextCursorOf(document),
    raw: document,
  };
}

/** Build from a JSON:API resource object — every PBX-device call. */
export function pbxDeviceFromResource(resource: RawJson): PbxDevice {
  const attributes = nested(resource, "attributes") ?? {};

  return Object.freeze({
    id: text(resource, "id") ?? "",
    aor: text(attributes, "aor"),
    user: text(attributes, "user"),
    domain: text(attributes, "domain"),
    mode: text(attributes, "mode"),
    userAgent: text(attributes, "userAgent"),
    contact: text(attributes, "contact"),
    transport: text(attributes, "transport"),
    receivedFrom: text(attributes, "receivedFrom"),
    registeredAt: text(attributes, "registeredAt"),
    registrationExpiresAt: text(attributes, "registrationExpiresAt"),
    registered: boolean(attributes, "registered"),
    autoAnswer: boolean(attributes, "autoAnswer"),
    createdAt: text(attributes, "createdAt"),
    customerId: relationshipId(resource, "customer"),
    subscriberId: relationshipId(resource, "subscriber"),
    raw: resource,
  });
}

export function pbxDevicePageFromDocument(document: RawJson): PageParts<PbxDevice> {
  const data = document.data;
  const devices = (Array.isArray(data) ? data : []).filter(isRecord).map(pbxDeviceFromResource);

  return {
    data: devices,
    nextUrl: nextLink(document),
    nextCursor: nextCursorOf(document),
    raw: document,
  };
}

/** Build from a JSON:API resource object — every shared-contact call. */
export function pbxContactFromResource(resource: RawJson): PbxContact {
  const attributes = nested(resource, "attributes") ?? {};

  return Object.freeze({
    id: text(resource, "id") ?? "",
    firstName: text(attributes, "firstName"),
    lastName: text(attributes, "lastName"),
    email: text(attributes, "email"),
    workNumber: text(attributes, "workNumber"),
    mobileNumber: text(attributes, "mobileNumber"),
    homeNumber: text(attributes, "homeNumber"),
    faxNumber: text(attributes, "faxNumber"),
    updatedAt: instant(attributes.updatedAt),
    customerId: relationshipId(resource, "customer"),
    raw: resource,
  });
}

export function pbxContactPageFromDocument(document: RawJson): PageParts<PbxContact> {
  return pageOf(document, pbxContactFromResource);
}

/** Build from a JSON:API resource object — every call-record read. */
export function callRecordFromResource(resource: RawJson): CallRecord {
  const attributes = nested(resource, "attributes") ?? {};

  return Object.freeze({
    id: text(resource, "id") ?? "",
    direction: text(attributes, "direction"),
    disposition: text(attributes, "disposition"),
    tenantId: text(attributes, "tenantId"),
    domain: text(attributes, "domain"),
    territory: text(attributes, "territory"),
    fromNumber: text(attributes, "fromNumber"),
    fromExtension: text(attributes, "fromExtension"),
    fromName: text(attributes, "fromName"),
    toNumber: text(attributes, "toNumber"),
    dialedNumber: text(attributes, "dialedNumber"),
    routedByExtension: text(attributes, "routedByExtension"),
    answeringExtension: text(attributes, "answeringExtension"),
    startedAt: instant(attributes.startedAt),
    answeredAt: instant(attributes.answeredAt),
    releasedAt: instant(attributes.releasedAt),
    durationSeconds: integer(attributes, "durationSeconds"),
    talkSeconds: integer(attributes, "talkSeconds"),
    releaseCode: text(attributes, "releaseCode"),
    releaseText: text(attributes, "releaseText"),
    voicemailKey: text(attributes, "voicemailKey"),
    hasRecording: boolean(attributes, "hasRecording"),
    recordingStatus: text(attributes, "recordingStatus"),
    transcriptStatus: text(attributes, "transcriptStatus"),
    hidden: boolean(attributes, "hidden"),
    vendorId: text(attributes, "vendorId"),
    origCallId: text(attributes, "origCallId"),
    termCallId: text(attributes, "termCallId"),
    byAction: text(attributes, "byAction"),
    terminatedTo: text(attributes, "terminatedTo"),
    codec: text(attributes, "codec"),
    hostname: text(attributes, "hostname"),
    rawFromUri: text(attributes, "rawFromUri"),
    rawFromUser: text(attributes, "rawFromUser"),
    rawToUser: text(attributes, "rawToUser"),
    rawRequestUser: text(attributes, "rawRequestUser"),
    customerId: relationshipId(resource, "customer"),
    fromSubscriberId: relationshipId(resource, "fromSubscriber"),
    toSubscriberId: relationshipId(resource, "toSubscriber"),
    raw: resource,
  });
}

export function callRecordPageFromDocument(document: RawJson): PageParts<CallRecord> {
  const data = document.data;
  const callRecords = (Array.isArray(data) ? data : []).filter(isRecord).map(callRecordFromResource);

  return {
    data: callRecords,
    nextUrl: nextLink(document),
    nextCursor: nextCursorOf(document),
    raw: document,
  };
}

/**
 * Build from one `recordings` resource object.
 *
 * The attribute keys are camelCase (`byteSize`, `contentUrl`,
 * `expiresAt`).
 */
export function recordingFromResource(resource: RawJson): Recording {
  const attributes = nested(resource, "attributes") ?? {};

  return Object.freeze({
    id: text(resource, "id") ?? "",
    duration: integer(attributes, "duration"),
    byteSize: integer(attributes, "byteSize"),
    sha256: text(attributes, "sha256"),
    superseded: boolean(attributes, "superseded"),
    contentUrl: text(attributes, "contentUrl"),
    expiresAt: instant(attributes["expiresAt"]),
    contentType: text(attributes, "contentType"),
    recordingStatus: text(attributes, "recordingStatus"),
    callRecordId: text(attributes, "callRecordId"),
    raw: resource,
  });
}

/** The `recordings` resources in one `pbx.callRecords.recordings()` document. */
export function recordingsFromDocument(document: RawJson): readonly Recording[] {
  const data = document.data;
  return Object.freeze(
    (Array.isArray(data) ? data : []).filter(isRecord).map(recordingFromResource),
  );
}

/**
 * Build from one `transcripts` resource object.
 *
 * The attribute keys are camelCase, as on `recordingFromResource`.
 */
export function transcriptFromResource(resource: RawJson): Transcript {
  const attributes = nested(resource, "attributes") ?? {};

  return Object.freeze({
    id: text(resource, "id") ?? "",
    status: text(attributes, "status"),
    language: text(attributes, "language"),
    duration: integer(attributes, "duration"),
    segments: segmentsFrom(attributes),
    channels: channelsFrom(attributes),
    transcriptStatus: text(attributes, "transcriptStatus"),
    callRecordId: text(attributes, "callRecordId"),
    raw: resource,
  });
}

/**
 * The `segments` member as a frozen array, or null when it was not served.
 *
 * Null and an empty array mean different things: the list endpoint does not
 * serve turns at all, while an empty array is a real answer — nobody spoke.
 */
function segmentsFrom(attributes: RawJson): readonly TranscriptSegment[] | null {
  const value = attributes["segments"];
  if (!Array.isArray(value)) {
    return null;
  }
  return Object.freeze(
    value.filter(isRecord).map((segment) =>
      Object.freeze({
        speaker: text(segment, "speaker"),
        channel: integer(segment, "channel"),
        start: finiteNumber(segment, "start"),
        end: finiteNumber(segment, "end"),
        text: text(segment, "text"),
        raw: segment,
      }),
    ),
  );
}

/**
 * The `channels` member as a frozen array, or null when it was not served.
 * An empty array is a real answer: a one-channel (mono) recording.
 */
function channelsFrom(attributes: RawJson): readonly TranscriptChannel[] | null {
  const value = attributes["channels"];
  if (!Array.isArray(value)) {
    return null;
  }
  return Object.freeze(
    value.filter(isRecord).map((entry) => {
      const role = text(entry, "role");
      return Object.freeze({
        channel: integer(entry, "channel"),
        party: text(entry, "party"),
        ...(role === "caller" || role === "callee" ? { role } : {}),
        raw: entry,
      });
    }),
  );
}

function finiteNumber(source: RawJson, key: string): number | null {
  const value = source[key];
  return typeof value === "number" && Number.isFinite(value) ? value : null;
}

/** The `transcripts` resources in one `pbx.callRecords.transcripts()` document. */
export function transcriptsFromDocument(document: RawJson): readonly Transcript[] {
  const data = document.data;
  return Object.freeze(
    (Array.isArray(data) ? data : []).filter(isRecord).map(transcriptFromResource),
  );
}

/** Build from one `voicemails` resource object. camelCase keys. */
export function voicemailFromResource(resource: RawJson): Voicemail {
  const attributes = nested(resource, "attributes") ?? {};

  return Object.freeze({
    id: text(resource, "id") ?? "",
    key: text(attributes, "key"),
    subscriberId: relationshipId(resource, "subscriber"),
    state: text(attributes, "state"),
    mailbox: text(attributes, "mailbox"),
    domain: text(attributes, "domain"),
    fromNumber: text(attributes, "fromNumber"),
    fromName: text(attributes, "fromName"),
    recordedAt: instant(attributes["recordedAt"]),
    durationSeconds: integer(attributes, "durationSeconds"),
    forwardedFrom: text(attributes, "forwardedFrom"),
    callRecordId: text(attributes, "callRecordId"),
    transcriptStatus: text(attributes, "transcriptStatus"),
    contentType: text(attributes, "contentType"),
    contentUrl: text(attributes, "contentUrl"),
    raw: resource,
  });
}

/** Build from one `voicemail-transcripts` resource object. camelCase keys. */
export function voicemailTranscriptFromResource(resource: RawJson): VoicemailTranscript {
  const attributes = nested(resource, "attributes") ?? {};

  return Object.freeze({
    id: text(resource, "id") ?? "",
    voicemailId: relationshipId(resource, "voicemail"),
    text: text(attributes, "text"),
    language: text(attributes, "language"),
    createdAt: instant(attributes["createdAt"]),
    raw: resource,
  });
}

/**
 * One `pbx.voicemails.list()` document. `meta.truncated` is present and
 * `true` only when a state held more than one read returns; anything else
 * reads as `false`.
 */
export function voicemailListFromDocument(document: RawJson): VoicemailList {
  const data = document.data;
  const meta = nested(document, "meta");
  return Object.freeze({
    data: Object.freeze((Array.isArray(data) ? data : []).filter(isRecord).map(voicemailFromResource)),
    truncated: meta?.["truncated"] === true,
    raw: document,
  });
}

/** Build from the JSON:API resource the 202 carries — `pbx.subscribers.call()`. */
export function pbxCallFromResource(
  resource: RawJson,
  options: { idempotentReplay?: boolean } = {},
): PbxCall {
  const attributes = nested(resource, "attributes") ?? {};

  return Object.freeze({
    id: text(resource, "id") ?? "",
    destination: text(attributes, "destination"),
    callerId: text(attributes, "callerId"),
    autoAnswer: boolean(attributes, "autoAnswer"),
    device: text(attributes, "device"),
    status: text(attributes, "status"),
    requestedAt: instant(attributes.requestedAt),
    idempotentReplay: options.idempotentReplay ?? null,
    raw: resource,
  });
}

/**
 * One of your customers: a business you sell to.
 *
 * `id` is what the other resources take as `customer` — the filter on
 * `client.pbx.callRecords.list()`, `pbx.subscribers.list()` and `pbx.devices.list()`,
 * and the owner named on a fax account.
 *
 * `code` is the short code the platform assigns: five lowercase letters and
 * digits, and it never changes. `dataResidencyCountry` is fixed when the
 * customer is created. `effectiveRegion` is what `regionPreference` resolves
 * to NOW — for `partner_default` that is your account's current default, so it
 * can change without anybody editing this customer.
 *
 * -- THE PHONE-SYSTEM FIELDS ARE NULL, NOT FALSE, WITHOUT ONE ---------------
 * `pbx` says whether the customer has a phone system. When it is `false`, the
 * five fields after it — `residential`, `callLimit`, `callLimitExternal`,
 * `transports` and `provisioningState` — are `null`: there is no setting to
 * report, and a `false` or a `0` would read as one.
 *
 * `transports` keeps the server's ORDER, which is data: the order the SIP
 * transports are offered in DNS, first preferred.
 *
 * `regionPreference`, `transports` and `provisioningState` are `string`s
 * rather than the spec's enums, for the reason `FaxAccount.status` is: a word
 * the server adds tomorrow must reach you today, without a new SDK.
 */
export interface Customer {
  readonly id: string;
  readonly name: string | null;
  readonly code: string | null;
  /** The service address's country, ISO 3166-1 alpha-2. */
  readonly country: string | null;
  /** The service address's street lines, as the address was validated. */
  readonly addressLines: readonly string[] | null;
  readonly city: string | null;
  /** The state or province. */
  readonly region: string | null;
  readonly postalCode: string | null;
  /** An IANA time zone name. */
  readonly timeZone: string | null;
  /** The country this customer's data is kept in, ISO 3166-1 alpha-2. */
  readonly dataResidencyCountry: string | null;
  /** `partner_default`, `use1` or `usw1`. */
  readonly regionPreference: RegionPreference | null;
  readonly effectiveRegion: string | null;
  /** Whether this customer has a phone system. */
  readonly pbx: boolean | null;
  readonly residential: boolean | null;
  /** The most calls the phone system allows at once. */
  readonly callLimit: number | null;
  /** The most external calls the phone system allows at once. */
  readonly callLimitExternal: number | null;
  /** The SIP transports offered, first preferred. */
  readonly transports: readonly SipTransport[] | null;
  /**
   * Where building the phone system stands: `pending`, `provisioning`,
   * `active` or `failed`; `null` while the customer has no phone system.
   */
  readonly provisioningState: ProvisioningState | null;
  readonly createdAt: Date | null;
  readonly updatedAt: Date | null;
  readonly raw: RawJson;
}

/**
 * One page of `customers.list()`, newest first.
 *
 * `nextCursor` is the server's own cursor, lifted out of `meta.page` — never
 * one this client built — and it is null on the last page. `nextUrl` mirrors
 * `links.next`, which is absent rather than null at the end.
 */
export type CustomerPage = Page<Customer>;

/** Build from a JSON:API resource object — both customer calls. */
export function customerFromResource(resource: RawJson): Customer {
  const attributes = nested(resource, "attributes") ?? {};

  return Object.freeze({
    id: text(resource, "id") ?? "",
    name: text(attributes, "name"),
    code: text(attributes, "code"),
    country: text(attributes, "country"),
    addressLines: textList(attributes, "addressLines"),
    city: text(attributes, "city"),
    region: text(attributes, "region"),
    postalCode: text(attributes, "postalCode"),
    timeZone: text(attributes, "timeZone"),
    dataResidencyCountry: text(attributes, "dataResidencyCountry"),
    regionPreference: text(attributes, "regionPreference"),
    effectiveRegion: text(attributes, "effectiveRegion"),
    pbx: boolean(attributes, "pbx"),
    residential: boolean(attributes, "residential"),
    callLimit: integer(attributes, "callLimit"),
    callLimitExternal: integer(attributes, "callLimitExternal"),
    transports: textList(attributes, "transports") as readonly SipTransport[] | null,
    provisioningState: text(attributes, "provisioningState"),
    createdAt: instant(attributes.createdAt),
    updatedAt: instant(attributes.updatedAt),
    raw: resource,
  });
}

export function customerPageFromDocument(document: RawJson): PageParts<Customer> {
  const data = document.data;
  const customers = (Array.isArray(data) ? data : []).filter(isRecord).map(customerFromResource);

  return {
    data: customers,
    nextUrl: nextLink(document),
    nextCursor: nextCursorOf(document),
    raw: document,
  };
}

/**
 * One app page as the phone apps show it: an address, a menu label and an
 * icon.
 *
 * `url` is the address the apps load, exactly as it was set: the apps add
 * nothing about the user to it. `icon` is a Material icon name; the API
 * answers `open_in_new` when the set named none.
 */
export interface AppPageValue {
  readonly url: string | null;
  readonly label: string | null;
  readonly icon: string | null;
  readonly raw: RawJson;
}

/**
 * The app page of one customer, one role of a customer, or one subscriber —
 * what `customers.getAppPage()`, `customers.getRoleAppPage()`,
 * `pbx.subscribers.getAppPage()` and the three `set…AppPage()` calls
 * return. `id` is the customer's id, or the subscriber's; for a role page it
 * is `<the customer's id>:<the role>`.
 *
 * -- page AND effective ARE NOT THE SAME THING ------------------------------
 * `page` is the page set for THIS customer, role or subscriber itself, and
 * `null` when it has none of its own. `effective` is the page the apps show:
 * to this subscriber; for a role, to a user of that role with no page of its
 * own; for a customer, to a user with no page of its own and no page for its
 * role. It is `null` when the menu has no entry. `source` says where
 * `effective` comes from: `subscriber`, `role`, `customer` or `default` (a
 * page your provider set for many customers), and `null` when there is none.
 * It is a `string` rather than the spec's enum, for the reason
 * `Customer.regionPreference` is.
 *
 * `roles` is read only on `customers.getAppPage()`: the roles of the customer
 * that have a page of their own, sorted. It is `null` on every other answer.
 *
 * -- complete IS NOT PROOF THAT A SET FINISHED ------------------------------
 * `complete` is `true` when the iOS app, the Android app and the web phone
 * hold the same page (or none), and `false` for a few seconds after a change
 * or after a set or clear that failed part way. After a 502, send the set
 * again, or compare `page` with what you sent.
 */
export interface AppPage {
  readonly id: string;
  readonly page: AppPageValue | null;
  readonly complete: boolean | null;
  readonly effective: AppPageValue | null;
  readonly source: string | null;
  readonly roles: readonly string[] | null;
  readonly raw: RawJson;
}

function appPageValueFromJson(source: RawJson | null): AppPageValue | null {
  if (source === null) {
    return null;
  }
  return Object.freeze({
    url: text(source, "url"),
    label: text(source, "label"),
    icon: text(source, "icon"),
    raw: source,
  });
}

/** Build from the `app-pages` resource object a read or a set answers. */
export function appPageFromResource(resource: RawJson): AppPage {
  const attributes = nested(resource, "attributes") ?? {};

  return Object.freeze({
    id: text(resource, "id") ?? "",
    page: appPageValueFromJson(nested(attributes, "page")),
    complete: boolean(attributes, "complete"),
    effective: appPageValueFromJson(nested(attributes, "effective")),
    source: text(attributes, "source"),
    roles: textList(attributes, "roles"),
    raw: resource,
  });
}

/**
 * One media item of an MMS sent from your number, DESCRIBED: there are no
 * bytes and no URL.
 *
 * A media item is any type — an image, a contact card, audio, a PDF. `size`
 * is its size in bytes. It has no `filename`: the platform does not keep one
 * for a message sent from your number.
 */
export interface OutboundMessageMediaItem {
  readonly contentType: string | null;
  readonly size: number | null;
  readonly raw: RawJson;
}

/**
 * One media item of an MMS sent to your number, DESCRIBED, as the
 * `message.received` webhook carries it: there are no bytes and no link. To
 * download the file, read the message with `inboundMessages.get(message.id)`
 * — its items are `InboundMessageMediaWithLink`s.
 *
 * `size` is its size in bytes. `filename` is the name the sender's carrier
 * gave the item, and null when it gave none.
 */
export interface InboundMessageMediaItem {
  readonly contentType: string | null;
  readonly filename: string | null;
  readonly size: number | null;
  readonly raw: RawJson;
}

/**
 * One media item of an MMS sent to your number, as `inboundMessages.list()`
 * and `get()` serve it: the description, and a download link when the
 * platform holds the file.
 *
 * `contentUrl` is a signed link on your API host that downloads the file with
 * NO `Authorization` header — `inboundMessages.downloadMedia(item)` follows
 * it. It works until `expiresAt`, five minutes after the read; every read
 * makes new links, so read the message again for a fresh one. Do not change
 * the link: the signature covers all of it.
 *
 * Both are null when the platform holds no bytes: the number is not
 * connected to your phone system, the item is the message's text, the
 * platform did not keep the file (for example, it is larger than 10 MB), or
 * — for a customer-scoped credential — it was kept for another customer or
 * for your pool. Your messaging provider has those files.
 *
 * `filename` is sender input: show it, but clean it before using it as a
 * file path.
 *
 * It is an `InboundMessageMediaItem` too, so code written against the
 * webhook's item reads this one unchanged.
 */
export interface InboundMessageMediaWithLink extends InboundMessageMediaItem {
  readonly contentUrl: string | null;
  readonly expiresAt: Date | null;
}

/**
 * A text you recorded with `client.messages.record()`.
 *
 * `replayed` is `true` when the answer was 200: a repeat of an earlier record
 * with the same provider message id and the same content, so the first record
 * came back unchanged. A first record answers 201 and reads `false`. The body
 * is the same resource either way; the status code is the only thing that
 * tells the two apart.
 *
 * `source`, `kind` and `status` are `string`s rather than the spec's enums,
 * for the reason `Fax.status` is: a word the server adds tomorrow must reach
 * you today, without a new SDK.
 */
export interface OutboundMessage {
  readonly id: string;
  readonly source: string | null;
  readonly kind: string | null;
  readonly status: string | null;
  readonly from: string | null;
  readonly to: string | null;
  readonly body: string | null;
  readonly media: readonly OutboundMessageMediaItem[];
  readonly senderLabel: string | null;
  readonly markConversationRead: boolean | null;
  readonly sentAt: Date | null;
  readonly providerMessageId: string | null;
  readonly providerPartIds: readonly string[] | null;
  readonly createdAt: Date | null;
  readonly updatedAt: Date | null;
  readonly replayed: boolean | null;
  readonly raw: RawJson;
}

/**
 * A text message (SMS or MMS) somebody sent to one of your numbers.
 *
 * `from` is the sender and `to` is your number. `kind` is `sms` or `mms`,
 * and is not derivable from `media`: an MMS with only a caption and an SMS
 * both arrive with a body and no media item. `body` is null for an MMS with
 * no caption.
 *
 * `media` describes each media item — content type, filename and size — and
 * names a short-lived download link (`contentUrl`, until `expiresAt`) when
 * the platform holds the file. See `InboundMessageMediaWithLink`.
 *
 * `receivedAt` is when the message was SENT, and is what the date filters
 * match; `createdAt` is when the platform stored it. They differ by however
 * long a redelivery took.
 */
export interface InboundMessage {
  readonly id: string;
  readonly kind: string | null;
  readonly from: string | null;
  readonly to: string | null;
  readonly body: string | null;
  readonly media: readonly InboundMessageMediaWithLink[];
  readonly receivedAt: Date | null;
  readonly createdAt: Date | null;
  readonly updatedAt: Date | null;
  readonly raw: RawJson;
}

/**
 * One page of `inboundMessages.list()`, newest first.
 *
 * The same shape and the same cursor rules as `FaxPage`: pass `nextCursor`
 * back as `after` for the next page. It is null on the last page.
 */
export type InboundMessagePage = Page<InboundMessage>;

/**
 * Who sent a message from the phone system: a kind and a display name,
 * nothing more. No user id is ever sent.
 *
 * `kind` is `phone_system_user` (a person typed it) or
 * `phone_system_automatic` (a call queue's automatic reply — nobody read the
 * thread to send it). More values can be added: treat one you do not know as
 * `phone_system_automatic`. `name` is null when the platform does not have
 * the name yet.
 */
export interface MessageSender {
  readonly kind: string | null;
  readonly name: string | null;
  readonly raw: RawJson;
}

/**
 * The message a `message.received` event carries: one somebody sent TO one
 * of your numbers.
 *
 * `from` is the sender, `to` is your number, `id` is the message's id in
 * `client.inboundMessages`, and `receivedAt` is when it was sent. `customerId`
 * is null while the number sits unassigned in your own pool.
 */
export interface MessageReceivedEventData {
  readonly id: string | null;
  readonly tenantId: string | null;
  readonly customerId: string | null;
  readonly kind: string | null;
  readonly from: string | null;
  readonly to: string | null;
  readonly body: string | null;
  readonly media: readonly InboundMessageMediaItem[];
  readonly receivedAt: Date | null;
  readonly raw: RawJson;
}

/**
 * The message `message.sent`, `message.delivered` and `message.failed`
 * carry: one SENT from one of your numbers, with the same members on all
 * three.
 *
 * `source` is a plain string, not an enum: the contract says more values can
 * be added, and a value this release does not know must still reach you.
 *
 * `sentAt`, `providerMessageId` and `providerPartIds` are null for a message
 * the provider never accepted. Both provider members are null for a message
 * on a provider account that is not yours. `providerPartIds` is null exactly
 * when `providerMessageId` is null, and never `[]`. `sentBy` is null unless
 * `source` is `phone_system`.
 */
export interface OutboundMessageEventData {
  readonly id: string | null;
  readonly tenantId: string | null;
  readonly customerId: string | null;
  readonly source: string | null;
  readonly kind: string | null;
  readonly from: string | null;
  readonly to: string | null;
  readonly body: string | null;
  readonly media: readonly OutboundMessageMediaItem[];
  readonly status: string | null;
  readonly sentBy: MessageSender | null;
  readonly sentAt: Date | null;
  readonly providerMessageId: string | null;
  readonly providerPartIds: readonly string[] | null;
  readonly raw: RawJson;
}

/**
 * Why a sent message did not reach its recipient: the `failure.cause` of a
 * `message.failed` event. These are the causes the API documents today (its
 * `OutboundMessageFailureCause` enum; `FAILURE_CAUSES` lists them at
 * runtime). More can be added, so `MessageFailedEventData.failureCause` also
 * accepts any other string: a cause this release does not know still
 * arrives. Treat it as a failure.
 *
 * `send_interrupted` means the send was interrupted before the carrier
 * confirmed it. Treat the text as not sent; rarely, it may still arrive. The
 * platform never sends it again.
 */
export type FailureCause =
  | "provider_refused"
  | "provider_unreachable"
  | "send_interrupted"
  | "opted_out"
  | "no_send_key"
  | "media_unavailable"
  | "undelivered";

/**
 * The message `message.failed` carries: the sent message's members, plus why
 * it did not reach its recipient.
 *
 * `failureCause` is read from `failure.cause`. It is a `FailureCause`, or a
 * string this release does not know yet — more causes can be added, so treat
 * one you do not know as a failure. (`string & {}` keeps the known causes in
 * an editor's completion list while still accepting any string.)
 */
export interface MessageFailedEventData extends OutboundMessageEventData {
  readonly failureCause: FailureCause | (string & {}) | null;
}

/** What every message event carries besides its type and its message. */
interface MessageEventEnvelope {
  /** The delivery's own id. Dedupe on it: delivery is at least once. */
  readonly eventId: string | null;
  readonly occurredAt: Date | null;
  /**
   * `true` on a TEST event — one sent with `webhookEndpoints.sendTest()` —
   * and `false` on a real one. **Check it first, and do not act on a test**:
   * its `message` is the published example for its type, so every id in it
   * is illustrative and names nothing of yours. Answer 2XX and stop.
   *
   * `true` only when the body's `test` member is literally `true`, which is
   * the one value the API sends; absent, or any other value, reads `false`.
   * A test also carries the header `Ringivo-Webhook-Test: true`.
   */
  readonly test: boolean;
  /**
   * The whole decoded body, exactly as it was handed to the parser — or `{}`
   * when what was handed over was not a JSON object (null, a string, an
   * array, a number).
   */
  readonly raw: RawJson;
}

/** A text message (SMS or MMS) somebody sent to one of your numbers. */
export interface MessageReceivedEvent extends MessageEventEnvelope {
  readonly type: "message.received";
  readonly message: MessageReceivedEventData;
}

/** The messaging provider accepted a message sent from one of your numbers. */
export interface MessageSentEvent extends MessageEventEnvelope {
  readonly type: "message.sent";
  readonly message: OutboundMessageEventData;
}

/** The recipient's carrier took a message sent from one of your numbers. */
export interface MessageDeliveredEvent extends MessageEventEnvelope {
  readonly type: "message.delivered";
  readonly message: OutboundMessageEventData;
}

/** A message sent from one of your numbers did not reach its recipient. */
export interface MessageFailedEvent extends MessageEventEnvelope {
  readonly type: "message.failed";
  readonly message: MessageFailedEventData;
}

/**
 * A body that is not one of the four message events: another event type, a
 * type this release does not know yet, or no JSON object at all. The
 * `webhook.test` ping is one of these, with `test: true`.
 *
 * `type` is `null` so that `switch (event.type)` narrows the four known
 * variants cleanly; the type that arrived, if any, is `raw.type`. It carries
 * no `message`, because this release does not know what such a body holds.
 */
export interface UnknownMessageEvent extends MessageEventEnvelope {
  readonly type: null;
}

/**
 * What `parseMessageEvent()` returns: one variant per message event type,
 * told apart by `type`, plus `UnknownMessageEvent` for anything else.
 */
export type MessageEvent =
  | MessageReceivedEvent
  | MessageSentEvent
  | MessageDeliveredEvent
  | MessageFailedEvent
  | UnknownMessageEvent;

function mediaItems(source: RawJson): RawJson[] {
  const value = source.media;
  return (Array.isArray(value) ? value : []).filter(isRecord);
}

function outboundMedia(source: RawJson): readonly OutboundMessageMediaItem[] {
  return Object.freeze(
    mediaItems(source).map((item) =>
      Object.freeze({
        contentType: text(item, "contentType"),
        size: integer(item, "size"),
        raw: item,
      }),
    ),
  );
}

function inboundMedia(source: RawJson): readonly InboundMessageMediaItem[] {
  return Object.freeze(
    mediaItems(source).map((item) =>
      Object.freeze({
        contentType: text(item, "contentType"),
        filename: text(item, "filename"),
        size: integer(item, "size"),
        raw: item,
      }),
    ),
  );
}

/**
 * The API's media items: the webhook's members plus the download link. A
 * separate builder rather than a flag, so the webhook's items cannot grow a
 * link by accident — `message.received` never carries one.
 */
function inboundMediaWithLink(source: RawJson): readonly InboundMessageMediaWithLink[] {
  return Object.freeze(
    mediaItems(source).map((item) =>
      Object.freeze({
        contentType: text(item, "contentType"),
        filename: text(item, "filename"),
        size: integer(item, "size"),
        contentUrl: text(item, "contentUrl"),
        expiresAt: instant(item.expiresAt),
        raw: item,
      }),
    ),
  );
}

/**
 * Build from an `outbound-messages` JSON:API resource object —
 * `messages.record()`. `replayed` comes from the status code, which only the
 * caller has.
 */
export function outboundMessageFromResource(
  resource: RawJson,
  options: { replayed?: boolean } = {},
): OutboundMessage {
  const attributes = nested(resource, "attributes") ?? {};

  return Object.freeze({
    id: text(resource, "id") ?? "",
    source: text(attributes, "source"),
    kind: text(attributes, "kind"),
    status: text(attributes, "status"),
    from: text(attributes, "from"),
    to: text(attributes, "to"),
    body: text(attributes, "body"),
    media: outboundMedia(attributes),
    senderLabel: text(attributes, "senderLabel"),
    markConversationRead: boolean(attributes, "markConversationRead"),
    sentAt: instant(attributes.sentAt),
    providerMessageId: text(attributes, "providerMessageId"),
    providerPartIds: textList(attributes, "providerPartIds"),
    createdAt: instant(attributes.createdAt),
    updatedAt: instant(attributes.updatedAt),
    replayed: options.replayed ?? null,
    raw: resource,
  });
}

/** Build from an `inbound-messages` JSON:API resource object. */
export function inboundMessageFromResource(resource: RawJson): InboundMessage {
  const attributes = nested(resource, "attributes") ?? {};

  return Object.freeze({
    id: text(resource, "id") ?? "",
    kind: text(attributes, "kind"),
    from: text(attributes, "from"),
    to: text(attributes, "to"),
    body: text(attributes, "body"),
    media: inboundMediaWithLink(attributes),
    receivedAt: instant(attributes.receivedAt),
    createdAt: instant(attributes.createdAt),
    updatedAt: instant(attributes.updatedAt),
    raw: resource,
  });
}

export function inboundMessagePageFromDocument(document: RawJson): PageParts<InboundMessage> {
  const data = document.data;
  const messages = (Array.isArray(data) ? data : [])
    .filter(isRecord)
    .map(inboundMessageFromResource);

  return {
    data: messages,
    nextUrl: nextLink(document),
    nextCursor: nextCursorOf(document),
    raw: document,
  };
}

function messageReceivedDataFromJson(source: RawJson): MessageReceivedEventData {
  return Object.freeze({
    id: text(source, "id"),
    tenantId: text(source, "tenantId"),
    customerId: text(source, "customerId"),
    kind: text(source, "kind"),
    from: text(source, "from"),
    to: text(source, "to"),
    body: text(source, "body"),
    media: inboundMedia(source),
    receivedAt: instant(source.receivedAt),
    raw: source,
  });
}

function outboundMessageDataMembers(source: RawJson): OutboundMessageEventData {
  const sentBy = nested(source, "sentBy");

  return {
    id: text(source, "id"),
    tenantId: text(source, "tenantId"),
    customerId: text(source, "customerId"),
    source: text(source, "source"),
    kind: text(source, "kind"),
    from: text(source, "from"),
    to: text(source, "to"),
    body: text(source, "body"),
    media: outboundMedia(source),
    status: text(source, "status"),
    sentBy:
      sentBy === null
        ? null
        : Object.freeze({ kind: text(sentBy, "kind"), name: text(sentBy, "name"), raw: sentBy }),
    sentAt: instant(source.sentAt),
    providerMessageId: text(source, "providerMessageId"),
    providerPartIds: textList(source, "providerPartIds"),
    raw: source,
  };
}

/**
 * Read a decoded `message.*` webhook body as its own variant — see
 * `parseMessageEvent()` in webhooks.ts, which is the public door.
 *
 * NEVER THROWS. A body that is not an object, or whose `type` is not one of
 * the four, is an `UnknownMessageEvent`; a member that is missing or of the
 * wrong type reads null, and the whole body stays on `raw`.
 */
export function messageEventFromJson(payload: unknown): MessageEvent {
  const source: RawJson = isRecord(payload) ? payload : {};
  const envelope = {
    eventId: text(source, "eventId"),
    occurredAt: instant(source.occurredAt),
    test: source.test === true,
    raw: source,
  };
  const data = nested(source, "data") ?? {};

  switch (source.type) {
    case "message.received":
      return Object.freeze({
        ...envelope,
        type: "message.received",
        message: messageReceivedDataFromJson(data),
      });
    case "message.sent":
    case "message.delivered":
      return Object.freeze({
        ...envelope,
        type: source.type,
        message: Object.freeze(outboundMessageDataMembers(data)),
      });
    case "message.failed": {
      const failure = nested(data, "failure") ?? {};
      return Object.freeze({
        ...envelope,
        type: "message.failed",
        message: Object.freeze({
          ...outboundMessageDataMembers(data),
          failureCause: text(failure, "cause"),
        }),
      });
    }
    default:
      return Object.freeze({ ...envelope, type: null });
  }
}

/**
 * `links.next`, present on every page but the last — on the final page the
 * key is ABSENT from the document altogether, never present-and-null. Both
 * are read as "no next", because a client that trusted only the documented
 * shape would still choke on the other one showing up.
 */
function nextLink(document: RawJson): string | null {
  const links = nested(document, "links");
  if (!links) {
    return null;
  }

  const following = links.next;
  return typeof following === "string" && following !== "" ? following : null;
}

/**
 * `meta.page.nextCursor` — the server's own cursor, never one this client
 * builds. `null` on the final page and present on every page otherwise, so
 * this one member answers "is there more?" everywhere, unlike `links.next`
 * which is simply missing at the end.
 */
function nextCursorOf(document: RawJson): string | null {
  const meta = nested(document, "meta");
  const page = meta ? nested(meta, "page") : null;
  if (!page) {
    return null;
  }

  const cursor = page.nextCursor;
  return typeof cursor === "string" ? cursor : null;
}

// -- Customers: the placement vocabulary, and the values a write takes -----

/**
 * The primary region of a customer: `partner_default` follows your account's
 * default region, `use1` and `usw1` pin one. Typed open (`string & {}`), so a
 * region the API adds later is still a value this type accepts.
 */
export type RegionPreference = "partner_default" | "use1" | "usw1" | (string & {});

/** A SIP transport a customer's phone system offers. */
export type SipTransport = "udp" | "tcp" | "tls";

/** Where a queued write against the phone system stands. Typed open, like `RegionPreference`. */
export type ProvisioningState = "pending" | "provisioning" | "active" | "failed" | (string & {});

/** One `regionPreference` value you may send in a country, and a name to show a person. */
export interface RegionOption {
  readonly value: RegionPreference;
  readonly label: string | null;
}

/**
 * Where a customer whose data is kept in one country may be placed —
 * one entry of `regions.list()`.
 */
export interface Region {
  /** The country code: the value of `dataResidencyCountry`. */
  readonly country: string;
  /** The `regionPreference` values legal in that country, in the order to offer them. */
  readonly options: readonly RegionOption[];
  readonly raw: RawJson;
}

export function regionFromResource(resource: RawJson): Region {
  const attributes = nested(resource, "attributes") ?? {};
  const options = Array.isArray(attributes.options) ? attributes.options : [];

  return Object.freeze({
    country: text(resource, "id") ?? "",
    options: Object.freeze(
      options.filter(isRecord).map((option) =>
        Object.freeze({ value: text(option, "value") ?? "", label: text(option, "label") }),
      ),
    ),
    raw: resource,
  });
}

// -- Phone numbers ---------------------------------------------------------

/** Where a number stands with its carrier. Typed open, like `RegionPreference`. */
export type PhoneNumberStatus = "pending" | "active" | "failed" | "releasing" | (string & {});

/**
 * One number in your inventory — `phoneNumbers.list()` and `get()`.
 *
 * `customerId` is the customer that holds it, or `null` while it is in your
 * own pool. Assignment and routing take the number's `id`.
 */
export interface PhoneNumber {
  readonly id: string;
  /** The number in E.164, with its `+`. */
  readonly e164: string | null;
  readonly status: PhoneNumberStatus | null;
  readonly country: string | null;
  readonly customerId: string | null;
  /** Whether the number can send and receive text messages today. */
  readonly messagingEnabled: boolean;
  /** Whether this platform carries the number's calls. `false` for a hosted-messaging number. */
  readonly voiceEnabled: boolean;
  /**
   * Your own note on the number (`phoneNumbers.update()`), or `null` for
   * none. Always `null` to a credential issued for one customer: the note is
   * yours, not your customer's.
   */
  readonly notes: string | null;
  /**
   * The name that people see when this number calls them (CNAM), as we saved
   * it, in capital letters (`phoneNumbers.setOutboundCallerName()`), or `null`
   * when the number has no saved name. A credential issued for one customer
   * reads it too, on that customer's numbers.
   */
  readonly outboundCallerName: string | null;
  readonly activatedAt: Date | null;
  readonly createdAt: Date | null;
  readonly raw: RawJson;
}

/** One page of `phoneNumbers.list()`. */
export type PhoneNumberPage = Page<PhoneNumber>;

export function phoneNumberFromResource(resource: RawJson): PhoneNumber {
  const attributes = nested(resource, "attributes") ?? {};
  const relationships = nested(resource, "relationships") ?? {};
  const customer = nested(relationships, "customer");
  const linkage = customer ? customer.data : undefined;

  return Object.freeze({
    id: text(resource, "id") ?? "",
    e164: text(attributes, "e164"),
    status: text(attributes, "status"),
    country: text(attributes, "country"),
    // Present only when the read asked for `include=customer`, which this
    // package always does: `null` linkage is "in your pool".
    customerId: isRecord(linkage) ? text(linkage, "id") : null,
    messagingEnabled: boolean(nested(attributes, "messaging") ?? {}, "enabled") === true,
    voiceEnabled: boolean(nested(attributes, "voice") ?? {}, "enabled") === true,
    notes: text(attributes, "notes"),
    outboundCallerName: text(nested(attributes, "outboundCallerName") ?? {}, "name"),
    activatedAt: instant(attributes.activatedAt),
    createdAt: instant(attributes.createdAt),
    raw: resource,
  });
}

export function phoneNumberPageFromDocument(document: RawJson): PageParts<PhoneNumber> {
  const data = document.data;
  return {
    data: (Array.isArray(data) ? data : []).filter(isRecord).map(phoneNumberFromResource),
    nextUrl: nextLink(document),
    nextCursor: nextCursorOf(document),
    raw: document,
  };
}

// ---------------------------------------------------------------------------
// The operations that had no method before 0.27.0: SIP trunks and their
// addresses and destinations, ZTP devices, text-messaging requests, hosted
// messaging orders, port orders and the tenant. Each model reads the members
// the API documents and keeps the whole resource in `raw`, so a member the
// API adds later is readable before this package names it.
// ---------------------------------------------------------------------------

/** The documents of every resource below, one page at a time. */
function pageOf<T>(document: RawJson, read: (resource: RawJson) => T): PageParts<T> {
  const data = document.data;
  return {
    data: (Array.isArray(data) ? data : []).filter(isRecord).map(read),
    nextUrl: nextLink(document),
    nextCursor: nextCursorOf(document),
    raw: document,
  };
}

/** Whether the phone system behind a `register` trunk is signed in now. */
export interface SipTrunkRegistration {
  /** `registered` or `not_registered`. */
  readonly state: string | null;
  readonly raw: RawJson;
}

/**
 * A customer's SIP trunk: a PBX of their own that sends and receives calls
 * through this platform.
 */
export interface SipTrunk {
  readonly id: string;
  readonly name: string | null;
  /** The label that names the trunk's SIP host. */
  readonly domainLabel: string | null;
  /** `use1` or `usw1`. */
  readonly primaryRegion: string | null;
  readonly enabled: boolean | null;
  /** `static` (address-trusted) or `register` (the PBX signs in). */
  readonly mode: string | null;
  readonly username: string | null;
  /**
   * `null` on every read. Only `sipTrunks.revealPassword()` and
   * `regeneratePassword()` answer the live password, and both are audited.
   */
  readonly password: string | null;
  readonly registrationMode: string | null;
  readonly registrationExpires: number | null;
  readonly localization: string | null;
  readonly aniFormat: string | null;
  readonly dnisFormat: string | null;
  readonly dialPolicy: string | null;
  readonly mediaMode: string | null;
  readonly codecs: readonly string[] | null;
  /** `null` on a `static` trunk, which never registers. */
  readonly registration: SipTrunkRegistration | null;
  /**
   * Which feature owns the trunk: `teams` (a Teams trunk, changed only on
   * `teamsTrunks`), `webex`, or `null` for your own trunk. Every change of a
   * trunk that a feature owns is refused with a `PermissionDeniedError`.
   */
  readonly managedBy: string | null;
  /** `null` for now: the API does not send this relationship's id yet. Read it from `raw` when it does. */
  readonly customerId: string | null;
  readonly createdAt: Date | null;
  readonly updatedAt: Date | null;
  readonly raw: RawJson;
}

export function sipTrunkFromResource(resource: RawJson): SipTrunk {
  const attributes = nested(resource, "attributes") ?? {};
  const registration = nested(attributes, "registration");

  return Object.freeze({
    id: text(resource, "id") ?? "",
    name: text(attributes, "name"),
    domainLabel: text(attributes, "domainLabel"),
    primaryRegion: text(attributes, "primaryRegion"),
    enabled: boolean(attributes, "enabled"),
    mode: text(attributes, "mode"),
    username: text(attributes, "username"),
    password: text(attributes, "password"),
    registrationMode: text(attributes, "registrationMode"),
    registrationExpires: integer(attributes, "registrationExpires"),
    localization: text(attributes, "localization"),
    aniFormat: text(attributes, "aniFormat"),
    dnisFormat: text(attributes, "dnisFormat"),
    dialPolicy: text(attributes, "dialPolicy"),
    mediaMode: text(attributes, "mediaMode"),
    codecs: textList(attributes, "codecs"),
    registration: registration
      ? Object.freeze({ state: text(registration, "state"), raw: registration })
      : null,
    managedBy: text(attributes, "managedBy"),
    customerId: relationshipId(resource, "customer"),
    createdAt: instant(attributes.createdAt),
    updatedAt: instant(attributes.updatedAt),
    raw: resource,
  });
}

export function sipTrunkPageFromDocument(document: RawJson): PageParts<SipTrunk> {
  return pageOf(document, sipTrunkFromResource);
}

/** One address range a `static` trunk's calls are trusted from. */
export interface SipTrunkAddress {
  readonly id: string;
  /** An IPv4 address or CIDR range, such as `203.0.113.10/32`. */
  readonly cidr: string | null;
  readonly description: string | null;
  /** `null` for now: the API does not send this relationship's id yet. Read it from `raw` when it does. */
  readonly sipTrunkId: string | null;
  readonly createdAt: Date | null;
  readonly updatedAt: Date | null;
  readonly raw: RawJson;
}

export function sipTrunkAddressFromResource(resource: RawJson): SipTrunkAddress {
  const attributes = nested(resource, "attributes") ?? {};

  return Object.freeze({
    id: text(resource, "id") ?? "",
    cidr: text(attributes, "cidr"),
    description: text(attributes, "description"),
    sipTrunkId: relationshipId(resource, "sipTrunk"),
    createdAt: instant(attributes.createdAt),
    updatedAt: instant(attributes.updatedAt),
    raw: resource,
  });
}

export function sipTrunkAddressPageFromDocument(document: RawJson): PageParts<SipTrunkAddress> {
  return pageOf(document, sipTrunkAddressFromResource);
}

/** One host a trunk's inbound calls are sent to. */
export interface SipTrunkDestination {
  readonly id: string;
  readonly host: string | null;
  /** `null` uses the transport's own default port. */
  readonly port: number | null;
  /** `udp`, `tcp` or `tls`. */
  readonly transport: string | null;
  /** Lower is tried first. */
  readonly preference: number | null;
  readonly enabled: boolean | null;
  /** `null` for now: the API does not send this relationship's id yet. Read it from `raw` when it does. */
  readonly sipTrunkId: string | null;
  readonly createdAt: Date | null;
  readonly updatedAt: Date | null;
  readonly raw: RawJson;
}

export function sipTrunkDestinationFromResource(resource: RawJson): SipTrunkDestination {
  const attributes = nested(resource, "attributes") ?? {};

  return Object.freeze({
    id: text(resource, "id") ?? "",
    host: text(attributes, "host"),
    port: integer(attributes, "port"),
    transport: text(attributes, "transport"),
    preference: integer(attributes, "preference"),
    enabled: boolean(attributes, "enabled"),
    sipTrunkId: relationshipId(resource, "sipTrunk"),
    createdAt: instant(attributes.createdAt),
    updatedAt: instant(attributes.updatedAt),
    raw: resource,
  });
}

export function sipTrunkDestinationPageFromDocument(document: RawJson): PageParts<SipTrunkDestination> {
  return pageOf(document, sipTrunkDestinationFromResource);
}

/** A phone MAC registered with a vendor's zero-touch redirect service. */
export interface ZtpDevice {
  readonly id: string;
  /** 12 lowercase hexadecimal characters. */
  readonly mac: string | null;
  /** `yealink`. */
  readonly vendor: string | null;
  readonly label: string | null;
  /** `pending`, `provisioning`, `active` or `failed`. */
  readonly state: ProvisioningState | null;
  /** While provisioning, the step reached; after a failure, the reason. */
  readonly stateDetail: string | null;
  readonly stateChangedAt: Date | null;
  readonly registeredAt: Date | null;
  readonly lastConnectedAt: Date | null;
  readonly lastIp: string | null;
  readonly observedAt: Date | null;
  /** `null` for now: the API does not send this relationship's id yet. Read it from `raw` when it does. */
  readonly customerId: string | null;
  readonly createdAt: Date | null;
  readonly updatedAt: Date | null;
  readonly raw: RawJson;
}

export function ztpDeviceFromResource(resource: RawJson): ZtpDevice {
  const attributes = nested(resource, "attributes") ?? {};

  return Object.freeze({
    id: text(resource, "id") ?? "",
    mac: text(attributes, "mac"),
    vendor: text(attributes, "vendor"),
    label: text(attributes, "label"),
    state: text(attributes, "state"),
    stateDetail: text(attributes, "stateDetail"),
    stateChangedAt: instant(attributes.stateChangedAt),
    registeredAt: instant(attributes.registeredAt),
    lastConnectedAt: instant(attributes.lastConnectedAt),
    lastIp: text(attributes, "lastIp"),
    observedAt: instant(attributes.observedAt),
    customerId: relationshipId(resource, "customer"),
    createdAt: instant(attributes.createdAt),
    updatedAt: instant(attributes.updatedAt),
    raw: resource,
  });
}

export function ztpDevicePageFromDocument(document: RawJson): PageParts<ZtpDevice> {
  return pageOf(document, ztpDeviceFromResource);
}

/** One request to turn text messaging on for a number. */
export interface MessagingEnablement {
  readonly id: string;
  readonly e164: string | null;
  /** `awaiting_signature`, `scheduled`, `submitted`, `completed` or `failed`. */
  readonly status: string | null;
  /** A 0-4 progress counter: the stage REACHED, kept after a failure. */
  readonly stage: number | null;
  /** `stage` as words to show a person. */
  readonly stageWord: string | null;
  readonly detail: string | null;
  readonly failedCause: string | null;
  readonly scheduledFor: Date | null;
  readonly submittedAt: Date | null;
  readonly completedAt: Date | null;
  readonly failedAt: Date | null;
  readonly retryAllowedAt: Date | null;
  /** `null` for now: the API does not send this relationship's id yet. Read it from `raw` when it does. */
  readonly phoneNumberId: string | null;
  /** `null` for now: the API does not send this relationship's id yet. Read it from `raw` when it does. */
  readonly portOrderId: string | null;
  readonly createdAt: Date | null;
  readonly raw: RawJson;
}

export function messagingEnablementFromResource(resource: RawJson): MessagingEnablement {
  const attributes = nested(resource, "attributes") ?? {};

  return Object.freeze({
    id: text(resource, "id") ?? "",
    e164: text(attributes, "e164"),
    status: text(attributes, "status"),
    stage: integer(attributes, "stage"),
    stageWord: text(attributes, "stageWord"),
    detail: text(attributes, "detail"),
    failedCause: text(attributes, "failedCause"),
    scheduledFor: instant(attributes.scheduledFor),
    submittedAt: instant(attributes.submittedAt),
    completedAt: instant(attributes.completedAt),
    failedAt: instant(attributes.failedAt),
    retryAllowedAt: instant(attributes.retryAllowedAt),
    phoneNumberId: relationshipId(resource, "phoneNumber"),
    portOrderId: relationshipId(resource, "portOrder"),
    createdAt: instant(attributes.createdAt),
    raw: resource,
  });
}

export function messagingEnablementPageFromDocument(document: RawJson): PageParts<MessagingEnablement> {
  return pageOf(document, messagingEnablementFromResource);
}

/** An order to host text messaging for a number whose calls stay elsewhere. */
export interface HostedMessagingOrder {
  readonly id: string;
  readonly e164: string | null;
  /** `claimed`, `awaiting_signature`, `submitted` or `failed`. */
  readonly status: string | null;
  /** `claimed` or `enabled`. */
  readonly mechanism: string | null;
  /** `null` for now: the API does not send this relationship's id yet. Read it from `raw` when it does. */
  readonly phoneNumberId: string | null;
  /** `null` for now: the API does not send this relationship's id yet. Read it from `raw` when it does. */
  readonly messagingEnablementId: string | null;
  /** `null` for now: the API does not send this relationship's id yet. Read it from `raw` when it does. */
  readonly customerId: string | null;
  readonly createdAt: Date | null;
  readonly raw: RawJson;
}

export function hostedMessagingOrderFromResource(resource: RawJson): HostedMessagingOrder {
  const attributes = nested(resource, "attributes") ?? {};

  return Object.freeze({
    id: text(resource, "id") ?? "",
    e164: text(attributes, "e164"),
    status: text(attributes, "status"),
    mechanism: text(attributes, "mechanism"),
    phoneNumberId: relationshipId(resource, "phoneNumber"),
    messagingEnablementId: relationshipId(resource, "messagingEnablement"),
    customerId: relationshipId(resource, "customer"),
    createdAt: instant(attributes.createdAt),
    raw: resource,
  });
}

export function hostedMessagingOrderPageFromDocument(document: RawJson): PageParts<HostedMessagingOrder> {
  return pageOf(document, hostedMessagingOrderFromResource);
}

/**
 * A request to move numbers to this platform from another provider. The
 * common members are named here; the documents, the signing link, the task
 * list and the per-number states are in `raw`.
 */
export interface PortOrder {
  readonly id: string;
  readonly label: string | null;
  readonly country: string | null;
  /**
   * `draft`, `awaiting_signature`, `awaiting_review`, `submitted`,
   * `foc_assigned`, `completed` or `failed`.
   */
  readonly status: string | null;
  /** The numbers being moved, in E.164. */
  readonly numbers: readonly string[] | null;
  readonly endUserName: string | null;
  readonly currentProvider: string | null;
  readonly portType: string | null;
  readonly requestedFocDate: string | null;
  readonly correctionsRequired: boolean | null;
  readonly correctionsNote: string | null;
  readonly createdAt: Date | null;
  readonly updatedAt: Date | null;
  readonly raw: RawJson;
}

export function portOrderFromResource(resource: RawJson): PortOrder {
  const attributes = nested(resource, "attributes") ?? {};

  return Object.freeze({
    id: text(resource, "id") ?? "",
    label: text(attributes, "label"),
    country: text(attributes, "country"),
    status: text(attributes, "status"),
    numbers: textList(attributes, "numbers"),
    endUserName: text(attributes, "endUserName"),
    currentProvider: text(attributes, "currentProvider"),
    portType: text(attributes, "portType"),
    requestedFocDate: text(attributes, "requestedFocDate"),
    correctionsRequired: boolean(attributes, "correctionsRequired"),
    correctionsNote: text(attributes, "correctionsNote"),
    createdAt: instant(attributes.createdAt),
    updatedAt: instant(attributes.updatedAt),
    raw: resource,
  });
}

export function portOrderPageFromDocument(document: RawJson): PageParts<PortOrder> {
  return pageOf(document, portOrderFromResource);
}

/** Your own account with the provider: its brand and support contacts. */
export interface Tenant {
  readonly id: string;
  readonly brandName: string | null;
  readonly legalName: string | null;
  readonly status: string | null;
  /** What onboarding still needs before this account may write. Empty when done. */
  readonly onboardingRequirements: readonly string[] | null;
  readonly brandColorPrimary: string | null;
  readonly brandColorAccent: string | null;
  readonly supportEmail: string | null;
  readonly supportPhone: string | null;
  readonly includedDomain: string | null;
  readonly createdAt: Date | null;
  readonly raw: RawJson;
}

export function tenantFromResource(resource: RawJson): Tenant {
  const attributes = nested(resource, "attributes") ?? {};

  return Object.freeze({
    id: text(resource, "id") ?? "",
    brandName: text(attributes, "brandName"),
    legalName: text(attributes, "legalName"),
    status: text(attributes, "status"),
    onboardingRequirements: textList(attributes, "onboardingRequirements"),
    brandColorPrimary: text(attributes, "brandColorPrimary"),
    brandColorAccent: text(attributes, "brandColorAccent"),
    supportEmail: text(attributes, "supportEmail"),
    supportPhone: text(attributes, "supportPhone"),
    includedDomain: text(attributes, "includedDomain"),
    createdAt: instant(attributes.createdAt),
    raw: resource,
  });
}

/**
 * A number inside a customer's phone system — the second of the two writes
 * that make a routed number ring (`phoneNumbers.route()` is the first).
 */
export interface PbxNumber {
  readonly id: string;
  /**
   * The number as the phone system spells it: the E.164 form without its
   * `+` (`13025550100`).
   */
  readonly number: string | null;
  /** `pending`, `provisioning`, `active` or `failed`. */
  readonly state: ProvisioningState | null;
  /** While provisioning, the step reached; after a failure, the reason. */
  readonly stateDetail: string | null;
  readonly stateChangedAt: Date | null;
  /** `null` for now: the API does not send this relationship's id yet. Read it from `raw` when it does. */
  readonly phoneNumberId: string | null;
  /** `null` for now: the API does not send this relationship's id yet. Read it from `raw` when it does. */
  readonly customerId: string | null;
  /**
   * Where the phone system sends a call to the number now, read from the
   * API's copy of the phone system. `null` while the number is not `active`,
   * while that copy does not hold the number yet, and when it cannot be read.
   */
  readonly destination: PbxNumberDestination | null;
  /** Text the phones show before the caller's name; `null` when there is none. */
  readonly callerIdPrefix: string | null;
  /** The phone system does not ring the destination before this date (`YYYY-MM-DD`). */
  readonly startDate: string | null;
  /** The phone system does not ring the destination after this date (`YYYY-MM-DD`). */
  readonly endDate: string | null;
  /**
   * Your last `update()` until the copy of the phone system shows it: its
   * `status` is `submitted`, `stalled` or `diverged`. `null` when the copy
   * shows your request, or there was none.
   */
  readonly destinationChange: PbxNumberDestinationChange | null;
  readonly createdAt: Date | null;
  readonly updatedAt: Date | null;
  readonly raw: RawJson;
}

/**
 * Where the phone system sends a call to a number. `type` selects the member
 * that names the target: `user` for `user`, `ai_agent`, `auto_attendant` and
 * `voicemail`; `queue` (and `announcement`) for `call_queue`; `bridge` for
 * `conference`; `number` for `forward`. `time_of_day` and `custom` are rules
 * of the phone system that this API reads but does not set.
 */
export interface PbxNumberDestination {
  readonly type: string | null;
  readonly user: string | null;
  readonly queue: string | null;
  readonly announcement: string | null;
  readonly bridge: string | null;
  /** For `forward`: E.164. */
  readonly number: string | null;
  /** The name of the user, queue, attendant, agent or bridge; `null` without `pbx-users:read`. */
  readonly name: string | null;
  /** `false` when the phone system no longer has the target: calls do not connect until a destination is set. */
  readonly exists: boolean | null;
  readonly raw: RawJson;
}

/** Your open `pbxNumbers.update()`, until the copy of the phone system shows it. */
export interface PbxNumberDestinationChange {
  /** `submitted`, `stalled` or `diverged`. */
  readonly status: string | null;
  readonly submittedAt: Date | null;
  /** The destination you sent, as you sent it; `null` when you sent none. */
  readonly destination: RawJson | null;
  readonly callerIdPrefix: string | null;
  readonly raw: RawJson;
}

function pbxNumberDestinationFrom(value: RawJson | null): PbxNumberDestination | null {
  if (value === null) {
    return null;
  }
  return Object.freeze({
    type: text(value, "type"),
    user: text(value, "user"),
    queue: text(value, "queue"),
    announcement: text(value, "announcement"),
    bridge: text(value, "bridge"),
    number: text(value, "number"),
    name: text(value, "name"),
    exists: boolean(value, "exists"),
    raw: value,
  });
}

function pbxNumberDestinationChangeFrom(value: RawJson | null): PbxNumberDestinationChange | null {
  if (value === null) {
    return null;
  }
  return Object.freeze({
    status: text(value, "status"),
    submittedAt: instant(value.submittedAt),
    destination: nested(value, "destination"),
    callerIdPrefix: text(value, "callerIdPrefix"),
    raw: value,
  });
}

export function pbxNumberFromResource(resource: RawJson): PbxNumber {
  const attributes = nested(resource, "attributes") ?? {};

  return Object.freeze({
    id: text(resource, "id") ?? "",
    number: text(attributes, "phoneSystemNumber"),
    state: text(attributes, "state"),
    stateDetail: text(attributes, "stateDetail"),
    stateChangedAt: instant(attributes.stateChangedAt),
    phoneNumberId: relationshipId(resource, "phoneNumber"),
    customerId: relationshipId(resource, "customer"),
    destination: pbxNumberDestinationFrom(nested(attributes, "destination")),
    callerIdPrefix: text(attributes, "callerIdPrefix"),
    startDate: text(attributes, "startDate"),
    endDate: text(attributes, "endDate"),
    destinationChange: pbxNumberDestinationChangeFrom(nested(attributes, "destinationChange")),
    createdAt: instant(attributes.createdAt),
    updatedAt: instant(attributes.updatedAt),
    raw: resource,
  });
}

export function pbxNumberPageFromDocument(document: RawJson): PageParts<PbxNumber> {
  return pageOf(document, pbxNumberFromResource);
}

// ---------------------------------------------------------------------------
// Verified caller IDs, BYOT trunks and outbound routes (0.30.0).
// ---------------------------------------------------------------------------

/**
 * A number one of your customers proved it may show as its caller ID — or
 * is still proving: `state` is `unverified` until a correct code was
 * entered, then `verified`, which has no expiry.
 *
 * The members about the OPEN CODE (`codeMethod`, `extension`, `codeSentAt`,
 * `codeExpiresAt`, `attemptsLeft`) are `null` when no code is open. The
 * phone-system members say whether the number is in the caller ID list of
 * the customer's phone system: `phoneSystemListState` is `pending`,
 * `provisioning`, `active` or `failed`, and `null` when no list entry is owed
 * (and for every caller ID while the phone-system list step is not live).
 * `inUse` and `subscriberCount` are `null` when the users of the phone system
 * could not be read.
 */
export interface VerifiedCallerId {
  /** Made from the customer and the number: the same id after a remove and an add. */
  readonly id: string;
  /** The number in E.164, with its `+`. */
  readonly e164: string | null;
  readonly label: string | null;
  /** `unverified` or `verified`. */
  readonly state: string | null;
  /** `call` or `text`: how the open code was sent. */
  readonly codeMethod: string | null;
  /** The keys the call of the open code pressed after it was answered. */
  readonly extension: string | null;
  readonly codeSentAt: Date | null;
  /** When the open code stops: 10 minutes after `codeSentAt`. */
  readonly codeExpiresAt: Date | null;
  /** The earliest time a new code can be sent to this number; `null` when one can be sent now. */
  readonly nextCodeAt: Date | null;
  /** The tries the open code has left, 0 to 5. */
  readonly attemptsLeft: number | null;
  readonly verifiedAt: Date | null;
  /** `call` or `text`: how the correct code was sent. */
  readonly verifiedMethod: string | null;
  readonly phoneSystemListState: string | null;
  /** Why `phoneSystemListState` is `failed`, in words. */
  readonly phoneSystemListReason: string | null;
  /** `true` while users of the phone system show this number: `delete()` refuses it then. */
  readonly inUse: boolean | null;
  readonly subscriberCount: number | null;
  /** The customer that may show the number. */
  readonly customerId: string | null;
  readonly createdAt: Date | null;
  readonly updatedAt: Date | null;
  /**
   * `true` when the API said this answer of `sendCode()` replays an earlier
   * request with the same `Idempotency-Key` (no second code was sent),
   * `false` for a fresh `sendCode()` answer, and `null` on every other read.
   */
  readonly idempotentReplay: boolean | null;
  readonly raw: RawJson;
}

export function verifiedCallerIdFromResource(
  resource: RawJson,
  options: { idempotentReplay?: boolean } = {},
): VerifiedCallerId {
  const attributes = nested(resource, "attributes") ?? {};

  return Object.freeze({
    id: text(resource, "id") ?? "",
    e164: text(attributes, "e164"),
    label: text(attributes, "label"),
    state: text(attributes, "state"),
    codeMethod: text(attributes, "codeMethod"),
    extension: text(attributes, "extension"),
    codeSentAt: instant(attributes.codeSentAt),
    codeExpiresAt: instant(attributes.codeExpiresAt),
    nextCodeAt: instant(attributes.nextCodeAt),
    attemptsLeft: integer(attributes, "attemptsLeft"),
    verifiedAt: instant(attributes.verifiedAt),
    verifiedMethod: text(attributes, "verifiedMethod"),
    phoneSystemListState: text(attributes, "phoneSystemListState"),
    phoneSystemListReason: text(attributes, "phoneSystemListReason"),
    inUse: boolean(attributes, "inUse"),
    subscriberCount: integer(attributes, "subscriberCount"),
    customerId: relationshipId(resource, "customer"),
    createdAt: instant(attributes.createdAt),
    updatedAt: instant(attributes.updatedAt),
    idempotentReplay: options.idempotentReplay ?? null,
    raw: resource,
  });
}

export function verifiedCallerIdPageFromDocument(document: RawJson): PageParts<VerifiedCallerId> {
  return pageOf(document, (resource) => verifiedCallerIdFromResource(resource));
}

/**
 * One user of a customer's phone system that shows a verified caller ID's
 * number — `verifiedCallerIds.subscribers()`. `id` is the same id
 * `pbx.subscribers.get()` takes.
 */
export interface CallerIdSubscriber {
  readonly id: string;
  /** The extension. */
  readonly user: string | null;
  readonly domain: string | null;
  readonly displayName: string | null;
  /** The number this user shows on outbound calls. */
  readonly callerIdNumber: string | null;
  /** `user`, `domain` for the domain template, and so on. */
  readonly kind: string | null;
  readonly raw: RawJson;
}

export function callerIdSubscriberFromResource(resource: RawJson): CallerIdSubscriber {
  const attributes = nested(resource, "attributes") ?? {};

  return Object.freeze({
    id: text(resource, "id") ?? "",
    user: text(attributes, "user"),
    domain: text(attributes, "domain"),
    displayName: text(attributes, "displayName"),
    callerIdNumber: text(attributes, "callerIdNumber"),
    kind: text(attributes, "kind"),
    raw: resource,
  });
}

export function callerIdSubscriberPageFromDocument(document: RawJson): PageParts<CallerIdSubscriber> {
  return pageOf(document, callerIdSubscriberFromResource);
}

/** One of a BYOT trunk's own addresses: give both to your carrier. */
export interface ByotTrunkAddress {
  /** `us-east` or `us-west`. */
  readonly region: string | null;
  /** An IPv4 address. */
  readonly address: string | null;
  readonly raw: RawJson;
}

/** One host of your carrier on an outbound BYOT trunk, tried in list order. */
export interface ByotTrunkPeer {
  /** A DNS name or an IPv4 address. */
  readonly host: string | null;
  readonly port: number | null;
  readonly raw: RawJson;
}

/**
 * A BYOT ("bring your own trunk") trunk: a SIP trunk between this platform
 * and YOUR carrier. An `outbound` trunk takes your customers' calls to your
 * carrier's `peers`; an `inbound` trunk takes calls from your carrier's
 * `sources`. A trunk with `dedicatedAddresses` has two addresses of its
 * own, one in each region (`addresses`); any other uses the shared addresses
 * of its direction (`addresses` is `null`).
 *
 * The password is never read back: `hasPassword` says whether one is set.
 * `peers`, `username`, `relayHeaders` and `staticHeaders` belong to an
 * outbound trunk, `sources` to an inbound one; the other direction reads
 * them empty (`[]`, `{}`) or `null`.
 */
export interface ByotTrunk {
  readonly id: string;
  readonly name: string | null;
  /** `outbound` or `inbound`. It never changes. */
  readonly direction: string | null;
  /** Our name for the trunk on the wire: `r-` and 10 characters. */
  readonly label: string | null;
  /**
   * The trunk's host name. Inbound: your carrier sends calls to it.
   * Outbound: the host of the From and P-Asserted-Identity headers of the
   * trunk's calls.
   */
  readonly hostname: string | null;
  /** `true`: the trunk has its own two addresses. `false`: it uses the shared ones. It never changes. */
  readonly dedicatedAddresses: boolean | null;
  /** The trunk's one SIP transport: `udp`, `tcp` or `tls`. */
  readonly transport: string | null;
  /** Outbound TLS trunks only: `true` when the check of your carrier's certificate is off. */
  readonly skipCertificateCheck: boolean | null;
  /** The trunk's own two addresses, one in each region. `null` on the shared addresses. */
  readonly addresses: readonly ByotTrunkAddress[] | null;
  readonly peers: readonly ByotTrunkPeer[] | null;
  /** The IPv4 addresses and ranges an inbound trunk takes calls from, as `a.b.c.d/nn`. */
  readonly sources: readonly string[] | null;
  /** `+e164`, `e164` or `nanp10`. */
  readonly calledNumberFormat: string | null;
  /** `+e164`, `e164` or `nanp10`. */
  readonly callingNumberFormat: string | null;
  readonly username: string | null;
  readonly hasPassword: boolean | null;
  /** The `X-` header names (or patterns) that pass from your customers' calls to the trunk. */
  readonly relayHeaders: readonly string[] | null;
  /** The headers added to every call to the trunk, name to value. */
  readonly staticHeaders: Readonly<Record<string, string>> | null;
  /**
   * An inactive outbound trunk is skipped in every route; an inactive
   * inbound trunk takes no call. It keeps its addresses.
   */
  readonly active: boolean | null;
  readonly createdAt: Date | null;
  readonly updatedAt: Date | null;
  readonly raw: RawJson;
}

export function byotTrunkFromResource(resource: RawJson): ByotTrunk {
  const attributes = nested(resource, "attributes") ?? {};
  const headers = nested(attributes, "staticHeaders");

  return Object.freeze({
    id: text(resource, "id") ?? "",
    name: text(attributes, "name"),
    direction: text(attributes, "direction"),
    label: text(attributes, "label"),
    hostname: text(attributes, "hostname"),
    dedicatedAddresses: boolean(attributes, "dedicatedAddresses"),
    transport: text(attributes, "transport"),
    skipCertificateCheck: boolean(attributes, "skipCertificateCheck"),
    addresses: recordList(attributes, "addresses", (item) =>
      Object.freeze({ region: text(item, "region"), address: text(item, "address"), raw: item }),
    ),
    peers: recordList(attributes, "peers", (item) =>
      Object.freeze({
        host: text(item, "host"),
        port: integer(item, "port"),
        raw: item,
      }),
    ),
    sources: textList(attributes, "sources"),
    calledNumberFormat: text(attributes, "calledNumberFormat"),
    callingNumberFormat: text(attributes, "callingNumberFormat"),
    username: text(attributes, "username"),
    hasPassword: boolean(attributes, "hasPassword"),
    relayHeaders: textList(attributes, "relayHeaders"),
    staticHeaders:
      headers === null
        ? null
        : Object.freeze(
            Object.fromEntries(
              Object.entries(headers).filter((entry): entry is [string, string] => typeof entry[1] === "string"),
            ),
          ),
    active: boolean(attributes, "active"),
    createdAt: instant(attributes.createdAt),
    updatedAt: instant(attributes.updatedAt),
    raw: resource,
  });
}

export function byotTrunkPageFromDocument(document: RawJson): PageParts<ByotTrunk> {
  return pageOf(document, byotTrunkFromResource);
}

/**
 * One outbound route: the calls to numbers that start with `prefix` try
 * `entries` in order. The route with an EMPTY `prefix` is the default
 * route, for every number no longer prefix matches.
 *
 * Each entry is the id of one of your outbound BYOT trunks, or the API's
 * name for your provider's own termination.
 */
export interface OutboundRoute {
  readonly id: string;
  /** Digits, country code first, no `+`. Empty for the default route. */
  readonly prefix: string | null;
  readonly entries: readonly string[] | null;
  readonly note: string | null;
  readonly createdAt: Date | null;
  readonly updatedAt: Date | null;
  readonly raw: RawJson;
}

export function outboundRouteFromResource(resource: RawJson): OutboundRoute {
  const attributes = nested(resource, "attributes") ?? {};

  return Object.freeze({
    id: text(resource, "id") ?? "",
    prefix: text(attributes, "prefix"),
    entries: textList(attributes, "entries"),
    note: text(attributes, "note"),
    createdAt: instant(attributes.createdAt),
    updatedAt: instant(attributes.updatedAt),
    raw: resource,
  });
}

export function outboundRoutePageFromDocument(document: RawJson): PageParts<OutboundRoute> {
  return pageOf(document, outboundRouteFromResource);
}

/** What `outboundRoutes.replace()` changed. Read the routes again with `list()`. */
export interface OutboundRouteReplaceResult {
  readonly created: number | null;
  readonly changed: number | null;
  readonly deleted: number | null;
  readonly unchanged: number | null;
  readonly raw: RawJson;
}

export function outboundRouteReplaceResultFromDocument(document: RawJson): OutboundRouteReplaceResult {
  const meta = nested(document, "meta") ?? {};

  return Object.freeze({
    created: integer(meta, "created"),
    changed: integer(meta, "changed"),
    deleted: integer(meta, "deleted"),
    unchanged: integer(meta, "unchanged"),
    raw: document,
  });
}

/** One entry of the route a number takes, as `outboundRoutes.check()` reads it. */
export interface OutboundRouteCheckEntry {
  /**
   * `trunk` for one of your outbound BYOT trunks; any other value is the
   * API's name for your provider's own termination.
   */
  readonly kind: string | null;
  /** The trunk's id, for a `trunk` entry; `null` otherwise. */
  readonly trunkId: string | null;
  readonly name: string | null;
  /** Whether a call tries this entry now. */
  readonly active: boolean | null;
  readonly raw: RawJson;
}

/**
 * The route a call to `number` takes now: the longest prefix of the number
 * whose route has an entry the platform can use, then the default route.
 * `prefix` is `null` when no route matches: the call then goes to your
 * provider's own termination.
 */
export interface OutboundRouteCheck {
  /** The number's digits. */
  readonly id: string;
  readonly number: string | null;
  readonly prefix: string | null;
  readonly entries: readonly OutboundRouteCheckEntry[] | null;
  readonly raw: RawJson;
}

export function outboundRouteCheckFromResource(resource: RawJson): OutboundRouteCheck {
  const attributes = nested(resource, "attributes") ?? {};

  return Object.freeze({
    id: text(resource, "id") ?? "",
    number: text(attributes, "number"),
    prefix: text(attributes, "prefix"),
    entries: recordList(attributes, "entries", (item) =>
      Object.freeze({
        kind: text(item, "kind"),
        trunkId: text(item, "trunk"),
        name: text(item, "name"),
        active: boolean(item, "active"),
        raw: item,
      }),
    ),
    raw: resource,
  });
}

/**
 * Where your 911 and 933 calls go: up to 4 entries, tried in order. Each is
 * the id of one of your active outbound BYOT trunks, or the API's name for
 * your provider's own emergency carrier. `callerFormat` is how a trunk entry
 * sends the caller: `e164` (`+16295550100`) or `digits` (`16295550100`).
 */
export interface EmergencyRoute {
  readonly id: string;
  readonly entries: readonly string[] | null;
  readonly callerFormat: string | null;
  readonly createdAt: Date | null;
  readonly updatedAt: Date | null;
  readonly raw: RawJson;
}

export function emergencyRouteFromResource(resource: RawJson): EmergencyRoute {
  const attributes = nested(resource, "attributes") ?? {};

  return Object.freeze({
    id: text(resource, "id") ?? "",
    entries: textList(attributes, "entries"),
    callerFormat: text(attributes, "callerFormat"),
    createdAt: instant(attributes.createdAt),
    updatedAt: instant(attributes.updatedAt),
    raw: resource,
  });
}

/**
 * A list of objects off one attribute, each built by `read`, or null.
 *
 * Null for an absent member and for an explicit `null`, like `textList()`;
 * an item that is not an object is dropped rather than passed on.
 */
function recordList<T>(source: RawJson, key: string, read: (item: RawJson) => T): readonly T[] | null {
  const value = source[key];
  if (!Array.isArray(value)) {
    return null;
  }
  return Object.freeze(value.filter(isRecord).map(read));
}

// ---------------------------------------------------------------------------
// Microsoft Teams calling: connections, Teams PBX users, Teams trunks and
// their users (0.30.0).
// ---------------------------------------------------------------------------

/**
 * One customer's Microsoft Teams connection — `teamsConnections`. A customer
 * has at most one: its `id` is made from the customer.
 *
 * `status` walks `setting_up` → `waiting_for_admin` (send the consent link) →
 * `granting_consent` (the admin signed in; `consentsGranted` counts to 4) →
 * `setting_up_routing` → `ready`. `failed` means a step stopped, and
 * `failureReason` says which in one sentence; `removing` means Teams calling
 * is being turned off. The `link` members are `null` until a consent link was
 * sent.
 */
export interface TeamsConnection {
  readonly id: string;
  readonly status: string | null;
  /** How many of the four Microsoft permissions the admin approved, 0 to 4. */
  readonly consentsGranted: number | null;
  /** Where the last consent link went. */
  readonly adminEmail: string | null;
  readonly linkSentAt: Date | null;
  /** When the last consent link stops: 7 days after `linkSentAt`. */
  readonly linkExpiresAt: Date | null;
  /** One sentence when `status` is `failed`; `null` otherwise. */
  readonly failureReason: string | null;
  readonly customerId: string | null;
  readonly createdAt: Date | null;
  readonly updatedAt: Date | null;
  /**
   * `true` when the API said this answer of `sendConsentLink()` replays an
   * earlier request with the same `Idempotency-Key` (no second email was
   * sent), `false` for a fresh `sendConsentLink()` answer, and `null` on
   * every other read.
   */
  readonly idempotentReplay: boolean | null;
  readonly raw: RawJson;
}

export function teamsConnectionFromResource(
  resource: RawJson,
  options: { idempotentReplay?: boolean } = {},
): TeamsConnection {
  const attributes = nested(resource, "attributes") ?? {};

  return Object.freeze({
    id: text(resource, "id") ?? "",
    status: text(attributes, "status"),
    consentsGranted: integer(attributes, "consentsGranted"),
    adminEmail: text(attributes, "adminEmail"),
    linkSentAt: instant(attributes.linkSentAt),
    linkExpiresAt: instant(attributes.linkExpiresAt),
    failureReason: text(attributes, "failureReason"),
    customerId: relationshipId(resource, "customer"),
    createdAt: instant(attributes.createdAt),
    updatedAt: instant(attributes.updatedAt),
    idempotentReplay: options.idempotentReplay ?? null,
    raw: resource,
  });
}

export function teamsConnectionPageFromDocument(document: RawJson): PageParts<TeamsConnection> {
  return pageOf(document, (resource) => teamsConnectionFromResource(resource));
}

/**
 * A Teams user connected to an extension of the customer's phone system —
 * `teamsPbxUsers`. Teams becomes one more phone on the extension.
 *
 * `status` is `setting_up`, `ready` (Teams rings on the extension), `failed`
 * (support starts it again) or `removing`. `number` is the extension's direct
 * number, or the main number of the phone system with `numberExtension`
 * dialled after it (`null` for a direct number).
 */
export interface TeamsPbxUser {
  readonly id: string;
  /** The Teams user's sign-in name. */
  readonly teamsUser: string | null;
  /** The extension of the customer's phone system. */
  readonly extension: string | null;
  /** E.164. */
  readonly number: string | null;
  readonly numberExtension: string | null;
  readonly status: string | null;
  /** When it first became `ready`; `null` before. */
  readonly readyAt: Date | null;
  readonly teamsConnectionId: string | null;
  readonly createdAt: Date | null;
  readonly updatedAt: Date | null;
  readonly raw: RawJson;
}

export function teamsPbxUserFromResource(resource: RawJson): TeamsPbxUser {
  const attributes = nested(resource, "attributes") ?? {};

  return Object.freeze({
    id: text(resource, "id") ?? "",
    teamsUser: text(attributes, "teamsUser"),
    extension: text(attributes, "extension"),
    number: text(attributes, "number"),
    numberExtension: text(attributes, "numberExtension"),
    status: text(attributes, "status"),
    readyAt: instant(attributes.readyAt),
    teamsConnectionId: relationshipId(resource, "teamsConnection"),
    createdAt: instant(attributes.createdAt),
    updatedAt: instant(attributes.updatedAt),
    raw: resource,
  });
}

export function teamsPbxUserPageFromDocument(document: RawJson): PageParts<TeamsPbxUser> {
  return pageOf(document, teamsPbxUserFromResource);
}

/**
 * A Teams trunk — `teamsTrunks`: it sends a customer's numbers straight to
 * Microsoft Teams, with no phone system. It is also a SIP trunk
 * (`sipTrunkId`), read only on `sipTrunks` with `managedBy` `teams`.
 *
 * `status` is `setting_up`, `ready` (add its Teams users), `failed` or
 * `removing`. `emergencyNumber` is the number every 911 and 933 call of the
 * trunk shows (E.164, one of the customer's numbers with an E911 address), or
 * `null`: the caller ID of each call.
 */
export interface TeamsTrunk {
  readonly id: string;
  /** Your name for the trunk. */
  readonly name: string | null;
  /** The trunk's hostname, which the API made. */
  readonly hostname: string | null;
  readonly emergencyNumber: string | null;
  readonly status: string | null;
  readonly teamsConnectionId: string | null;
  readonly sipTrunkId: string | null;
  readonly createdAt: Date | null;
  readonly updatedAt: Date | null;
  readonly raw: RawJson;
}

export function teamsTrunkFromResource(resource: RawJson): TeamsTrunk {
  const attributes = nested(resource, "attributes") ?? {};

  return Object.freeze({
    id: text(resource, "id") ?? "",
    name: text(attributes, "name"),
    hostname: text(attributes, "hostname"),
    emergencyNumber: text(attributes, "emergencyNumber"),
    status: text(attributes, "status"),
    teamsConnectionId: relationshipId(resource, "teamsConnection"),
    sipTrunkId: relationshipId(resource, "sipTrunk"),
    createdAt: instant(attributes.createdAt),
    updatedAt: instant(attributes.updatedAt),
    raw: resource,
  });
}

export function teamsTrunkPageFromDocument(document: RawJson): PageParts<TeamsTrunk> {
  return pageOf(document, teamsTrunkFromResource);
}

/**
 * A Teams user or a resource account on a Teams trunk — `teamsTrunkUsers`.
 * Calls to `defaultNumber` and `forwardedNumbers` go straight to it in Teams.
 *
 * `kind` is `person`, `auto_attendant` or `call_queue` (the last two are
 * your label for a resource account). `status` is `setting_up`, `ready`,
 * `failed` or `removing`. Its monthly fee runs from `readyAt` until its
 * removal is done.
 */
export interface TeamsTrunkUser {
  readonly id: string;
  /** The Teams user's or resource account's sign-in name. */
  readonly teamsUser: string | null;
  readonly kind: string | null;
  /** The number that rings it, E.164. */
  readonly defaultNumber: string | null;
  /** More numbers that ring it, E.164. */
  readonly forwardedNumbers: readonly string[] | null;
  readonly status: string | null;
  /** When it first became `ready`; `null` before. */
  readonly readyAt: Date | null;
  readonly teamsTrunkId: string | null;
  readonly createdAt: Date | null;
  readonly updatedAt: Date | null;
  readonly raw: RawJson;
}

export function teamsTrunkUserFromResource(resource: RawJson): TeamsTrunkUser {
  const attributes = nested(resource, "attributes") ?? {};

  return Object.freeze({
    id: text(resource, "id") ?? "",
    teamsUser: text(attributes, "teamsUser"),
    kind: text(attributes, "kind"),
    defaultNumber: text(attributes, "defaultNumber"),
    forwardedNumbers: textList(attributes, "forwardedNumbers"),
    status: text(attributes, "status"),
    readyAt: instant(attributes.readyAt),
    teamsTrunkId: relationshipId(resource, "teamsTrunk"),
    createdAt: instant(attributes.createdAt),
    updatedAt: instant(attributes.updatedAt),
    raw: resource,
  });
}

export function teamsTrunkUserPageFromDocument(document: RawJson): PageParts<TeamsTrunkUser> {
  return pageOf(document, teamsTrunkUserFromResource);
}
