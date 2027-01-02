/**
 * A customer's shared contacts: the names its users' phone apps show for a
 * number.
 *
 *     const contact = await client.pbx.contacts.create({
 *       customer: customer.id,
 *       firstName: "Ada",
 *       lastName: "Lovelace",
 *       workNumber: "+15105550119",
 *     });
 *     await client.pbx.contacts.update(contact.id, { mobileNumber: "+15105550142" });
 *
 * A contact that one user keeps for itself is not on this list.
 *
 * -- A WRITE ANSWERS WITH WHAT THE PHONE SYSTEM HOLDS -----------------------
 * `create()` and `update()` resolve to the contact as the phone system has it
 * after the change, so there is nothing to wait for and no need to read it
 * again. `list()` and `get()` follow the phone system a few seconds behind:
 * right after a `create()`, `get()` can be a `NotFoundError`. `update()` and
 * `delete()` read the contact from the phone system first, so they work at
 * once.
 *
 * -- WHAT IS RESENT --------------------------------------------------------
 * Every call is resent after a lost answer, a 429, a 503 or a 504. A `create()` sends an
 * `Idempotency-Key`, one per call, so its resend gets the contact that the
 * first one added and adds no second one. To repeat a whole `create()` of your
 * own, for example from a queued job, pass your own `idempotencyKey` and keep
 * it with the job.
 *
 * A 503 `phone_system_unavailable` changed nothing. After a 504
 * `destination_not_confirmed` nobody knows yet whether the change was applied:
 * send the same call again, a `create()` with the same key. A 500
 * `internal_error` is not resent: the phone system refuses the same call until
 * the API is repaired.
 *
 * A `delete()` whose answer was lost did delete the contact, and its
 * resend answers 404: read a `NotFoundError` after a resend as "already
 * deleted".
 *
 * Needs `pbx-contacts:read` to read and `pbx-contacts:write` to change. A
 * credential for one customer can hold either.
 */
import type { components, paths } from "./_generated/schema.js";
import { JSONAPI_MEDIA_TYPE, type RequestOptions, type Ringivo, callOptions, transportOf } from "./client.js";
import {
  type PbxContact,
  type RawJson,
  isRecord,
  pbxContactFromResource,
  pbxContactPageFromDocument,
} from "./models.js";
import { type PagePromise, paginate } from "./pagination.js";
import { pathSegment } from "./pathSegment.js";

type ListQuery = NonNullable<paths["/v1/pbx/contacts"]["get"]["parameters"]["query"]>;
type CreateRequest = components["schemas"]["PbxContactCreateRequest"];
type UpdateRequest = components["schemas"]["PbxContactUpdateRequest"];
type WriteAttributes = components["schemas"]["PbxContactWriteAttributes"];

/** What `pbx.contacts.list()` accepts. Every member narrows the list. */
export interface ListPbxContactsOptions {
  /** Only the contacts of this customer. */
  customer?: string;
  /**
   * A part of the name or of the email address, in any case. The first and the
   * last name are matched as one text with a blank between them, so `ada love`
   * finds Ada Lovelace.
   */
  search?: string;
  /**
   * The contacts with this number as their work, mobile, home or fax number,
   * in E.164. The whole number is matched. A value with fewer than 7 or more
   * than 15 digits is refused with a 400.
   */
  number?: string;
  /**
   * `lastName` and `firstName`, one or both (`"lastName,firstName"`, the
   * default), each reversed with a leading `-`. A cursor belongs to the order
   * that made it, so keep `sort` the same while you walk a list.
   */
  sort?: string;
  /** Walk forward: a page's `nextCursor`. Cannot be combined with `before`. */
  after?: string;
  /** Walk backward from a cursor you hold. One page; cannot be combined with `after`. */
  before?: string;
  /** Rows per page. The default is 25 and the ceiling is 100. */
  pageSize?: number;
}

/**
 * The fields of a contact that you set. `null` and `""` both mean "not set".
 *
 * A number is E.164 with its `+` (`+15105550119`). A contact has a first name
 * or a last name.
 */
export interface PbxContactFields {
  /**
   * Up to 64 characters, one line, with no `<`, `>`, `"`, `=` or `\` and no HTML
   * character reference such as `&quot;`. `O'Brien` and `Smith & Sons` are fine.
   */
  firstName?: string | null;
  /** Like `firstName`. */
  lastName?: string | null;
  /**
   * An email address in ASCII, up to 128 characters, with no `<`, `>`, `"`, `=`,
   * backtick or `{` and no HTML character reference.
   */
  email?: string | null;
  workNumber?: string | null;
  mobileNumber?: string | null;
  homeNumber?: string | null;
  faxNumber?: string | null;
}

/** What `pbx.contacts.create()` accepts. */
export interface CreatePbxContactOptions extends PbxContactFields {
  /** The customer whose list gets the contact. */
  customer: string;
  /**
   * Your key for this create, sent as the `Idempotency-Key` header: 1 to 255
   * printable ASCII characters, such as the contact's id in your own system.
   * **A fresh UUID is made when you pass none.** The same key with other values
   * is an `UnprocessableEntityError` `idempotency_key_reused`, and so is a key
   * whose contact was changed since.
   */
  idempotencyKey?: string;
}

/** What `pbx.contacts.update()` accepts: a field left off does not change, and `null` clears it. */
export type UpdatePbxContactOptions = PbxContactFields;

/** The `client.pbx.contacts` namespace. */
export class PbxContacts {
  constructor(private readonly client: Ringivo) {}

