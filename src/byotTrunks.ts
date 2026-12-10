/**
 * BYOT ("bring your own trunk") trunks: SIP trunks between this platform and
 * YOUR carrier, for your whole account. An `outbound` trunk takes your
 * customers' calls to your carrier; an `inbound` trunk takes your carrier's
 * calls in. `client.outboundRoutes` says which calls go to which outbound
 * trunk.
 *
 *     const trunk = await client.byotTrunks.create({
 *       name: "Example carrier",
 *       direction: "outbound",
 *       peers: [{ host: "sip.carrier.example", transport: "tcp" }],
 *     });
 *     trunk.addresses; // the trunk's own two addresses: give both to your carrier
 *
 * -- A CREATE CHARGES, AND CARRIES A KEY ------------------------------------
 * A trunk has a monthly charge, which starts when it is made. The API
 * REQUIRES an `Idempotency-Key` on a create; this client makes one per call
 * when you pass none and sends the same key on every retry, so a resend
 * after no answer or a 5xx makes no second trunk. Pass your own
 * `idempotencyKey` to retry a create whose answer you never saw.
 *
 * -- WHAT IS REFUSED ---------------------------------------------------------
 * `direction` never changes. `peers`, `username`, `password` and the two
 * header lists are for an outbound trunk, `sources` for an inbound one: a
 * member of the other direction is an `UnprocessableEntityError`, as is a
 * peer or source in a private range, a source wider than `/24`, or a
 * password with no username (`source.pointer` names the member). Your 21st
 * trunk is refused (`byot_trunk_limit_reached`). A `ConflictError` names
 * what clashes in its `code`: `byot_addresses_exhausted` (no address free;
 * nothing was made or charged), `byot_trunk_in_route` (a route names the
 * trunk; `errors[0].meta.routes` counts them) or
 * `byot_trunk_in_emergency_route`. A trunk that support manages refuses a
 * change or a delete with a `PermissionDeniedError`
 * (`byot_trunk_staff_managed`).
 *
 * A reseller credential only: a credential issued for one customer gets 403.
 * Needs `byot-trunks:read` to read and `byot-trunks:write` to change.
 */
import type { components } from "./_generated/schema.js";
import { JSONAPI_MEDIA_TYPE, type RequestOptions, type Ringivo, callOptions, transportOf } from "./client.js";
import { type ByotTrunk, type RawJson, byotTrunkFromResource, byotTrunkPageFromDocument, isRecord } from "./models.js";
import { type PagePromise, paginate } from "./pagination.js";
import { pathSegment } from "./pathSegment.js";

type CreateRequest = components["schemas"]["ByotTrunkCreateRequest"];
type UpdateRequest = components["schemas"]["ByotTrunkUpdateRequest"];

/** How a number is written on the wire: `+e164` (`+17014339304`), `e164` (`17014339304`) or `nanp10` (`7014339304`). */
export type NumberFormat = "+e164" | "e164" | "nanp10";

/** One host of your carrier, as a create or an update takes it. */
export interface ByotTrunkPeerSettings {
  /** A DNS name or an IPv4 address. A name must resolve, and each of its addresses is checked. */
  host: string;
  /** 1 to 65535. With no port and no transport, the name is resolved as SIP does (SRV, then A). */
  port?: number;
  transport?: "udp" | "tcp";
}

/** What `byotTrunks.list()` accepts. */
export interface ListByotTrunksOptions {
  /** Only outbound, or only inbound, trunks. */
  direction?: "outbound" | "inbound";
  /** Start after this cursor: a page's `nextCursor`. Cannot be combined with `before`. */
  after?: string;
  /** Read the rows that arrived since a cursor you hold. One page; cannot be combined with `after`. */
  before?: string;
  /** Rows per page. The default is 25 and the ceiling is 100. */
  pageSize?: number;
}

/**
 * The settings a trunk takes. Every member is optional on an update, which
 * sends only the members you pass; `null` clears a nullable one.
 */
