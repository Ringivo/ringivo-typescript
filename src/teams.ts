/**
 * Microsoft Teams calling: four namespaces.
 *
 * - `teamsConnections`: Teams calling for one customer. Turn it on, email the
 *   customer's Microsoft admin a consent link, read it until it is `ready`.
 * - `teamsPbxUsers`: a Teams user connected to an extension of the
 *   customer's phone system. Teams becomes one more phone on the extension.
 * - `teamsTrunks`: a trunk that sends a customer's numbers straight to
 *   Teams, with no phone system.
 * - `teamsTrunkUsers`: a Teams user or a resource account (an auto
 *   attendant's or a call queue's) on a Teams trunk, with its numbers.
 *
 *     const connection = await client.teamsConnections.create({ customer: customer.id });
 *     // read it until status is "waiting_for_admin", then:
 *     await client.teamsConnections.sendConsentLink(connection.id, { adminEmail: "it@example.com" });
 *     // the admin approves the four permissions; read it until status is "ready", then:
 *     await client.teamsPbxUsers.create({ teamsConnection: connection.id, teamsUser: "d@example.com", extension: "102" });
 *
 * -- EVERY CREATE AND DELETE ANSWERS 202 ------------------------------------
 * A create answers the resource `setting_up` and a delete answers it
 * `removing`: the work runs after the answer. Read it again until `status`
 * is `ready`, or until a read is a `NotFoundError` (the removal is done). A
 * delete answered 204 was already done, and resolves to `null`.
 *
 * -- WHAT IS RESENT ----------------------------------------------------------
 * The creates take no `Idempotency-Key`, so they are sent once: a second
 * create of the same thing is a `ConflictError` (`teams_connection_exists`,
 * `teams_pbx_user_exists`, `teams_trunk_user_exists`) or, for a trunk, an
 * `UnprocessableEntityError` on its `name`. `sendConsentLink()` sends an
 * `Idempotency-Key` (yours, or a fresh UUID), the same on every retry, so a
 * resend sends no second email and stops no link. The deletes, the trunk
 * update and the reads are resent like every DELETE, PATCH and GET, also after
 * the 503 a delete answers when its removal was recorded but not queued (the
 * API asks for the same request again).
 *
 * Use a credential of your own account with `teams:read` to read and
 * `teams:write` to change: a credential issued for one customer gets a
 * `PermissionDeniedError`, as does every create while Teams calling is not
 * available on this platform (`teams_not_available`).
 */
import type { components, paths } from "./_generated/schema.js";
import { JSONAPI_MEDIA_TYPE, JSON_MEDIA_TYPE, type RequestOptions, type Ringivo, callOptions, transportOf } from "./client.js";
import {
  type RawJson,
  type TeamsConnection,
  type TeamsPbxUser,
  type TeamsTrunk,
  type TeamsTrunkUser,
  isRecord,
  teamsConnectionFromResource,
  teamsConnectionPageFromDocument,
  teamsPbxUserFromResource,
  teamsPbxUserPageFromDocument,
  teamsTrunkFromResource,
  teamsTrunkPageFromDocument,
  teamsTrunkUserFromResource,
  teamsTrunkUserPageFromDocument,
} from "./models.js";
import { type PagePromise, paginate } from "./pagination.js";
import { pathSegment } from "./pathSegment.js";

type ConnectionListQuery = NonNullable<paths["/v1/teams-connections"]["get"]["parameters"]["query"]>;
type PbxUserListQuery = NonNullable<paths["/v1/teams-pbx-users"]["get"]["parameters"]["query"]>;
type TrunkListQuery = NonNullable<paths["/v1/teams-trunks"]["get"]["parameters"]["query"]>;
type TrunkUserListQuery = NonNullable<paths["/v1/teams-trunk-users"]["get"]["parameters"]["query"]>;
type ConnectionCreateRequest = components["schemas"]["TeamsConnectionCreateRequest"];
type ConsentLinkRequest = components["schemas"]["ConsentLinkRequest"];
type PbxUserCreateRequest = components["schemas"]["TeamsPbxUserCreateRequest"];
type TrunkCreateRequest = components["schemas"]["TeamsTrunkCreateRequest"];
type TrunkUpdateRequest = components["schemas"]["TeamsTrunkUpdateRequest"];
type TrunkUserCreateRequest = components["schemas"]["TeamsTrunkUserCreateRequest"];

