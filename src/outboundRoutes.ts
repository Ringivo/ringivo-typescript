/**
 * Outbound routes: which of your outbound BYOT trunks your customers' calls
 * try, by the prefix of the number called, and your emergency route for 911
 * and 933.
 *
 *     await client.outboundRoutes.create({ prefix: "1629", entries: [trunk.id] });
 *     const check = await client.outboundRoutes.check("+16292589668");
 *     check.prefix; // "1629": the route this number takes now
 *
 * -- A ROUTE IS A PREFIX AND AN ORDERED LIST OF ENTRIES -----------------------
 * A call takes the route with the LONGEST prefix of the number that has an
 * entry the platform can use, then the default route (the empty prefix), and
 * tries that route's 1 to 4 entries in order. An entry is the id of one of
 * your outbound BYOT trunks, or the API's name for your provider's own
 * termination, spelled as your provider's API reference spells it. With no
 * route, a call goes to your provider's own termination. `911`, `933` and the
 * N11 codes never take a route: they take the emergency route.
 *
 * -- THE EMERGENCY ROUTE ----------------------------------------------------
 * `getEmergencyRoute()`, `setEmergencyRoute()` and `deleteEmergencyRoute()`
 * read, set and remove the one route of your 911 and 933 calls: up to 4
 * entries, each an ACTIVE outbound trunk of yours or your provider's own
 * emergency carrier, by the API's name for it. With none, those calls go to
 * your provider's emergency carrier. A trunk the emergency route names can
 * be neither deleted nor made inactive.
 *
 * -- WHAT IS RESENT --------------------------------------------------------
 * `create()` carries an `Idempotency-Key`, which the API requires: yours, or
 * a fresh UUID per call, the same on every retry. `replace()` and
 * `setEmergencyRoute()` are PUTs of a whole state and `check()` changes
 * nothing, so all three are resent on a transient failure, like the reads,
 * the PATCH and the DELETEs.
 *
 * A reseller credential only: a credential issued for one customer gets 403.
 * Needs `outbound-routes:read` to read and check, `outbound-routes:write` to
 * change.
 */
import type { components } from "./_generated/schema.js";
import { JSONAPI_MEDIA_TYPE, type RequestOptions, type Ringivo, callOptions, transportOf } from "./client.js";
import {
  type EmergencyRoute,
  type OutboundRoute,
  type OutboundRouteCheck,
  type OutboundRouteReplaceResult,
  type RawJson,
  emergencyRouteFromResource,
  isRecord,
  outboundRouteCheckFromResource,
  outboundRouteFromResource,
  outboundRoutePageFromDocument,
  outboundRouteReplaceResultFromDocument,
} from "./models.js";
import { type PagePromise, paginate } from "./pagination.js";
import { pathSegment } from "./pathSegment.js";

type CreateRequest = components["schemas"]["OutboundRouteCreateRequest"];
type UpdateRequest = components["schemas"]["OutboundRouteUpdateRequest"];
type ReplaceRequest = components["schemas"]["OutboundRouteReplaceRequest"];
type CheckRequest = components["schemas"]["RouteCheckRequest"];
type EmergencyRequest = components["schemas"]["EmergencyRouteRequest"];

/** What `outboundRoutes.list()` accepts. */
export interface ListOutboundRoutesOptions {
  /** The route with exactly this prefix; `""` finds the default route. */
  prefix?: string;
  /** The routes that name this outbound trunk. */
  trunk?: string;
  /** Start after this cursor: a page's `nextCursor`. Cannot be combined with `before`. */
  after?: string;
  /** Read the rows that arrived since a cursor you hold. One page; cannot be combined with `after`. */
  before?: string;
  /** Rows per page. The default is 25 and the ceiling is 100. */
  pageSize?: number;
}

/** One route, as `create()` and `replace()` take it. */
export interface OutboundRouteSettings {
  /**
   * Digits, country code first, no `+`: empty (`""`, the default route) or 1
   * to 15 digits starting 1 to 9. Not `911`, `933` or an N11 code.
   * `replace()` takes no empty prefix: the default route is not replaced.
   */
  prefix: string;
  /**
   * 1 to 4 entries, tried in order, none twice: the id of one of your
   * outbound trunks, or the API's name for your provider's own termination.
   */
  entries: string[];
  /**
   * Your note, up to 200 characters, or `null` for none. Left out of a
   * `replace()`, the stored note is kept.
   */
  note?: string | null;
}

/** What `outboundRoutes.create()` accepts. */
export interface CreateOutboundRouteOptions extends OutboundRouteSettings {
  /**
   * Your key for this create, sent as the `Idempotency-Key` header: 1 to 255
   * printable ASCII characters. **A fresh UUID is made when you pass none.**
   */
  idempotencyKey?: string;
}

