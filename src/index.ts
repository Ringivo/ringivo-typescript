/**
 * Ringivo API client for TypeScript and JavaScript.
 *
 *     import { readFile } from "node:fs/promises";
 *     import { Ringivo } from "ringivo";
 *
 *     const client = new Ringivo({
 *       baseUrl: "https://api.yourprovider.example",
 *       clientId: "...",
 *       clientSecret: "...",
 *       tenant: "...",
 *       scopes: ["fax:read", "fax:write"],
 *     });
 *
 *     const fax = await client.faxes.send({
 *       faxAccount: "0198c4a1-3c4d-7e5f-9061-2b3c4d5e6f70",
 *       to: "+13025556789",
 *       file: await readFile("chart-4471.pdf"),
 *     });
 *
 * The base URL has no default and no hostname is compiled into this package:
 * your provider gives you theirs.
 *
 * Fax accounts are `client.faxAccounts` — list them, read one, open one for
 * a customer, change its settings, delete it, and read the numbers routed to
 * it. Reads need `fax:read`; every write needs `fax-accounts:write`.
 *
 * Who may READ one account's faxes is `client.faxAccountUsers` — one row per
 * (user, account) pair. Listing and reading a grant need `fax:read`; the
 * grant and the revoke need `fax-accounts:write`.
 *
 * Webhooks are `client.webhookEndpoints` — register one and store the secret
 * the create hands back, add events to it, switch it off, rotate its secret —
 * and `client.webhookDeliveries` for what we could not deliver. Both need
 * `webhooks:read`/`webhooks:write`, and a `fax:*` token reaches the
 * `fax_account`-scoped endpoints alone. `webhookEndpoints.sendTest()` sends
 * one test event to an endpoint; `client.webhookTestDeliveries` reads its
 * result, and `wait()` re-reads it until it is no longer `pending`.
 *
 * Your customers' phone systems are `client.pbx` — `pbx.callRecords` for the
 * call log, plus `pbx.callRecords.recordings()`/`.transcripts()` for what
 * was captured of one call, `pbx.subscribers` for every extension (people
 * and machines, told apart by `kind`), `pbx.devices` for what their phones
 * have registered, `pbx.voicemails` for one subscriber's mailbox,
 * `pbx.contacts` for the shared contacts that the phone apps show, and
 * `pbx.subscribers.call()` to ask one
 * of those phones to dial out. Reading needs `pbx-call-records:read` and
 * `pbx-users:read`; transcripts need `pbx-transcripts:read` too; voicemail
 * needs `pbx-voicemails:read`; contacts need `pbx-contacts:read` or
 * `pbx-contacts:write`; click-to-dial needs `pbx-calls:write`.
 *
 * Your customers themselves are `client.customers` — list, read, create,
 * change and delete them (`customers:read`/`customers:write`, which only an
 * account-wide credential holds), and give one a phone system with
 * `enablePbx()`, then `waitForPbx()`. `client.regions.list()` answers the
 * placement values a create takes. A customer's `id` is what `client.pbx`
 * lists take as `customer`.
 *
 * Your numbers are `client.phoneNumbers` — list and read them
 * (`numbers:read`), give one to a customer (`assign()`, `numbers:assign`),
 * and point it at the customer's phone system (`route()`, `numbers:route`).
 * `setOutboundCallerName()` sets the name that people see when a number calls
 * them (`numbers:update`).
 *
 * `client.messages.record()` records a text your own system already sent
 * through your own messaging-provider account, so staff see it in their
 * threads. It needs `messages:record`. `senderLabel()` makes any text a label
 * that keeps the API's label rule.
 *
 * `client.inboundMessages` reads the texts somebody sent to your numbers:
 * list them, or read one. It needs `numbers:read` or `numbers:messaging`.
 *
 * Webhook receivers want `verifyWebhook()`, which needs no client and no
 * network. `parseMessageEvent()` reads a verified `message.received`,
 * `message.sent`, `message.delivered` or `message.failed` body as its own
 * variant: branch on `event.type`, or route on `INBOUND_MESSAGE_EVENT_TYPES`
 * (texts sent to you) and `OUTBOUND_MESSAGE_EVENT_TYPES` (texts sent from you).
 *
 * Every `list()` answers a `PagePromise`: `await` it for one `Page` (its
 * items are `page.data`), or `for await` it for every item on every page.
 *
 * Every method takes a last `RequestOptions` argument — `timeoutMs`,
 * `maxRetries`, `signal`, `headers` — for that call alone.
 *
 * A refusal is an `ApiError` subclass by status (`NotFoundError`,
 * `UnprocessableEntityError`, `RateLimitError`, …); no answer at all is an
 * `ApiConnectionError` or `ApiTimeoutError`. The client retries what is safe
 * to send twice, up to `maxRetries` (2) times, with backoff and the server's
 * `Retry-After`. `isRetryable(error)` says whether the API's contract allows
 * the same call again later, from your own queue.
 */