export interface ByotTrunkSettings {
  /** 1 to 80 characters. */
  name?: string;
  /** Outbound only, 1 to 8 hosts, tried in order. On an update the list replaces the stored one. */
  peers?: ByotTrunkPeerSettings[];
  /**
   * Inbound only, 1 to 16 IPv4 addresses or ranges (`/24` to `/32`) your
   * carrier sends calls from. On an update the list replaces the stored one.
   */
  sources?: string[];
  calledNumberFormat?: NumberFormat;
  callingNumberFormat?: NumberFormat;
  /** Outbound only. Sent only when your carrier asks. `null` removes it and the password. */
  username?: string | null;
  /** Outbound only, 8 to 128 characters, never read back. Needs a username. `null` removes it. */
  password?: string | null;
  /**
   * Outbound only: up to 5 `X-` header names, or patterns with one `*`,
   * that pass from your customers' calls to the trunk. A name your provider
   * reserves for itself is refused.
   */
  relayHeaders?: string[];
  /**
   * Outbound only: up to 5 headers added to every call to the trunk, name to
   * value. A value may hold `{Header-Name}`, which copies that header from
   * the call.
   */
  staticHeaders?: Record<string, string>;
  /** An inactive trunk is skipped in every route, and keeps its addresses and its charge. */
  active?: boolean;
}

/** What `byotTrunks.create()` accepts. */
export interface CreateByotTrunkOptions extends ByotTrunkSettings {
  name: string;
  /** `outbound` needs `peers`; `inbound` needs `sources`. It never changes. */
  direction: "outbound" | "inbound";
  /**
   * Your key for this create, sent as the `Idempotency-Key` header: 1 to 255
   * printable ASCII characters. **A fresh UUID is made when you pass none.**
   * Reuse your own to retry a create whose answer you never saw: the API
   * answers the first create again and makes no second trunk.
   */
  idempotencyKey?: string;
}

/** The `client.byotTrunks` namespace. */
export class ByotTrunks {
  constructor(private readonly client: Ringivo) {}

  /** One page of your trunks, newest first. Needs `byot-trunks:read`. */
  list(options: ListByotTrunksOptions = {}, requestOptions?: RequestOptions): PagePromise<ByotTrunk> {
    return paginate(
      async (after) => {
        const { data } = await transportOf(this.client)["/v1/byot-trunks"].GET({
          ...callOptions(this.client, requestOptions),
          params: {
            query: {
              "page[after]": after,
              "page[before]": options.before,
              "page[size]": options.pageSize,
              "filter[direction]": options.direction,
            },
          },
        });
        return byotTrunkPageFromDocument(isRecord(data) ? data : {});
      },
      { after: options.after, backward: options.before !== undefined },
    );
  }

  /** Read one trunk. Needs `byot-trunks:read`. */
  async get(byotTrunkId: string, requestOptions?: RequestOptions): Promise<ByotTrunk> {
    const { data } = await transportOf(this.client)["/v1/byot-trunks/{byotTrunk}"].GET({
      ...callOptions(this.client, requestOptions),
      params: { path: { byotTrunk: trunkId(byotTrunkId) } },
    });
    return byotTrunkFromResource(dataObject(data));
  }

  /**
   * Make a trunk, with two addresses of its own, one in each region. Its
   * monthly charge starts now. Sends an `Idempotency-Key` (yours, or a fresh
   * UUID) and the same one on every retry.
   *
   * A password that cannot be stored now is a 503
   * `byot_trunk_passwords_unavailable`: nothing was made; save the trunk
   * without a password, or contact your provider.
   *
   * Needs `byot-trunks:write`.
   */
  async create(options: CreateByotTrunkOptions, requestOptions?: RequestOptions): Promise<ByotTrunk> {
    // `active` IS ALWAYS SENT. The spec gives it `default: true`, which
    // openapi-typescript renders as a NON-optional member, so spelling the
    // spec's own default is the reading that needs no cast, and it says the
    // same thing to the server as leaving it out.
    const body: CreateRequest = {
      data: {
        type: "byot-trunks",
        attributes: {
          ...trunkAttributes(options),
          name: options.name,
          direction: options.direction,
          active: options.active ?? true,
        },
      },
    };
    const { data } = await transportOf(this.client)["/v1/byot-trunks"].POST({
      ...callOptions(this.client, requestOptions),
      headers: { "Content-Type": JSONAPI_MEDIA_TYPE },
      // MADE HERE, ONCE PER CALL: every retry sends the same key, so the API
      // answers the first create again rather than making (and charging) a
      // second trunk.
      params: { header: { "Idempotency-Key": options.idempotencyKey ?? globalThis.crypto.randomUUID() } },
      body,
    });
    return byotTrunkFromResource(dataObject(data));
  }