/** The paging and order members every Teams list takes. */
interface TeamsListPaging {
  /** `createdAt` or `id`, with a leading `-` to reverse. Newest first by default. */
  sort?: string;
  /** Start after this cursor: a page's `nextCursor`. Cannot be combined with `before`. */
  after?: string;
  /** Read the rows that arrived since a cursor you hold. One page; cannot be combined with `after`. */
  before?: string;
  /** Rows per page. The default is 25 and the ceiling is 100. */
  pageSize?: number;
}

/** What `teamsConnections.list()` accepts. */
export interface ListTeamsConnectionsOptions extends TeamsListPaging {
  /** The connection of this customer. */
  customer?: string;
  /** Only connections with this `status`. */
  status?: TeamsConnectionStatus;
}

/** What `teamsConnections.create()` accepts. */
export interface CreateTeamsConnectionOptions {
  /** The customer to turn Teams calling on for. */
  customer: string;
}

/** What `teamsConnections.sendConsentLink()` accepts. */
export interface SendTeamsConsentLinkOptions {
  /** The email address of the customer's Microsoft admin. */
  adminEmail: string;
  /**
   * Your key for this request, sent as the `Idempotency-Key` header: 1 to
   * 255 printable ASCII characters. **A fresh UUID is made when you pass
   * none.** Pass your own, and reuse it, to retry a request whose answer you
   * never saw: the API answers the first request again and sends no second
   * email. The same key with another `adminEmail` is a 422
   * `idempotency_key_reused`.
   */
  idempotencyKey?: string;
}

/** What `teamsPbxUsers.list()` accepts. */
export interface ListTeamsPbxUsersOptions extends TeamsListPaging {
  customer?: string;
  teamsConnection?: string;
  /** Only Teams PBX users with this `status`. */
  status?: TeamsWorkStatus;
}

/** What `teamsPbxUsers.create()` accepts. */
export interface CreateTeamsPbxUserOptions {
  /** The customer's Teams connection. It must be `ready`. */
  teamsConnection: string;
  /** The Teams user's sign-in name. It must be one that can get phone calls in Teams. */
  teamsUser: string;
  /** The extension of a person of the customer's phone system, with a number. */
  extension: string;
}

/** What `teamsTrunks.list()` accepts. */
export interface ListTeamsTrunksOptions extends TeamsListPaging {
  teamsConnection?: string;
}

/** What `teamsTrunks.create()` accepts. */
export interface CreateTeamsTrunkOptions {
  /** The customer's Teams connection. It must be `ready`. */
  teamsConnection: string;
  /** Your name for the trunk, up to 64 characters. Another trunk of the customer may not have it. */
  name: string;
  /**
   * One of the customer's numbers with an E911 address (E.164), which every
   * 911 and 933 call of the trunk shows; or `null` (also when left off) for
   * the caller ID of each call. With `null`, a 911 call from a number with no
   * E911 address is an unregistered 911 call, and each one costs a fee.
   */
  emergencyNumber?: string | null;
}

/** What `teamsTrunks.update()` accepts: the emergency caller ID is the one member that changes. */
export interface UpdateTeamsTrunkOptions {
  /**
   * One of the customer's numbers with an E911 address (E.164), or `null` for
   * the caller ID of each call (a 911 call from a number with no E911 address
   * is then an unregistered 911 call, and each one costs a fee).
   */
  emergencyNumber: string | null;
}

/** What `teamsTrunkUsers.list()` accepts. */
export interface ListTeamsTrunkUsersOptions extends TeamsListPaging {
  customer?: string;
  teamsTrunk?: string;
}