export type { AppPageRole, SetAppPageOptions } from "./appPages.js";
export { ByotTrunks } from "./byotTrunks.js";
export type {
  ByotTrunkPeerSettings,
  ByotTrunkSettings,
  CreateByotTrunkOptions,
  ListByotTrunksOptions,
  NumberFormat,
} from "./byotTrunks.js";
export { DEFAULT_MAX_RETRIES, Ringivo } from "./client.js";
export type { HeadersLike, RequestOptions, RingivoOptions } from "./client.js";
export { Customers } from "./customers.js";
export type {
  CreateCustomerOptions,
  EnablePbxOptions,
  ListCustomersOptions,
  UpdateCustomerOptions,
  WaitForPbxOptions,
} from "./customers.js";
export {
  ApiConnectionError,
  ApiError,
  ApiTimeoutError,
  AuthenticationError,
  BadRequestError,
  ConflictError,
  InternalServerError,
  NotFoundError,
  PermissionDeniedError,
  RateLimitError,
  RecordingAudioMissingError,
  RequestAbortedError,
  RingivoError,
  SignatureVerificationError,
  TranscriptRequestLimitedError,
  TranscriptionCappedError,
  UnprocessableEntityError,
  WebhookTestTimeoutError,
  PbxProvisioningTimeoutError,
  isRetryable,
} from "./errors.js";
export type { ApiErrorDetail } from "./errors.js";
export { FaxAccountUsers } from "./faxAccountUsers.js";
export type {
  CreateFaxAccountUserOptions,
  ListFaxAccountUsersOptions,
} from "./faxAccountUsers.js";
export { FaxAccounts } from "./faxAccounts.js";
export type {
  CreateFaxAccountOptions,
  ListFaxAccountsOptions,
  UpdateFaxAccountOptions,
} from "./faxAccounts.js";
export { Faxes } from "./faxes.js";
export type {
  ListFaxesOptions,
  MediaFormat,
  SendFaxOptions,
  FaxUpload,
  UpdateFaxOptions,
} from "./faxes.js";
export { InboundMessages } from "./inboundMessages.js";
export type { ListInboundMessagesOptions } from "./inboundMessages.js";
export {
  MAX_MEDIA,
  MAX_PROVIDER_ID_LENGTH,
  MAX_SENDER_LABEL_CODE_POINTS,
  Messages,
  RECORD_MIN_TIMEOUT_MS,
  senderLabel,
} from "./messages.js";
export type { RecordMessageOptions } from "./messages.js";
export type {
  AppPage,
  AppPageValue,
  ByotTrunk,
  ByotTrunkAddress,
  ByotTrunkPeer,
  CallerIdSubscriber,
  CallRecord,
  CallRecordPage,
  Customer,
  CustomerPage,
  Fax,
  FaxAccount,
  FaxAccountNumber,
  FaxAccountPage,
  FaxAccountUser,
  FaxAccountUserPage,
  FaxDocument,
  FailureCause,
  FaxPage,
  InboundMessage,
  InboundMessageMediaItem,
  InboundMessageMediaWithLink,
  InboundMessagePage,
  MediaLink,
  MessageDeliveredEvent,
  MessageEvent,
  MessageFailedEvent,
  MessageFailedEventData,
  MessageReceivedEvent,
  MessageReceivedEventData,
  MessageSender,
  MessageSentEvent,
  OutboundMessage,
  OutboundMessageEventData,
  OutboundMessageMediaItem,
  PbxCall,
  PbxContact,
  PbxContactPage,
  PbxDevice,
  PbxDevicePage,
  PbxSubscriber,
  PbxSubscriberPage,
  PhoneNumber,
  PhoneNumberPage,
  PhoneNumberStatus,
  ProvisioningState,
  Recording,
  Region,
  RegionOption,
  RegionPreference,
  SipTransport,
  Transcript,
  TranscriptChannel,
  TranscriptSegment,
  UnknownMessageEvent,
  Voicemail,
  VoicemailList,
  VoicemailTranscript,
  WebhookDelivery,
  WebhookDeliveryPage,
  WebhookEndpoint,
  WebhookEndpointPage,
  WebhookTestDelivery,
  WebhookTestDeliveryPage,
  HostedMessagingOrder,
  PbxNumber,
  PbxNumberDestination,
  PbxNumberDestinationChange,
  TeamsConnection,
  TeamsPbxUser,
  TeamsTrunk,
  TeamsTrunkUser,
  MessagingEnablement,
  PortOrder,
  SipTrunk,
  SipTrunkAddress,
  SipTrunkDestination,
  SipTrunkRegistration,
  Tenant,
  ZtpDevice,
  EmergencyRoute,
  OutboundRoute,
  OutboundRouteCheck,
  OutboundRouteCheckEntry,
  OutboundRouteReplaceResult,
  VerifiedCallerId,
} from "./models.js";
export { Page, PagePromise } from "./pagination.js";
export { CallRecords, Pbx, PbxDevices, PbxSubscribers, PbxVoicemails } from "./pbx.js";
export { PbxContacts } from "./pbxContacts.js";
export type {
  CreatePbxContactOptions,
  ListPbxContactsOptions,
  PbxContactFields,
  UpdatePbxContactOptions,
} from "./pbxContacts.js";
export { PbxNumbers } from "./pbxNumbers.js";
export type {
  CreatePbxNumberOptions,
  ListPbxNumbersOptions,
  PbxNumberDestinationInput,
  UpdatePbxNumberOptions,
} from "./pbxNumbers.js";
export { OutboundRoutes } from "./outboundRoutes.js";
export type {
  CreateOutboundRouteOptions,
  ListOutboundRoutesOptions,
  OutboundRouteSettings,
  SetEmergencyRouteOptions,
  UpdateOutboundRouteOptions,
} from "./outboundRoutes.js";
export { PhoneNumbers } from "./phoneNumbers.js";
export type { ListPhoneNumbersOptions, RouteTarget, UpdatePhoneNumberOptions } from "./phoneNumbers.js";
export { Regions } from "./regions.js";
export type {
  ListCallRecordsOptions,
  ListPbxDevicesOptions,
  ListPbxSubscribersOptions,
  ListVoicemailsOptions,
  PlaceCallOptions,
  VoicemailRequestOptions,
} from "./pbx.js";
export { HostedMessagingOrders, MessagingEnablements } from "./messagingRequests.js";
export type {
  CreateHostedMessagingOrderOptions,
  ListHostedMessagingOrdersOptions,
  ListMessagingEnablementsOptions,
} from "./messagingRequests.js";
export { PortOrders } from "./portOrders.js";
export type { ListPortOrdersOptions } from "./portOrders.js";
export { SipTrunkAddresses, SipTrunkDestinations, SipTrunks } from "./sipTrunks.js";
export type {
  CreateSipTrunkAddressOptions,
  CreateSipTrunkDestinationOptions,
  CreateSipTrunkOptions,
  ListSipTrunkAddressesOptions,
  ListSipTrunkDestinationsOptions,
  ListSipTrunksOptions,
  SipTrunkDestinationSettings,
  SipTrunkSettings,
  UpdateSipTrunkAddressOptions,
} from "./sipTrunks.js";
export {
  TeamsConnections,
  TeamsPbxUsers,
  TeamsTrunkUsers,
  TeamsTrunks,
} from "./teams.js";
export type {
  CreateTeamsConnectionOptions,
  CreateTeamsPbxUserOptions,
  CreateTeamsTrunkOptions,
  CreateTeamsTrunkUserOptions,
  ListTeamsConnectionsOptions,
  ListTeamsPbxUsersOptions,
  ListTeamsTrunkUsersOptions,
  ListTeamsTrunksOptions,
  SendTeamsConsentLinkOptions,
  TeamsConnectionStatus,
  TeamsWorkStatus,
  UpdateTeamsTrunkOptions,
} from "./teams.js";
export { Tenants } from "./tenants.js";
export type { UpdateTenantOptions } from "./tenants.js";
export { ZtpDevices } from "./ztpDevices.js";
export type { CreateZtpDeviceOptions, ListZtpDevicesOptions, UpdateZtpDeviceOptions } from "./ztpDevices.js";
export { VerifiedCallerIds } from "./verifiedCallerIds.js";
export type {
  CreateVerifiedCallerIdOptions,
  ListCallerIdSubscribersOptions,
  ListVerifiedCallerIdsOptions,
  SendVerificationCodeOptions,
  UpdateVerifiedCallerIdOptions,
  VerifyCallerIdOptions,
} from "./verifiedCallerIds.js";
export { VERSION } from "./version.js";
export { WebhookDeliveries } from "./webhookDeliveries.js";
export type { ListWebhookDeliveriesOptions } from "./webhookDeliveries.js";
export { WebhookEndpoints } from "./webhookEndpoints.js";
export type {
  CreateWebhookEndpointOptions,
  ListWebhookEndpointsOptions,
  SendWebhookTestOptions,
  UpdateWebhookEndpointOptions,
} from "./webhookEndpoints.js";
export { WebhookTestDeliveries } from "./webhookTestDeliveries.js";
export type {
  ListWebhookTestDeliveriesOptions,
  WaitForWebhookTestOptions,
} from "./webhookTestDeliveries.js";
export {
  DEFAULT_TOLERANCE_SECONDS,
  FAILURE_CAUSES,
  INBOUND_MESSAGE_EVENT_TYPES,
  OUTBOUND_MESSAGE_EVENT_TYPES,
  SIGNATURE_HEADER,
  parseMessageEvent,
  verifyWebhook,
} from "./webhooks.js";
export type { VerifyWebhookOptions } from "./webhooks.js";