/** What `outboundRoutes.update()` accepts — a SPARSE patch. The prefix cannot change. */
export interface UpdateOutboundRouteOptions {
  entries?: string[];
  note?: string | null;
}

/** What `outboundRoutes.setEmergencyRoute()` accepts: the whole route. */
export interface SetEmergencyRouteOptions {
  /**
   * 1 to 4 entries, tried in order, none twice: the id of one of your ACTIVE
   * outbound trunks, or the API's name for your provider's own emergency
   * carrier.
   */
  entries: string[];
  /** How a trunk entry sends the caller: `e164` (`+16295550100`) or `digits` (`16295550100`). */
  callerFormat: "e164" | "digits";
}

/** The `client.outboundRoutes` namespace. */
export class OutboundRoutes {
  constructor(private readonly client: Ringivo) {}

  /**
   * One page of your routes, by prefix; the default route first when it
   * exists. Needs `outbound-routes:read`.
   */
  list(options: ListOutboundRoutesOptions = {}, requestOptions?: RequestOptions): PagePromise<OutboundRoute> {
    return paginate(
      async (after) => {
        const { data } = await transportOf(this.client)["/v1/outbound-routes"].GET({
          ...callOptions(this.client, requestOptions),
          params: {
            query: {
              "page[after]": after,
              "page[before]": options.before,
              "page[size]": options.pageSize,
              "filter[prefix]": options.prefix,
              "filter[trunk]": options.trunk,
            },
          },
        });
        return outboundRoutePageFromDocument(isRecord(data) ? data : {});
      },
      { after: options.after, backward: options.before !== undefined },
    );
  }

  /** Read one route. Needs `outbound-routes:read`. */
  async get(outboundRouteId: string, requestOptions?: RequestOptions): Promise<OutboundRoute> {
    const { data } = await transportOf(this.client)["/v1/outbound-routes/{outboundRoute}"].GET({
      ...callOptions(this.client, requestOptions),
      params: { path: { outboundRoute: routeId(outboundRouteId) } },
    });
    return outboundRouteFromResource(dataObject(data));
  }

  /**
   * Add a route. It reaches the platform's edges in seconds. A prefix that
   * has a route is a `ConflictError` `outbound_route_exists`; a refused
   * member is an `UnprocessableEntityError` whose `source.pointer` names it,
   * and your 5,001st prefix route is refused (`outbound_route_limit_reached`).
   * Sends an `Idempotency-Key` (yours, or a fresh UUID) and the same one on
   * every retry.
   *
   * Needs `outbound-routes:write`.
   */
  async create(options: CreateOutboundRouteOptions, requestOptions?: RequestOptions): Promise<OutboundRoute> {
    const body: CreateRequest = {
      data: { type: "outbound-routes", attributes: routeAttributes(options) },
    };
    const { data } = await transportOf(this.client)["/v1/outbound-routes"].POST({
      ...callOptions(this.client, requestOptions),
      headers: { "Content-Type": JSONAPI_MEDIA_TYPE },
      // MADE HERE, ONCE PER CALL: every retry sends the same key.
      params: { header: { "Idempotency-Key": options.idempotencyKey ?? globalThis.crypto.randomUUID() } },
      body,
    });
    return outboundRouteFromResource(dataObject(data));
  }

  /**
   * Change a route's entries or note. A SPARSE PATCH: only what you pass is
   * sent. The prefix cannot change: delete the route and add a new one.
   *
   * @throws Error when no member was named.
   *
   * Needs `outbound-routes:write`.
   */
  async update(
    outboundRouteId: string,
    options: UpdateOutboundRouteOptions,
    requestOptions?: RequestOptions,
  ): Promise<OutboundRoute> {
    const id = routeId(outboundRouteId);
    if (options.entries === undefined && options.note === undefined) {
      throw new Error("update() needs at least one field to change: entries or note.");
    }
    const body: UpdateRequest = {
      data: {
        type: "outbound-routes",
        id,
        attributes: {
          ...(options.entries !== undefined ? { entries: [...options.entries] } : {}),
          ...(options.note !== undefined ? { note: options.note } : {}),
        },
      },
    };
    const { data } = await transportOf(this.client)["/v1/outbound-routes/{outboundRoute}"].PATCH({
      ...callOptions(this.client, requestOptions, true),
      headers: { "Content-Type": JSONAPI_MEDIA_TYPE },
      params: { path: { outboundRoute: id } },
      body,
    });
    return outboundRouteFromResource(dataObject(data));
  }

  /**
   * Delete a route. Calls to its prefix then take the next shorter route,
   * or the default. Needs `outbound-routes:write`.
   */
  async delete(outboundRouteId: string, requestOptions?: RequestOptions): Promise<void> {
    await transportOf(this.client)["/v1/outbound-routes/{outboundRoute}"].DELETE({
      ...callOptions(this.client, requestOptions),
      params: { path: { outboundRoute: routeId(outboundRouteId) } },
    });
  }