/** What `teamsTrunkUsers.create()` accepts. */
export interface CreateTeamsTrunkUserOptions {
  /** The Teams trunk. It must be `ready`. */
  teamsTrunk: string;
  /** The Teams user's or resource account's sign-in name. It must be one that can get phone calls in Teams. */
  teamsUser: string;
  /**
   * `person` for a person; for a resource account, `auto_attendant` or
   * `call_queue` (Microsoft lists resource accounts with no kind, so this is
   * your label).
   */
  kind: "person" | "auto_attendant" | "call_queue";
  /** One of the customer's numbers that routes nowhere else (E.164). */
  defaultNumber: string;
  /** Up to 20 more of the customer's numbers that route nowhere else (E.164). */
  forwardedNumbers?: readonly string[];
}

/** The `status` values of a Teams connection. */
export type TeamsConnectionStatus =
  | "setting_up"
  | "waiting_for_admin"
  | "granting_consent"
  | "setting_up_routing"
  | "ready"
  | "failed"
  | "removing";

/** The `status` values of a Teams PBX user, a Teams trunk and a Teams trunk user. */
export type TeamsWorkStatus = "setting_up" | "ready" | "failed" | "removing";

/** The `client.teamsConnections` namespace: Teams calling for one customer. */
export class TeamsConnections {
  constructor(private readonly client: Ringivo) {}

  /** One page of Teams connections, newest first. Needs `teams:read`. */
  list(options: ListTeamsConnectionsOptions = {}, requestOptions?: RequestOptions): PagePromise<TeamsConnection> {
    return paginate(
      async (after) => {
        const query: ConnectionListQuery = {
          ...pagingQuery(options, after),
          "filter[customer]": options.customer,
          "filter[status]": options.status,
        };
        const { data } = await transportOf(this.client)["/v1/teams-connections"].GET({
          ...callOptions(this.client, requestOptions),
          params: { query },
        });
        return teamsConnectionPageFromDocument(isRecord(data) ? data : {});
      },
      { after: options.after, backward: options.before !== undefined },
    );
  }

  /** Read one Teams connection, to see its `status`. Needs `teams:read`. */
  async get(teamsConnectionId: string, requestOptions?: RequestOptions): Promise<TeamsConnection> {
    const { data } = await transportOf(this.client)["/v1/teams-connections/{teamsConnection}"].GET({
      ...callOptions(this.client, requestOptions),
      params: { path: { teamsConnection: connectionId(teamsConnectionId) } },
    });
    return teamsConnectionFromResource(dataObject(data));
  }

  /**
   * Turn on Teams calling for one customer. Answers the connection
   * `setting_up`; read it until `status` is `waiting_for_admin`, then
   * `sendConsentLink()`.
   *
   * A customer that has a connection already is a `ConflictError`
   * `teams_connection_exists`, with the connection's id in
   * `errors[0].meta.teamsConnection`. Do not create again to restart a step
   * that stopped: support starts it again. Sent once, never resent.
   *
   * Needs `teams:write`.
   */
  async create(options: CreateTeamsConnectionOptions, requestOptions?: RequestOptions): Promise<TeamsConnection> {
    const body: ConnectionCreateRequest = {
      data: {
        type: "teams-connections",
        relationships: {
          customer: { data: { type: "customers", id: pathSegment(options.customer, "a customer id is required") } },
        },
      },
    };
    const { data } = await transportOf(this.client)["/v1/teams-connections"].POST({
      ...callOptions(this.client, requestOptions),
      headers: { "Content-Type": JSONAPI_MEDIA_TYPE },
      body,
    });
    return teamsConnectionFromResource(dataObject(data));
  }