  /**
   * Change a trunk. A SPARSE PATCH: only the members you pass are sent. A
   * list you pass replaces the stored one. `password: null` removes the
   * password, `username: null` removes both. `active: false` is a
   * `ConflictError` `byot_trunk_in_emergency_route` while your emergency
   * route names the trunk.
   *
   * @throws Error when no member was named.
   *
   * Needs `byot-trunks:write`.
   */
  async update(byotTrunkId: string, options: ByotTrunkSettings, requestOptions?: RequestOptions): Promise<ByotTrunk> {
    const id = trunkId(byotTrunkId);
    const attributes = trunkAttributes(options);
    if (Object.keys(attributes).length === 0) {
      throw new Error("update() needs at least one field to change on a BYOT trunk.");
    }
    const body: UpdateRequest = { data: { type: "byot-trunks", id, attributes } };
    const { data } = await transportOf(this.client)["/v1/byot-trunks/{byotTrunk}"].PATCH({
      ...callOptions(this.client, requestOptions, true),
      headers: { "Content-Type": JSONAPI_MEDIA_TYPE },
      params: { path: { byotTrunk: id } },
      body,
    });
    return byotTrunkFromResource(dataObject(data));
  }

  /**
   * Delete a trunk. It stops sending calls at once, its monthly charge ends,
   * and its addresses go back to the pool. A `ConflictError` while a route
   * (`byot_trunk_in_route`) or your emergency route
   * (`byot_trunk_in_emergency_route`) names it: change those first.
   *
   * Needs `byot-trunks:write`.
   */
  async delete(byotTrunkId: string, requestOptions?: RequestOptions): Promise<void> {
    await transportOf(this.client)["/v1/byot-trunks/{byotTrunk}"].DELETE({
      ...callOptions(this.client, requestOptions),
      params: { path: { byotTrunk: trunkId(byotTrunkId) } },
    });
  }
}

type Writable = NonNullable<UpdateRequest["data"]["attributes"]>;

/** The members the caller named, `null` kept and `undefined` dropped; lists and maps copied. */
function trunkAttributes(options: ByotTrunkSettings): Writable {
  const attributes: Writable = {};
  if (options.name !== undefined) {
    attributes.name = options.name;
  }
  if (options.calledNumberFormat !== undefined) {
    attributes.calledNumberFormat = options.calledNumberFormat;
  }
  if (options.callingNumberFormat !== undefined) {
    attributes.callingNumberFormat = options.callingNumberFormat;
  }
  if (options.username !== undefined) {
    attributes.username = options.username;
  }
  if (options.password !== undefined) {
    attributes.password = options.password;
  }
  if (options.active !== undefined) {
    attributes.active = options.active;
  }
  if (options.peers !== undefined) {
    attributes.peers = options.peers.map((peer) => ({
      host: peer.host,
      ...(peer.port !== undefined ? { port: peer.port } : {}),
      ...(peer.transport !== undefined ? { transport: peer.transport } : {}),
    }));
  }
  if (options.sources !== undefined) {
    attributes.sources = [...options.sources];
  }
  if (options.relayHeaders !== undefined) {
    attributes.relayHeaders = [...options.relayHeaders];
  }
  if (options.staticHeaders !== undefined) {
    attributes.staticHeaders = { ...options.staticHeaders };
  }
  return attributes;
}

function trunkId(value: string): string {
  return pathSegment(value, "a BYOT trunk id is required");
}

function dataObject(payload: unknown): RawJson {
  if (!isRecord(payload)) {
    return {};
  }
  const data = payload.data;
  return isRecord(data) ? data : {};
}