  /**
   * Replace EVERY route that has a prefix with `routes`, in one step, so
   * your own system can keep the routes in step with it. The default route
   * is not touched. A route you do not send is deleted, so `replace([])`
   * deletes every prefix route; one you send with the same entries and note
   * is left as it is. The whole list is checked first: one refusal (an
   * `UnprocessableEntityError` whose `source.pointer` names the item, such
   * as `/data/3/attributes/prefix`) changes nothing. At most 5,000 routes,
   * each prefix once.
   *
   * Answers the counts of what changed; read the routes with `list()`.
   *
   * Needs `outbound-routes:write`.
   */
  async replace(routes: readonly OutboundRouteSettings[], requestOptions?: RequestOptions): Promise<OutboundRouteReplaceResult> {
    const body: ReplaceRequest = {
      data: routes.map((route) => ({ type: "outbound-routes", attributes: routeAttributes(route) })),
    };
    const { data } = await transportOf(this.client)["/v1/outbound-routes"].PUT({
      ...callOptions(this.client, requestOptions),
      headers: { "Content-Type": JSONAPI_MEDIA_TYPE },
      body,
    });
    return outboundRouteReplaceResultFromDocument(isRecord(data) ? data : {});
  }

  /**
   * The route a call to `number` (E.164, with or without `+`) takes now, as
   * the platform's edges look it up. Changes nothing. Each entry says
   * whether it is tried now (`active`). `prefix` is `null` when no route
   * matches. `911`, `933` and the N11 codes are an
   * `UnprocessableEntityError`: they never take a route.
   *
   * Needs `outbound-routes:read`.
   */
  async check(number: string, requestOptions?: RequestOptions): Promise<OutboundRouteCheck> {
    const body: CheckRequest = { data: { type: "outbound-route-checks", attributes: { number } } };
    const { data } = await transportOf(this.client)["/v1/outbound-routes/check"].POST({
      // Resendable: the API says a check changes nothing.
      ...callOptions(this.client, requestOptions, true),
      headers: { "Content-Type": JSONAPI_MEDIA_TYPE },
      body,
    });
    return outboundRouteCheckFromResource(dataObject(data));
  }

  /**
   * Your emergency route, or `null` when you have none (your 911 and 933
   * calls then go to your provider's emergency carrier).
   *
   * Needs `outbound-routes:read`.
   */
  async getEmergencyRoute(requestOptions?: RequestOptions): Promise<EmergencyRoute | null> {
    const { data } = await transportOf(this.client)["/v1/outbound-routes/emergency"].GET({
      ...callOptions(this.client, requestOptions),
    });
    const resource = isRecord(data) && isRecord(data.data) ? data.data : null;
    return resource === null ? null : emergencyRouteFromResource(resource);
  }

  /**
   * Set the whole emergency route: both `entries` and `callerFormat`. A 911
   * or 933 call tries the entries in order; a trunk that refuses or does not
   * answer passes the call to the next. Each trunk entry must be one of your
   * ACTIVE outbound trunks. Resent on a transient failure, like every PUT.
   *
   * Needs `outbound-routes:write`.
   */
  async setEmergencyRoute(options: SetEmergencyRouteOptions, requestOptions?: RequestOptions): Promise<EmergencyRoute> {
    const body: EmergencyRequest = {
      data: {
        type: "outbound-emergency-routes",
        attributes: { entries: [...options.entries], callerFormat: options.callerFormat },
      },
    };
    const { data } = await transportOf(this.client)["/v1/outbound-routes/emergency"].PUT({
      ...callOptions(this.client, requestOptions),
      headers: { "Content-Type": JSONAPI_MEDIA_TYPE },
      body,
    });
    return emergencyRouteFromResource(dataObject(data));
  }

  /**
   * Remove your emergency route: your 911 and 933 calls then go to your
   * provider's emergency carrier. 204 also when you had none.
   *
   * Needs `outbound-routes:write`.
   */
  async deleteEmergencyRoute(requestOptions?: RequestOptions): Promise<void> {
    await transportOf(this.client)["/v1/outbound-routes/emergency"].DELETE({
      ...callOptions(this.client, requestOptions),
    });
  }
}

/** One route's attributes, with `note` only when it was named. */
function routeAttributes(route: OutboundRouteSettings): CreateRequest["data"]["attributes"] {
  return {
    prefix: route.prefix,
    entries: [...route.entries],
    ...(route.note !== undefined ? { note: route.note } : {}),
  };
}

function routeId(value: string): string {
  return pathSegment(value, "an outbound route id is required");
}

function dataObject(payload: unknown): RawJson {
  if (!isRecord(payload)) {
    return {};
  }
  const data = payload.data;
  return isRecord(data) ? data : {};
}