  /**
   * Turn off Teams calling for the customer. Answers the connection
   * `removing`; a read is a `NotFoundError` once it is done.
   *
   * While a Teams trunk or a Teams user of the customer is not being removed,
   * it is a `ConflictError` `teams_connection_in_use`, and
   * `errors[0].meta.trunks` and `errors[0].meta.users` count them: remove
   * them first. Some settings stay in the customer's Microsoft 365.
   *
   * Needs `teams:write`.
   */
  async delete(teamsConnectionId: string, requestOptions?: RequestOptions): Promise<TeamsConnection> {
    const { data } = await transportOf(this.client)["/v1/teams-connections/{teamsConnection}"].DELETE({
      ...callOptions(this.client, requestOptions),
      params: { path: { teamsConnection: connectionId(teamsConnectionId) } },
    });
    return teamsConnectionFromResource(dataObject(data));
  }

  /**
   * Email the customer's Microsoft admin a consent link, good for 7 days. A
   * new link stops every older one. Allowed while `status` is
   * `waiting_for_admin` or `granting_consent`; otherwise a `ConflictError`
   * `teams_connection_not_waiting`. Answers the connection: the email is
   * queued.
   *
   * **An `Idempotency-Key` goes with every request** (yours, or a fresh
   * UUID), and the same one with every retry, so a retry sends no second
   * email. `TeamsConnection.idempotentReplay` is `true` on a replayed answer.
   *
   * Needs `teams:write`.
   */
  async sendConsentLink(
    teamsConnectionId: string,
    options: SendTeamsConsentLinkOptions,
    requestOptions?: RequestOptions,
  ): Promise<TeamsConnection> {
    const body: ConsentLinkRequest = { adminEmail: options.adminEmail };
    const { data, response } = await transportOf(this.client)[
      "/v1/teams-connections/{teamsConnection}/consent-link"
    ].POST({
      ...callOptions(this.client, requestOptions),
      // FLAT JSON, not a JSON:API document.
      headers: { "Content-Type": JSON_MEDIA_TYPE },
      params: {
        path: { teamsConnection: connectionId(teamsConnectionId) },
        // MADE HERE, ONCE PER CALL: every retry of this request sends the
        // same key, so the API reads it as a retry and sends no second email.
        header: { "Idempotency-Key": options.idempotencyKey ?? globalThis.crypto.randomUUID() },
      },
      body,
    });
    return teamsConnectionFromResource(dataObject(data), {
      idempotentReplay: response.headers.get("Idempotent-Replay") === "true",
    });
  }
}

/** The `client.teamsPbxUsers` namespace: Teams users on extensions of the customer's phone system. */
export class TeamsPbxUsers {
  constructor(private readonly client: Ringivo) {}

  /** One page of Teams PBX users, newest first. Needs `teams:read`. */
  list(options: ListTeamsPbxUsersOptions = {}, requestOptions?: RequestOptions): PagePromise<TeamsPbxUser> {
    return paginate(
      async (after) => {
        const query: PbxUserListQuery = {
          ...pagingQuery(options, after),
          "filter[customer]": options.customer,
          "filter[teamsConnection]": options.teamsConnection,
          "filter[status]": options.status,
        };
        const { data } = await transportOf(this.client)["/v1/teams-pbx-users"].GET({
          ...callOptions(this.client, requestOptions),
          params: { query },
        });
        return teamsPbxUserPageFromDocument(isRecord(data) ? data : {});
      },
      { after: options.after, backward: options.before !== undefined },
    );
  }

  /** Read one Teams PBX user, to see its `status`. Needs `teams:read`. */
  async get(teamsPbxUserId: string, requestOptions?: RequestOptions): Promise<TeamsPbxUser> {
    const { data } = await transportOf(this.client)["/v1/teams-pbx-users/{teamsPbxUser}"].GET({
      ...callOptions(this.client, requestOptions),
      params: { path: { teamsPbxUser: pbxUserId(teamsPbxUserId) } },
    });
    return teamsPbxUserFromResource(dataObject(data));
  }

