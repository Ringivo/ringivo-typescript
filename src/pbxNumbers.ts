/**
 * Numbers inside your customers' phone systems — the step the portal calls
 * "Add to PBX".
 *
 * A number rings a user or an auto attendant only after two writes:
 * `phoneNumbers.route()` sends its calls to the customer's phone system, and
 * `pbxNumbers.create()` makes the phone system know the number. Name its
 * `destination` on the create, or later with `update()`: a number with no
 * destination reaches the phone system and is not answered.
 *
 *     await client.phoneNumbers.route(numberId);              // calls reach the phone system
 *     const added = await client.pbxNumbers.create({
 *       phoneNumberId: numberId,
 *       destination: { type: "user", user: "101" },
 *     }); // the phone system knows it
 *     // later: added.state is "active", or "failed" with the reason in stateDetail
 *     await client.pbxNumbers.update(added.id, { destination: { type: "call_queue", queue: "600" } });
 *
 * The phone-system write is queued, so a create answers `pending`. A failed
 * one is re-driven with `retry()` once you have acted on its `stateDetail`.
 *
 * Needs `numbers:read` to read and `numbers:route` to add, change, remove or
 * retry.
 * A credential issued for one customer reaches that customer's numbers only.
 */
import type { components, paths } from "./_generated/schema.js";
import { JSONAPI_MEDIA_TYPE, type RequestOptions, type Ringivo, callOptions, transportOf } from "./client.js";
import { type PbxNumber, type RawJson, isRecord, pbxNumberFromResource, pbxNumberPageFromDocument } from "./models.js";
import { type PagePromise, paginate } from "./pagination.js";
import { pathSegment } from "./pathSegment.js";

type ListQuery = NonNullable<paths["/v1/pbx-numbers"]["get"]["parameters"]["query"]>;
type CreateRequest = components["schemas"]["PbxNumberCreateRequest"];
type UpdateRequest = components["schemas"]["PbxNumberUpdateRequest"];
type DestinationWrite = components["schemas"]["PbxNumberDestinationWrite"];

/**
 * The destination as the wire takes it. The generated type marks
 * `announcement` required because the spec gives it a default; the API
 * applies that default itself, and `announcement` belongs to `call_queue`
 * only, so it is sent only when named.
 */
function destinationWrite(input: PbxNumberDestinationInput): DestinationWrite {
  return { ...input } as DestinationWrite;
}

/**
 * Where the phone system sends a call to a number, as you set it. `type`
 * selects the member that names the target:
 *
 * - `user`, `ai_agent`, `auto_attendant`, `voicemail`: `user`, the extension
 *   as `pbx.subscribers` gives it;
 * - `call_queue`: `queue`, and `announcement` (`none` by default,
 *   `callers_ahead` or `expected_wait`);
 * - `conference`: `bridge`, the number of the conference bridge;
 * - `forward`: `number`, an outside number in E.164 (or 10 digits of a US or
 *   Canada number, or `011` and the country code). Each forwarded call is an
 *   outbound call of the customer and is billed as one;
 * - `none`: no target; calls are not answered.
 */
export interface PbxNumberDestinationInput {
  type: "none" | "user" | "ai_agent" | "auto_attendant" | "voicemail" | "call_queue" | "conference" | "forward";
  user?: string;
  queue?: string;
  announcement?: "none" | "callers_ahead" | "expected_wait";
  bridge?: string;
  number?: string;
}

/** What `pbxNumbers.list()` accepts. */
export interface ListPbxNumbersOptions {
  ids?: string[];
  /** The PBX number of this phone number (its id in `phoneNumbers`). */
  phoneNumber?: string;
  /** `pending`, `provisioning`, `active` or `failed`. */
  state?: string;
  /** `createdAt` or `id`, with a leading `-` to reverse. Newest first by default. */
  sort?: string;
  after?: string;
  before?: string;
  pageSize?: number;
}

/**
 * What `pbxNumbers.create()` accepts. An object rather than a bare id, so a
 * member the API adds later (a destination inside the phone system, say) is
 * a new optional member and not a breaking change.
 */
export interface CreatePbxNumberOptions {
  /** The phone number to add — its id in `phoneNumbers`. */
  phoneNumberId: string;
  /** Where the phone system sends its calls. Left off, the number is not answered until `update()` sets one. */
  destination?: PbxNumberDestinationInput;
  /** Text the phones show before the caller's name, up to 32 characters. Only with `destination`. */
  callerIdPrefix?: string | null;
}

/** What `pbxNumbers.update()` accepts: send either member, or both. A member left off does not change. */
export interface UpdatePbxNumberOptions {
  destination?: PbxNumberDestinationInput;
  /** Text the phones show before the caller's name, up to 32 characters; `null` or `""` takes it away. */
  callerIdPrefix?: string | null;
}

/** The `client.pbxNumbers` namespace. */
export class PbxNumbers {
  constructor(private readonly client: Ringivo) {}

  /** One page of PBX numbers, newest first. Needs `numbers:read`. */
  list(options: ListPbxNumbersOptions = {}, requestOptions?: RequestOptions): PagePromise<PbxNumber> {
    return paginate(
      async (after) => {
        const { data } = await transportOf(this.client)["/v1/pbx-numbers"].GET({
          ...callOptions(this.client, requestOptions),
          params: {
            query: {
              "page[after]": after,
              "page[before]": options.before,
              "page[size]": options.pageSize,
              sort: options.sort,
              "filter[phoneNumber]": options.phoneNumber,
              "filter[state]": options.state as ListQuery["filter[state]"],
              "filter[id][]": options.ids,
            },
          },
        });
        return pbxNumberPageFromDocument(isRecord(data) ? data : {});
      },
      { after: options.after, backward: options.before !== undefined },
    );
  }