  /**
   * One page of shared contacts, by last name and then first name.
   *
   * `number` answers "who is this?" for a number. The list follows the
   * phone system a few seconds behind, so a contact that was added a moment
   * ago can be missing.
   *
   * A credential that reaches no customer with a phone system is refused with
   * a 400, never handed an empty page.
   *
   * Needs `pbx-contacts:read`.
   */
  list(options: ListPbxContactsOptions = {}, requestOptions?: RequestOptions): PagePromise<PbxContact> {
    return paginate(
      async (after) => {
        const query: ListQuery = {
          "page[after]": after,
          "page[before]": options.before,
          "page[size]": options.pageSize,
          sort: options.sort,
          "filter[customer]": options.customer,
          "filter[search]": options.search,
          "filter[number]": options.number,
        };
        const { data } = await transportOf(this.client)["/v1/pbx/contacts"].GET({
          ...callOptions(this.client, requestOptions),
          params: { query },
        });
        return pbxContactPageFromDocument(isRecord(data) ? data : {});
      },
      { after: options.after, backward: options.before !== undefined },
    );
  }

  /**
   * Read one shared contact. It follows the phone system a few seconds behind,
   * as the list does. A contact of another customer or account answers 404.
   *
   * Needs `pbx-contacts:read`.
   */
  async get(contactId: string, requestOptions?: RequestOptions): Promise<PbxContact> {
    const { data } = await transportOf(this.client)["/v1/pbx/contacts/{contact}"].GET({
      ...callOptions(this.client, requestOptions),
      params: { path: { contact: idParam(contactId) } },
    });
    return pbxContactFromResource(dataObject(data));
  }

  /**
   * Add a contact to one customer's list. Resolves when the phone system has
   * it, so it can be changed or deleted at once.
   *
   * A `ConflictError` `contact_exists` means the customer already has a contact
   * with the same names, numbers and email address, and
   * `customer_has_no_phone_system` that there is no list to add to. A customer
   * that is not yours answers 404. Sends an `Idempotency-Key` (yours, or a fresh
   * UUID) and the same one on every resend.
   *
   * Needs `pbx-contacts:write`.
   */
  async create(options: CreatePbxContactOptions, requestOptions?: RequestOptions): Promise<PbxContact> {
    const body: CreateRequest = {
      data: {
        type: "contacts",
        attributes: writeAttributes(options),
        relationships: {
          customer: { data: { type: "customers", id: pathSegment(options.customer, "a customer id is required") } },
        },
      },
    };
    const { data } = await transportOf(this.client)["/v1/pbx/contacts"].POST({
      ...callOptions(this.client, requestOptions),
      headers: { "Content-Type": JSONAPI_MEDIA_TYPE },
      // MADE HERE, ONCE PER CALL: every resend carries the same key.
      params: { header: { "Idempotency-Key": options.idempotencyKey ?? globalThis.crypto.randomUUID() } },
      body,
    });
    return pbxContactFromResource(dataObject(data));
  }

  /**
   * Change a contact: send only the fields that change, and `null` to clear
   * one. The customer cannot change. Resolves to the contact as the phone
   * system holds it after the change.
   *
   * A contact that was deleted answers 404 at once. Resent like every PATCH.
   *
   * Needs `pbx-contacts:write`.
   */
  async update(
    contactId: string,
    options: UpdatePbxContactOptions,
    requestOptions?: RequestOptions,
  ): Promise<PbxContact> {
    const id = idParam(contactId);
    const body: UpdateRequest = { data: { type: "contacts", id, attributes: writeAttributes(options) } };
    const { data } = await transportOf(this.client)["/v1/pbx/contacts/{contact}"].PATCH({
      ...callOptions(this.client, requestOptions, true),
      headers: { "Content-Type": JSONAPI_MEDIA_TYPE },
      params: { path: { contact: id } },
      body,
    });
    return pbxContactFromResource(dataObject(data));
  }

  /**
   * Delete a contact. Resolves when the phone system no longer has it. It
   * cannot be undone, and a second delete answers 404.
   *
   * Needs `pbx-contacts:write`.
   */
  async delete(contactId: string, requestOptions?: RequestOptions): Promise<void> {
    await transportOf(this.client)["/v1/pbx/contacts/{contact}"].DELETE({
      ...callOptions(this.client, requestOptions),
      params: { path: { contact: idParam(contactId) } },
    });
  }
}

/** The fields the caller named, and no others: a PATCH that named the rest would clear them. */
function writeAttributes(fields: PbxContactFields): WriteAttributes {
  return {
    ...(fields.firstName !== undefined ? { firstName: fields.firstName } : {}),
    ...(fields.lastName !== undefined ? { lastName: fields.lastName } : {}),
    ...(fields.email !== undefined ? { email: fields.email } : {}),
    ...(fields.workNumber !== undefined ? { workNumber: fields.workNumber } : {}),
    ...(fields.mobileNumber !== undefined ? { mobileNumber: fields.mobileNumber } : {}),
    ...(fields.homeNumber !== undefined ? { homeNumber: fields.homeNumber } : {}),
    ...(fields.faxNumber !== undefined ? { faxNumber: fields.faxNumber } : {}),
  };
}

function idParam(value: string): string {
  return pathSegment(value, "a contact id is required");
}

function dataObject(payload: unknown): RawJson {
  if (!isRecord(payload)) {
    return {};
  }
  const data = payload.data;
  return isRecord(data) ? data : {};
}