  /**
   * Connect a Teams user to an extension. Answers it `setting_up`; read it
   * until `status` is `ready`.
   *
   * A Teams user that has an extension, or an extension that has a Teams
   * user, is a `ConflictError` `teams_pbx_user_exists`; a connection that is
   * not `ready` is a `ConflictError` `teams_connection_not_ready`. A Teams
   * user that cannot get phone calls in Teams, or an extension that is not a
   * person with a number, is an `UnprocessableEntityError`. Sent once.
   *
   * Needs `teams:write`.
   */
  async create(options: CreateTeamsPbxUserOptions, requestOptions?: RequestOptions): Promise<TeamsPbxUser> {
    const body: PbxUserCreateRequest = {
      data: {
        type: "teams-pbx-users",
        attributes: { teamsUser: options.teamsUser, extension: options.extension },
        relationships: {
          teamsConnection: { data: { type: "teams-connections", id: connectionId(options.teamsConnection) } },
        },
      },
    };
    const { data } = await transportOf(this.client)["/v1/teams-pbx-users"].POST({
      ...callOptions(this.client, requestOptions),
      headers: { "Content-Type": JSONAPI_MEDIA_TYPE },
      body,
    });
    return teamsPbxUserFromResource(dataObject(data));
  }

  /**
   * Remove a Teams user from Teams calling. Resolves to it `removing` (a
   * read is a `NotFoundError` once it is done), or to `null` when the removal
   * was already done (204). Never refused because of the state of the
   * connection; resent like any DELETE, also after the 503
   * `teams_removal_not_queued`.
   *
   * Needs `teams:write`.
   */
  async delete(teamsPbxUserId: string, requestOptions?: RequestOptions): Promise<TeamsPbxUser | null> {
    const { data, response } = await transportOf(this.client)["/v1/teams-pbx-users/{teamsPbxUser}"].DELETE({
      ...callOptions(this.client, requestOptions),
      params: { path: { teamsPbxUser: pbxUserId(teamsPbxUserId) } },
    });
    return response.status === 204 ? null : teamsPbxUserFromResource(dataObject(data));
  }
}

/** The `client.teamsTrunks` namespace: trunks that send a customer's numbers straight to Teams. */
export class TeamsTrunks {
  constructor(private readonly client: Ringivo) {}

  /** One page of Teams trunks, newest first. Needs `teams:read`. */
  list(options: ListTeamsTrunksOptions = {}, requestOptions?: RequestOptions): PagePromise<TeamsTrunk> {
    return paginate(
      async (after) => {
        const query: TrunkListQuery = {
          ...pagingQuery(options, after),
          "filter[teamsConnection]": options.teamsConnection,
        };
        const { data } = await transportOf(this.client)["/v1/teams-trunks"].GET({
          ...callOptions(this.client, requestOptions),
          params: { query },
        });
        return teamsTrunkPageFromDocument(isRecord(data) ? data : {});
      },
      { after: options.after, backward: options.before !== undefined },
    );
  }

  /** Read one Teams trunk, to see its `status`. Needs `teams:read`. */
  async get(teamsTrunkId: string, requestOptions?: RequestOptions): Promise<TeamsTrunk> {
    const { data } = await transportOf(this.client)["/v1/teams-trunks/{teamsTrunk}"].GET({
      ...callOptions(this.client, requestOptions),
      params: { path: { teamsTrunk: trunkId(teamsTrunkId) } },
    });
    return teamsTrunkFromResource(dataObject(data));
  }