  /** Read one PBX number. Needs `numbers:read`. */
  async get(pbxNumberId: string, requestOptions?: RequestOptions): Promise<PbxNumber> {
    const { data } = await transportOf(this.client)["/v1/pbx-numbers/{pbxNumber}"].GET({
      ...callOptions(this.client, requestOptions),
      params: { path: { pbxNumber: idParam(pbxNumberId) } },
    });
    return pbxNumberFromResource(dataObject(data));
  }

  /**
   * Add a phone number to its customer's phone system ("Add to PBX").
   *
   * The number must belong to a customer and be routed to that customer's
   * phone system (`phoneNumbers.route()`), and the phone system must be
   * active. Otherwise a `ConflictError` whose `detail` names the step to take
   * first. A `pending` number (one still porting in) can be added too.
   *
   * Answers the PBX number `pending` while the write is queued. Sent once,
   * never resent: a second add of the same number is a `ConflictError`.
   *
   * Needs `numbers:route`.
   */
  async create(options: CreatePbxNumberOptions, requestOptions?: RequestOptions): Promise<PbxNumber> {
    const attributes: NonNullable<CreateRequest["data"]["attributes"]> = {};
    if (options.destination !== undefined) {
      attributes.destination = destinationWrite(options.destination);
    }
    if (options.callerIdPrefix !== undefined) {
      attributes.callerIdPrefix = options.callerIdPrefix;
    }
    const body: CreateRequest = {
      data: {
        type: "pbx-numbers",
        ...(Object.keys(attributes).length > 0 ? { attributes } : {}),
        relationships: {
          phoneNumber: {
            data: { type: "phone-numbers", id: pathSegment(options.phoneNumberId, "a phone number id is required") },
          },
        },
      },
    };
    const { data } = await transportOf(this.client)["/v1/pbx-numbers"].POST({
      ...callOptions(this.client, requestOptions),
      headers: { "Content-Type": JSONAPI_MEDIA_TYPE },
      body,
    });
    return pbxNumberFromResource(dataObject(data));
  }

  /**
   * Set where the number rings in the phone system: its `destination`, its
   * `callerIdPrefix`, or both. A member left off does not change. The number
   * must be `active`.
   *
   * **The answer is 202 and is not the result.** The phone system takes the
   * change in a few seconds; in the answer `destination` is still what the
   * API's copy of the phone system holds, and `destinationChange` is your
   * request until the copy shows it. The `pbx_change.confirmed` and
   * `pbx_change.stalled` webhook events say how it ended.
   *
   * **Safe to send again**, as the API says, so it is resent like a read after
   * no answer, a 429 or a 5xx: the 503 `phone_system_unavailable` (nothing
   * changed) and the 504 `destination_not_confirmed` (not known whether it
   * applied) among them. A `ConflictError` names why the number cannot change
   * now (`pbx_number_not_active`, `pbx_number_by_time_of_day`, …); an
   * `UnprocessableEntityError` a target the phone system does not have
   * (`destination_target_unknown`) or an outside number that is not a phone
   * number (`destination_number_not_valid`).
   *
   * Needs `numbers:route`.
   */
  async update(pbxNumberId: string, options: UpdatePbxNumberOptions, requestOptions?: RequestOptions): Promise<PbxNumber> {
    const id = idParam(pbxNumberId);
    const attributes: UpdateRequest["data"]["attributes"] = {};
    if (options.destination !== undefined) {
      attributes.destination = destinationWrite(options.destination);
    }
    if (options.callerIdPrefix !== undefined) {
      attributes.callerIdPrefix = options.callerIdPrefix;
    }
    const body: UpdateRequest = { data: { type: "pbx-numbers", id, attributes } };
    const { data } = await transportOf(this.client)["/v1/pbx-numbers/{pbxNumber}"].PATCH({
      // Resendable: the API says the same request two times is safe.
      ...callOptions(this.client, requestOptions, true),
      headers: { "Content-Type": JSONAPI_MEDIA_TYPE },
      params: { path: { pbxNumber: id } },
      body,
    });
    return pbxNumberFromResource(dataObject(data));
  }

  /**
   * Remove a number from its customer's phone system. There is no
   * precondition. The number still routes to the phone system until
   * `phoneNumbers.unroute()`, which is allowed once this is done.
   *
   * Needs `numbers:route`.
   */
  async delete(pbxNumberId: string, requestOptions?: RequestOptions): Promise<void> {
    await transportOf(this.client)["/v1/pbx-numbers/{pbxNumber}"].DELETE({
      ...callOptions(this.client, requestOptions),
      params: { path: { pbxNumber: idParam(pbxNumberId) } },
    });
  }

  /**
   * Try a `failed` phone-system write again. The write is queued and the
   * row stays `failed` until it starts; read `state` back. Any other state is
   * a `ConflictError`. Sent once.
   *
   * Needs `numbers:route`.
   */
  async retry(pbxNumberId: string, requestOptions?: RequestOptions): Promise<void> {
    await transportOf(this.client)["/v1/pbx-numbers/{pbxNumber}/retry"].POST({
      ...callOptions(this.client, requestOptions),
      params: { path: { pbxNumber: idParam(pbxNumberId) } },
    });
  }
}

function idParam(value: string): string {
  return pathSegment(value, "a PBX number id is required");
}

function dataObject(payload: unknown): RawJson {
  if (!isRecord(payload)) {
    return {};
  }
  const data = payload.data;
  return isRecord(data) ? data : {};
}