  /**
   * Add a Teams trunk to the customer's Teams connection. Answers it
   * `setting_up`; read it until `status` is `ready`, then add its Teams
   * users with `teamsTrunkUsers.create()`.
   *
   * A connection that is not `ready` is a `ConflictError`
   * `teams_trunk_refused`. So is a request while the list of addresses that a
   * Teams trunk takes calls from cannot be used: contact support. A name
   * another trunk of the customer has, or an `emergencyNumber` with no E911
   * address, is an `UnprocessableEntityError` on that member. Sent once, never
   * resent.
   *
   * Needs `teams:write`.
   */
  async create(options: CreateTeamsTrunkOptions, requestOptions?: RequestOptions): Promise<TeamsTrunk> {
    const body: TrunkCreateRequest = {
      data: {
        type: "teams-trunks",
        attributes: {
          name: options.name,
          ...(options.emergencyNumber !== undefined ? { emergencyNumber: options.emergencyNumber } : {}),
        },
        relationships: {
          teamsConnection: { data: { type: "teams-connections", id: connectionId(options.teamsConnection) } },
        },
      },
    };
    const { data } = await transportOf(this.client)["/v1/teams-trunks"].POST({
      ...callOptions(this.client, requestOptions),
      headers: { "Content-Type": JSONAPI_MEDIA_TYPE },
      body,
    });
    return teamsTrunkFromResource(dataObject(data));
  }

  /**
   * Set the trunk's emergency caller ID, the one member that changes: to
   * change anything else, remove the trunk and add it again. A number with
   * no E911 address is an `UnprocessableEntityError`; a trunk being removed
   * is a `ConflictError` `teams_trunk_refused`.
   *
   * Needs `teams:write`.
   */
  async update(teamsTrunkId: string, options: UpdateTeamsTrunkOptions, requestOptions?: RequestOptions): Promise<TeamsTrunk> {
    const id = trunkId(teamsTrunkId);
    const body: TrunkUpdateRequest = {
      data: { type: "teams-trunks", id, attributes: { emergencyNumber: options.emergencyNumber } },
    };
    const { data } = await transportOf(this.client)["/v1/teams-trunks/{teamsTrunk}"].PATCH({
      // Resendable: it sets a value, and setting it twice leaves the same value.
      ...callOptions(this.client, requestOptions, true),
      headers: { "Content-Type": JSONAPI_MEDIA_TYPE },
      params: { path: { teamsTrunk: id } },
      body,
    });
    return teamsTrunkFromResource(dataObject(data));
  }

  /**
   * Remove a Teams trunk and its Teams users. At once it stops taking calls
   * and its numbers return to no route. Resolves to it `removing` (a read is
   * a `NotFoundError` once it is done), or to `null` when the removal was
   * already done (204). Never refused because of the state of the
   * connection; resent like any DELETE, also after the 503
   * `teams_trunk_removal_not_queued`.
   *
   * Needs `teams:write`.
   */
  async delete(teamsTrunkId: string, requestOptions?: RequestOptions): Promise<TeamsTrunk | null> {
    const { data, response } = await transportOf(this.client)["/v1/teams-trunks/{teamsTrunk}"].DELETE({
      ...callOptions(this.client, requestOptions),
      params: { path: { teamsTrunk: trunkId(teamsTrunkId) } },
    });
    return response.status === 204 ? null : teamsTrunkFromResource(dataObject(data));
  }
}

/** The `client.teamsTrunkUsers` namespace: Teams users and resource accounts on a Teams trunk. */
export class TeamsTrunkUsers {
  constructor(private readonly client: Ringivo) {}

  /** One page of Teams trunk users, newest first. Needs `teams:read`. */
  list(options: ListTeamsTrunkUsersOptions = {}, requestOptions?: RequestOptions): PagePromise<TeamsTrunkUser> {
    return paginate(
      async (after) => {
        const query: TrunkUserListQuery = {
          ...pagingQuery(options, after),
          "filter[customer]": options.customer,
          "filter[teamsTrunk]": options.teamsTrunk,
        };
        const { data } = await transportOf(this.client)["/v1/teams-trunk-users"].GET({
          ...callOptions(this.client, requestOptions),
          params: { query },
        });
        return teamsTrunkUserPageFromDocument(isRecord(data) ? data : {});
      },
      { after: options.after, backward: options.before !== undefined },
    );
  }

  /** Read one Teams trunk user, to see its `status`. Needs `teams:read`. */
  async get(teamsTrunkUserId: string, requestOptions?: RequestOptions): Promise<TeamsTrunkUser> {
    const { data } = await transportOf(this.client)["/v1/teams-trunk-users/{teamsTrunkUser}"].GET({
      ...callOptions(this.client, requestOptions),
      params: { path: { teamsTrunkUser: trunkUserId(teamsTrunkUserId) } },
    });
    return teamsTrunkUserFromResource(dataObject(data));
  }

  /**
   * Add a Teams user or a resource account to a Teams trunk, with its
   * numbers. Answers it `setting_up`; read it until `status` is `ready`. Its
   * monthly fee starts when it is `ready`. To change its numbers, remove it
   * and add it again.
   *
   * A Teams user on a trunk already is a `ConflictError`
   * `teams_trunk_user_exists`; a trunk or connection that is not `ready` is
   * a `ConflictError` `teams_trunk_refused`. A Teams user that cannot get
   * phone calls in Teams, a `kind` that does not fit it, or a number that
   * routes somewhere else is an `UnprocessableEntityError` on that member.
   * A 503 `teams_users_unavailable` means the list of Teams users could not
   * be read from Microsoft just now: send the same request again later (it
   * is not resent for you: a create is sent once).
   *
   * Needs `teams:write`.
   */
  async create(options: CreateTeamsTrunkUserOptions, requestOptions?: RequestOptions): Promise<TeamsTrunkUser> {
    const body: TrunkUserCreateRequest = {
      data: {
        type: "teams-trunk-users",
        attributes: {
          teamsUser: options.teamsUser,
          kind: options.kind,
          defaultNumber: options.defaultNumber,
          ...(options.forwardedNumbers !== undefined ? { forwardedNumbers: [...options.forwardedNumbers] } : {}),
        },
        relationships: {
          teamsTrunk: { data: { type: "teams-trunks", id: trunkId(options.teamsTrunk) } },
        },
      },
    };
    const { data } = await transportOf(this.client)["/v1/teams-trunk-users"].POST({
      ...callOptions(this.client, requestOptions),
      headers: { "Content-Type": JSONAPI_MEDIA_TYPE },
      body,
    });
    return teamsTrunkUserFromResource(dataObject(data));
  }

  /**
   * Remove a Teams user or resource account from its trunk. At once its
   * numbers return to no route. Resolves to it `removing` (a read is a
   * `NotFoundError` once it is done), or to `null` when the removal was
   * already done (204). Resent like any DELETE, also after the 503
   * `teams_trunk_removal_not_queued`.
   *
   * Needs `teams:write`.
   */
  async delete(teamsTrunkUserId: string, requestOptions?: RequestOptions): Promise<TeamsTrunkUser | null> {
    const { data, response } = await transportOf(this.client)["/v1/teams-trunk-users/{teamsTrunkUser}"].DELETE({
      ...callOptions(this.client, requestOptions),
      params: { path: { teamsTrunkUser: trunkUserId(teamsTrunkUserId) } },
    });
    return response.status === 204 ? null : teamsTrunkUserFromResource(dataObject(data));
  }
}

function pagingQuery(
  options: TeamsListPaging,
  after: string | undefined,
): { "page[after]"?: string; "page[before]"?: string; "page[size]"?: number; sort?: string } {
  return {
    "page[after]": after,
    "page[before]": options.before,
    "page[size]": options.pageSize,
    sort: options.sort,
  };
}

function connectionId(value: string): string {
  return pathSegment(value, "a Teams connection id is required");
}

function pbxUserId(value: string): string {
  return pathSegment(value, "a Teams PBX user id is required");
}

function trunkId(value: string): string {
  return pathSegment(value, "a Teams trunk id is required");
}

function trunkUserId(value: string): string {
  return pathSegment(value, "a Teams trunk user id is required");
}

function dataObject(payload: unknown): RawJson {
  if (!isRecord(payload)) {
    return {};
  }
  const data = payload.data;
  return isRecord(data) ? data : {};
}
