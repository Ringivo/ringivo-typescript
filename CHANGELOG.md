# Release notes

## Unreleased — Added

- **The shared contacts of a customer: `client.pbx.contacts`.** `list()`, `get()`,
  `create()`, `update()` and `delete()` work on the names that the phone apps of
  a customer's users show for a number. `list({ number })` finds who a
  number belongs to, and `search` matches a part of the name or email address.
  A write resolves to the contact as the phone system holds it. `create()`
  sends an `Idempotency-Key`, yours or a fresh UUID, and the same one on every
  resend, so a lost answer adds no second contact. Need `pbx-contacts:read` or
  `pbx-contacts:write`, on any credential. New types `PbxContact`,
  `PbxContactPage`, `PbxContactFields`, `CreatePbxContactOptions`,
  `UpdatePbxContactOptions` and `ListPbxContactsOptions`. Migration: none.
- **A 500 with the code `internal_error` is not resent,** and `isRetryable()` is
  `false` for it: the API says that the same request is refused again until the
  fault is repaired. Every other 5xx is resent as before. Migration: none.
- **Vendored API description.** The spec and the generated types are at the
  current API description.

## 0.31.0 (2026-12-30) — Added

- **After a voicemail webhook, ask the server that has the change first:
  `pbxHost`.** `pbx.voicemails.get()`, `transcript()`, `save()` and `delete()`
  take an optional `pbxHost` in their last argument, sent as a query
  parameter. The `data` of `pbx.voicemail.created`, `.saved`, `.deleted`,
  `.purged` and `pbx.voicemail_transcript.created` can carry `pbxHost` (a host
  name or `null`): send it back as it is. You never need it: left off or
  `null`, no parameter is sent and the API asks the customer's primary server,
  and a host name that is no server now is ignored. A value that is not one
  host name is a 400. `list()` does not take it, and `download()` needs none.
  New type `VoicemailRequestOptions`, which is `RequestOptions` and `pbxHost`.
  Migration: none.
- **The outbound caller name of a number.**
  `phoneNumbers.setOutboundCallerName(id, name)` sets the name that people see
  when the number calls them (CNAM), and
  `phoneNumbers.removeOutboundCallerName(id)` removes it. `PhoneNumber` now
  reads `outboundCallerName`, the name as we saved it, in capital letters
  (`null` when the number has none). A name is 1 to 15 characters; another one
  is an `UnprocessableEntityError`. A number on your own carrier or with text
  messaging only cannot have one (`ConflictError`
  `outbound_caller_name_not_available`). Both calls are safe to send again, so
  the client resends them like a read. Need `numbers:update`. Migration: none,
  unless you build `PhoneNumber` objects yourself; the member is new.
- **Vendored API description.** The spec and the generated types are at the
  current API description (revision fc5635e).

## 0.30.1 (2026-12-16) — Fixed

- 0.30.0 was never published to npm: a publish-test fix. The release job's
  pack scan did not read the output of npm 12, so it stopped before the
  publish. 0.30.1 is 0.30.0 with that test fixed; the package code is the
  same. The 0.30.0 notes below are what 0.30.1 adds over 0.29.0.

## 0.30.0 (2026-12-16) — Added

- **Microsoft Teams calling: `client.teamsConnections`, `client.teamsPbxUsers`,
  `client.teamsTrunks` and `client.teamsTrunkUsers`.** Turn Teams calling on
  for a customer (`teamsConnections.create()`), email its Microsoft admin the
  consent link (`sendConsentLink()`, which sends an `Idempotency-Key`, the same
  on every retry), connect Teams users to extensions of the phone system
  (`teamsPbxUsers`), or send numbers straight to Teams with a Teams trunk
  (`teamsTrunks`, `teamsTrunkUsers`; `teamsTrunks.update()` sets the emergency
  caller ID). Every create and delete answers 202 with the resource
  `setting_up` or `removing`; a delete answered 204 resolves to `null`. The creates are sent
  once. Needs `teams:read` / `teams:write`, on a credential of your own
  account. New types `TeamsConnection`, `TeamsPbxUser`, `TeamsTrunk`,
  `TeamsTrunkUser`, their options, `TeamsConnectionStatus` and
  `TeamsWorkStatus`.
- **Where a PBX number rings: `pbxNumbers.update(id, { destination?,
  callerIdPrefix? })`,** and the same two members on `pbxNumbers.create()`. A
  number with no destination is not answered. The update answers 202 with
  your request in `PbxNumber.destinationChange` until the phone system shows
  it, and is resent after a 5xx (the API calls it safe to repeat).
  `PbxNumber` now reads `destination`, `callerIdPrefix`, `startDate`,
  `endDate` and `destinationChange`. New types `PbxNumberDestination`,
  `PbxNumberDestinationChange`, `PbxNumberDestinationInput` and
  `UpdatePbxNumberOptions`.

- **A call and its voicemail point at each other.** `CallRecord.voicemailKey`
  is the `key` of the voicemail the call left (`null` when it left none, or
  the API does not send it). `Voicemail.callRecordId` is the id of the call
  record of the call that left the message (`null` when we hold none).
- **A voicemail's transcript: `pbx.voicemails.transcript(subscriberId, key)`.**
  Reads our own transcript of one voicemail as a `VoicemailTranscript`:
  `text` (plain text, no speaker labels, an empty string when nobody spoke),
  `language` (a BCP 47 tag) and `createdAt`. There is one only when the
  voicemail's `transcriptStatus` is `available` (the values are `available`
  and `none`); otherwise it throws a `NotFoundError` with `code`
  `voicemail_transcript_not_found`. A transcript is made about a minute after
  the message was left, and the `pbx.voicemail_transcript.created` webhook
  (with `subscriberId` and `key`) says when. The words are never on the
  `Voicemail` itself, and the phone system's own transcript is never served. Needs
  `pbx-voicemails:read`. New type `VoicemailTranscript`.
- **Save and delete a voicemail.** `pbx.voicemails.save(subscriberId, key)`
  saves a `new` message or restores a `deleted` one, and resolves to the
  `Voicemail` as the mailbox shows it after the move (no link).
  `pbx.voicemails.delete(subscriberId, key)` moves it to the trash; the phone
  system removes it one or two nights later. Both are safe to send again, so
  the client resends them like a read, also after the 503
  `voicemail_source_unavailable` the API answers when the mailbox does not show
  the move. Need `pbx-voicemails:write`.
- **Voicemail: `client.pbx.voicemails`.** `list(subscriberId, { state? })`
  reads one subscriber's mailbox, newest first, as a `VoicemailList`: not
  paged, with `truncated` `true` when a state held more than 200 messages.
  `state` is one word, a comma list or an array (`new`, `saved`, `deleted`).
  `get(subscriberId, key)` reads one `Voicemail` with `contentUrl` (a signed
  link for five minutes).
  `download(voicemail)` returns the `audio/wav` bytes, fetched with no
  `Authorization` header; a voicemail with no link (a `list()` item) is
  refused before anything is sent. The API keeps no copy, so a read can be
  refused with a 503 `voicemail_source_unavailable` and a `Retry-After`; the
  client sends a read again by itself. Needs `pbx-voicemails:read`. New
  types `Voicemail`, `VoicemailList` and `ListVoicemailsOptions`, and the
  class `PbxVoicemails`. The vendored API description (revision 9651bc2) now
  carries the voicemail operations.
- **Verified caller IDs: `client.verifiedCallerIds`.** A number one of your
  customers does not hold here, proved by a code, so it may show as the
  customer's caller ID. `create({ customer, e164, label?,
  rightToUseConfirmed: true })` adds it `unverified` and is sent once (the API
  takes no key; a second create is a `ConflictError` `caller_id_exists` whose
  `errors[0].meta.verifiedCallerId` is the first one's id).
  `sendCode(id, { codeMethod, extension?, idempotencyKey? })` sends a 6-digit
  code by a call or a text, with an `Idempotency-Key` (yours, or a fresh UUID,
  the same on every retry, so a retry sends no second code);
  `VerifiedCallerId.idempotentReplay` is `true` on a replayed answer.
  `verify(id, { code })` enters the code; it is resent on a 502 and a 503, as
  the API asks. `list()`, `get()`, `update(id, { label })`, `delete()` (a
  `ConflictError` `caller_id_in_use` while phone-system users show the
  number) and `subscribers(id)` (those users) complete it. Needs
  `caller-ids:read` / `caller-ids:write`.
- **BYOT trunks: `client.byotTrunks`.** SIP trunks between this platform and
  your own carrier, `outbound` or `inbound`, on the shared addresses of their
  direction or, with `dedicatedAddresses: true` on the create, on two
  addresses of their own. `list({ direction? })`, `get()`, `create()`
  (sends an `Idempotency-Key`, the same on every retry, and
  `active`, which defaults to `true`; `dedicatedAddresses`, `transport` and
  `skipCertificateCheck` only when you name them), `update()` (a sparse
  PATCH; `password: null` and `username: null` clear) and `delete()`. A trunk
  has one `transport` (`udp`, `tcp` or `tls`) for all its peers; an outbound
  TLS trunk can skip the certificate check (`skipCertificateCheck`).
  `ByotTrunk` reads `hostname`, `dedicatedAddresses`, `transport` and
  `skipCertificateCheck`. Needs `byot-trunks:read` / `byot-trunks:write`.
- **Outbound routes: `client.outboundRoutes`.** Which outbound trunk a call
  tries, by the prefix of the number. `list({ prefix?, trunk? })` (`prefix: ""`
  finds the default route), `get()`, `create()` (sends an `Idempotency-Key`),
  `update()`, `delete()`, `replace(routes)` (every prefix route in one PUT;
  answers the counts) and `check(number)` (the route a number takes now;
  changes nothing, so it is resent like a read). The emergency route of your
  911 and 933 calls: `getEmergencyRoute()` (`null` when you have none),
  `setEmergencyRoute({ entries, callerFormat })` and `deleteEmergencyRoute()`.
  Needs `outbound-routes:read` / `outbound-routes:write`. A route entry is a
  trunk id or the API's name for your provider's own termination; this
  package names no value of its own for it.
- **The app page of one role of a customer.**
  `customers.setRoleAppPage(customerId, role, { url, label, icon? })`,
  `getRoleAppPage()` and `clearRoleAppPage()`: a page for every user of one
  role (`Office Manager`, …), which outranks the customer's page. The role is
  percent-encoded into the path. `AppPage.roles` lists the roles that have a
  page, on `customers.getAppPage()`; `AppPage.source` can now read `role`.
  New type `AppPageRole`.
- **`phoneNumbers.update(id, { notes })`** sets or clears your own note on a
  number (`numbers:assign`), and `PhoneNumber.notes` reads it.
- New types `VerifiedCallerId`, `CallerIdSubscriber`, `ByotTrunk`,
  `ByotTrunkAddress`, `ByotTrunkPeer`, `OutboundRoute`,
  `OutboundRouteCheck`, `OutboundRouteCheckEntry`,
  `OutboundRouteReplaceResult` and `EmergencyRoute`, each with `raw`, and the
  option types of each new method.
- The vendored API description is upstream revision 9651bc2. Besides the
  operations above, it adds the region preferences `cae1` and `cae2` (`RegionPreference` is an open type, so you can pass
  them now), `serviceStreet2` on a port order, `staticHeaders` and a writable
  `emergencyCallerId` on a SIP trunk, `active` on an outbound route (a
  disabled route takes no calls) and `emergency` on a route check; these are
  readable on `raw` and are not yet named by this package. `SipTrunk.managedBy`
  is read (`teams`, `webex`, or `null` for your own trunk). It also adds error codes and changes some descriptions. Every
  operation a client credential can make still has a method
  (`tests/coverage.test.ts`).

## 0.29.0 (2026-11-20) — Added

- **The app page: a web page of yours in the menu of your customers' phone
  apps.** `customers.setAppPage(customerId, { url, label, icon? })` sets or
  replaces a customer's page, and
  `pbx.subscribers.setAppPage(subscriberId, { url, label, icon? })` sets one
  subscriber's page, which outranks the customer's. `getAppPage()` reads
  either, and `clearAppPage()` removes it (204 also when there was none). A
  set sends flat JSON and leaves `icon` off when it is not named (the API then
  uses `open_in_new`). It is resent on a transient failure like an update,
  because the API says a repeated set changes nothing; a `ConflictError`
  titled `Change in progress` is not resent, has no `code`, and
  `isRetryable()` is `false` for it: match its title (the README's "Retrying
  from a queue" shows how). The answer of a set is an echo of what was written
  (`complete` always `true`); read the page with `getAppPage()` to see what the
  apps show. The retry rules in ADR-0001 decision 1, the transport, the
  `maxRetries` doc and the README's "Retries" now name this POST as resent. The
  apps pass nothing about the
  user to the page, so the page signs its users in itself; never put a secret
  in `url`. Setting and clearing need `pbx-app-pages:write`; reading needs
  `pbx-app-pages:read`.
- **New types `AppPage`, `AppPageValue` and `SetAppPageOptions`.** `AppPage`
  has `id` (the customer's or subscriber's), `page` (its own page, or `null`),
  `complete`, `effective` (what the apps show, or `null`) and `source`
  (`subscriber`, `customer` or `default`, or `null`). `AppPageValue` has
  `url`, `label` and `icon`. Both keep the JSON they were read from in `raw`.
- The vendored API description is the current one. Besides the app page
  operations, it adds the port order status `submitting`, which an order
  reads while it is sent to a carrier, and it changes some descriptions.
  `PortOrder.status` is a `string`, so no type of this package changed.

## 0.28.0 (2026-11-05) — Changed

A wire rename in the API, so a minor release before 1.0.

- **`PbxNumber.number`** reads the API's `phoneSystemNumber` attribute, the
  new name of the PBX number's number (the value is unchanged: the E.164 form
  without its `+`). 0.27.0 reads the old name and, against the renamed API,
  returns `null` for it. Upgrade together with the API change.
- A failed PBX number's `stateDetail` now reads the step and a neutral reason.
- The check on every build that keeps platform names out of the package also
  keeps vendor names out of it, and out of the README and the examples.

## 0.27.0 (2026-11-04) — Added

Every operation a client credential can make now has a method of its own;
none needs `client.request()`. A check on every build keeps it so.

- **`client.sipTrunks`**: `list()`, `get()`, `create()`, `update()` (a sparse
  PATCH), `delete()`, `revealPassword()` and `regeneratePassword()` (audited,
  sent once), and `addresses()` / `destinations()` for one trunk.
- **`client.sipTrunkAddresses`** (the API's `sip-trunk-ips`) and
  **`client.sipTrunkDestinations`** (`sip-trunk-targets`): `list()`, `get()`,
  `create()`, `update()`, `delete()`.
- **`client.ztpDevices`**: `list()`, `get()`, `create()`, `update()`,
  `delete()`, `retry()`.
- **`client.messagingEnablements`**: `list()`, `get()`.
- **`client.hostedMessagingOrders`**: `list()`, `get()`, `create()`.
- **`client.portOrders`**: `list()`, `get()`.
- **`client.tenants`**: `get()`, `update()`.
- **`client.pbxNumbers`**: `list()`, `get()`, `create({ phoneNumberId })` (add a
  routed number to its customer's phone system — the portal's "Add to PBX"),
  `delete()` and `retry()`. With `phoneNumbers.route()` an API credential now
  takes a number all the way into the phone system. `create()` takes an
  options object, so a member the API adds to it later is not a breaking
  change.
- **`client.faxes`**: `update()` (`read`, `archived`, `tags`), `delete()` and
  `thumbnail()` (the preview's bytes).
- **`client.pbx.callRecords.downloadRecording(recording)`**: a recording's
  audio, through its signed link.
- Types `SipTrunk`, `SipTrunkAddress`, `SipTrunkDestination`,
  `SipTrunkRegistration`, `ZtpDevice`, `MessagingEnablement`,
  `HostedMessagingOrder`, `PortOrder`, `Tenant` and `PbxNumber`, each with `raw`.

Not offered, because the API refuses a client credential for them: buying
numbers, number lookups and rates, a text-messaging create or retry, and every
port-order write.

## 0.26.0 (2026-11-03) — Breaking

This release adds the customer lifecycle and the phone-number verbs, and
brings the client in line with the conventions most TypeScript API clients
share. Each breaking change below says what to change in your code.

Added:

- **Create, change and delete customers**: `customers.create()`,
  `update()` (a sparse PATCH) and `delete()`. A create is sent once, never
  resent: the API takes no `Idempotency-Key` on it.
- **Give a customer a phone system**: `customers.enablePbx()` (flat
  settings, every one optional, including the `domainLabel` that becomes the
  customer's `code`), `customers.waitForPbx()` (reads until
  `provisioningState` is `active` or `failed`, or throws
  `PbxProvisioningTimeoutError`), and `customers.removePbx()`.
- **`client.regions.list()`**: the `dataResidencyCountry` and
  `regionPreference` values a create takes.
- **`client.phoneNumbers`**: `list()` (by `e164` or `status`), `get()`, and
  the verbs `assign()`, `unassign()`, `route()` (to the customer's phone
  system by default, or a fax account or SIP trunk) and `unroute()`. Each
  number carries `customerId`.
- **`sort` on every list the API sorts** (the PBX lists take their exact
  values, such as `"-startedAt"`).
- **Types** `RegionPreference`, `SipTransport` and `ProvisioningState`, now
  also on `Customer`'s fields of the same meaning, and `examples/create-customer.ts`.

Breaking:

- **The client retries for you.** Up to 2 more times by default
  (`maxRetries` on the client or on one call; `0` turns it off), with the
  server's `Retry-After` (up to 60 s) or a backoff from 0.5 s to 8 s with
  jitter. Only requests that are safe to send twice are retried: reads,
  deletes, PATCH updates, and the writes that carry an `Idempotency-Key`. A
  create without a key is still sent once. Only transient answers are
  retried: no answer, 408, 429, 5xx, and the 409 `idempotency_key_in_use`.
  Migration: if you retried in-process yourself, remove that loop or set
  `maxRetries: 0`.
- **Every list answers a `PagePromise`, and every page has one shape.**
  `await client.x.list()` is still one page; `for await (const item of
  client.x.list())` walks every page. **The items are now `page.data` on every
  list** — `page.faxes`, `page.accounts`, `page.grants`, `page.endpoints`,
  `page.deliveries`, `page.subscribers`, `page.devices`, `page.callRecords`,
  `page.customers` and `page.messages` are gone. A page also has `total`
  (`null` where the API reports none), `hasNextPage()`, `getNextPage()` and
  `iterPages()`. The `XPage` type names remain, as `Page<X>`. Migration:
  rename the member to `data`.
- **A refusal's class says its status**: `BadRequestError` (400),
  `PermissionDeniedError` (403), `NotFoundError` (404), `ConflictError`
  (409), `UnprocessableEntityError` (422), `RateLimitError` (429) and
  `InternalServerError` (5xx), all `ApiError`s, beside the existing
  `AuthenticationError`. The three transcript classes now extend their
  status's class. `ApiError.headers` holds the response headers. Migration:
  none unless you compared `error.constructor === ApiError`.
- **No answer is wrapped.** A refused or reset connection, a DNS or TLS
  failure is an `ApiConnectionError`, a timeout an `ApiTimeoutError`, and an
  aborted `signal` a `RequestAbortedError` — all `RingivoError`s, with the
  platform's error on `cause`. Migration: if you caught Node's `TypeError` or
  a `TimeoutError` `DOMException`, catch these instead. `isRetryable()` reads
  both.
- **Every method takes a last `RequestOptions` argument**: `timeoutMs`,
  `maxRetries`, `signal` and `headers`, for that call alone.
- **New client options**: `fetch` (your own `fetch`, for a proxy agent or a
  test double), `defaultHeaders` (under each method's own `Accept` and
  `Content-Type`, never over them), and `maxRetries`.
- **Security fix: the client no longer prints its credential.** The client
  secret and the bearer token were ordinary properties, so
  `console.log(client)` or a logger that serialised the client printed them.
  They are now held where no printout reaches. If you logged a client
  object, rotate that client secret.

## 0.25.0 (2026-10-23) — Added

- **Download the media of a received MMS.** Each media item of
  `inboundMessages.list()` and `get()` now has `contentUrl` (a string or
  `null`) and `expiresAt` (a `Date` or `null`). `contentUrl` is a signed
  link on your API host that downloads the file with no `Authorization`
  header, until `expiresAt` (five minutes). Every read makes new links. Both
  are `null` when the platform holds no file: the number is not connected to
  your phone system, the item is the message's text, the platform did not
  keep the file (for example, it is larger than 10 MB), or, for a
  customer-scoped credential, the file was kept for another customer or for
  your pool. `filename` is sender input: clean it before you use it as a
  file path.
- **`inboundMessages.downloadMedia(item)`** follows `contentUrl` and
  resolves to the bytes as a `Uint8Array`. It uses the same path as
  `faxes.media()`, so it never sends the bearer token. An item whose
  `contentUrl` is `null` is refused with an `Error` before any request. An
  expired or changed link is an `ApiError` with status 403 (read the message
  again for a fresh link), a file the platform no longer holds is a 404
  `not_found`, and too many downloads is a 429 with `retryAfter`. Downloads
  count against the API rate limit, 60 requests a minute from one client
  address; for a client credential, that limit is shared with your other
  API calls.
- **New type `InboundMessageMediaWithLink`**: the API's media item.
  `InboundMessage.media` now holds these. It extends
  `InboundMessageMediaItem`, which stays the `message.received` webhook's
  item, with no link. Code typed against `InboundMessageMediaItem` reads the
  new items unchanged. Migration: none, unless you build `InboundMessage`
  objects yourself; add `contentUrl: null, expiresAt: null` to each media
  item. The webhook's items do not change: to download a file, read the
  message with `inboundMessages.get(event.message.id)`.
- **The API now narrows a customer-scoped credential's reads.** In the same
  API release, `inboundMessages.list()` and `get()` with a customer-scoped
  credential return only the messages sent to numbers assigned to that
  customer. Before, they returned every message of the reseller. This is a
  server change; this client needs no change for it.
- **`webhookEndpoints.sendTest(id, { type? })` sends one test event to one
  endpoint.** It goes through the same path as a real delivery — the same
  signature, headers and addresses — once, with no retry. `type` is a type
  the endpoint may receive, or `webhook.test` for a plain ping; left out,
  the API sends the endpoint's first type; an empty or blank `type` is
  refused before any request. It resolves to a
  `WebhookTestDelivery`, normally `pending`. A 202 that is already `failed`
  means the test could not be queued. The refusals are `ApiError`s: 409 for
  a disabled endpoint, 422 for a type the endpoint may not receive
  (`source.pointer` `/eventType`), 429 past 5 tests a minute to one endpoint
  or from one account (or the API's own rate limit), and 503 when the API
  could not check that limit.
  The 429 and the 503 carry `retryAfter`, and `isRetryable()` is `true` for
  them. The call sends no `Idempotency-Key` and never sends a test again by
  itself: every send is a new test.
- **`client.webhookTestDeliveries`**: `get(id)` reads one test's result and
  `list({ endpoint?, ids?, after?, before?, pageSize? })` lists the results
  of the last 7 days. `WebhookTestDelivery` carries `status` (`pending`,
  `delivered` or `failed`), `statusCode`, `durationMs`, the first 1 KiB of
  your server's answer as `responseBody`, `error`, `attemptedAt` and the
  `endpointId`, which the API sends on every result.
- **`webhookTestDeliveries.wait(test, { intervalMs?, timeoutMs? })`** reads
  a result again until it is no longer `pending`, and resolves to it. A
  result that is already not `pending` comes back at once, with no read.
  It reads every 2 seconds for at most 150 seconds by default — longer than
  the 2 minutes after which the API marks a test with no result `failed`.
  Past `timeoutMs` it throws the new `WebhookTestTimeoutError`, whose
  `delivery` is the last result read. A 429 on a read with a `Retry-After`
  is waited out (never less than `intervalMs`) inside the deadline; any
  other refused read is thrown. The
  deadline is on the monotonic clock.
- **`test` on every `MessageEvent` variant.** `parseMessageEvent()` reads
  `test: true` when the body's `test` member is literally `true` — a test
  event sent with `sendTest()` — and `false` otherwise, on all four message
  variants and on `UnknownMessageEvent` (the `webhook.test` ping is one). A
  test carries the published example body for its type, so every id in it
  is illustrative: check `event.test` first and do not act on it. The parse
  still never throws.
- Migration for the test-event items above: none. Every name is new;
  `MessageEvent` gains one member, so code that builds those objects itself
  must add `test`.

## 0.24.0 (2026-10-23) — Added

- **`pbx.subscribers.call()` sends an `Idempotency-Key`.** The API is about
  to require the header on click-to-dial and to refuse a call without it
  with a 400 `idempotency_key_required`. Versions before this one send no
  key, so their `call()` stops working when the API change ships. Pass
  `idempotencyKey` to retry a call whose answer you never saw: the same key
  with the same request returns the first call's 202, with the same id, and
  nothing is dialled. With no key, a fresh UUID is made for each call, and
  the client's own 401 retry sends that same key again. The same key with a
  different request is a 422 `idempotency_key_reused`; while the first
  request still runs it is a 409 `idempotency_key_in_use`. The Python client
  has the same change, as `idempotency_key=`.
- **`PbxCall.idempotentReplay`**: `true` when the API replayed an earlier
  call sent with the same key, and `false` for a call it accepted now. The
  body is the same either way, so this is the only way to tell them apart.
  Migration: none, unless you build `PbxCall` objects yourself; the member
  is new.

## 0.24.0 (2026-10-23) — Changed

- **`isRetryable()` is `true` for a 409 `idempotency_key_in_use`.** The API
  is about to answer that 409 when a request with the same
  `Idempotency-Key` still runs. Its contract is to send the same request
  again, WITH THE SAME KEY, after `retryAfter`; a new key could send the fax
  or ring the phone twice. Every other 409 stays `false`. The Python client
  changes in the same way. Migration: a queue that gave up on every 409 now
  retries this one; keep the key with the queued job.
- **An empty `idempotencyKey` is sent as given** — no change in this client,
  now written down and tested for `faxes.send()` and
  `pbx.subscribers.call()`. Only an omitted key gets a fresh UUID. The API
  refuses a blank key with a 400 `idempotency_key_required`, so a retry key
  that came out blank fails loudly instead of becoming a new key that sends
  or dials again. The Python client now does the same (it used to replace
  `""` with a fresh UUID).
- **The `faxes.send()` docs name the API's new answers to a reused key**: a
  422 `idempotency_key_reused` for the same key with a different request,
  and a 409 `idempotency_key_in_use` while the first send still runs.

## 0.23.0 (2026-10-22) — Breaking

These removals are part of one clean breaking release (0.23.0). The package
no longer carries code for the API's v1 naming cleanup.

- **Filter-name bridge removed.** The client no longer retries a refused
  filter with the old snake_case name. List calls send the camelCase names
  only (`filter[faxAccount]`, `filter[createdAfter]`, and so on), once.
  Migration: none for calls through `client.faxes`, `client.webhookEndpoints`
  and the other namespaces; against an API from before the rename, stay on
  0.16.x.
- **Snake_case and kebab-case response members no longer read.** `Fax` from
  `send()` and `cancel()` reads `clientReference` and `createdAt` only;
  `MediaLink` reads `expiresAt` and `byteSize` only; `Recording` and
  `Transcript` read `byteSize`, `contentUrl` and `expiresAt` only (not the
  kebab-case `byte-size`, `content-url`, `expires-at`). Migration: none,
  unless you parse raw bodies yourself; read the camelCase keys.
- **`faxes.send({ coverPage })` takes camelCase keys only.** `to_name` and
  `from_name` are no longer renamed; they are sent as given. Migration: pass
  `toName` and `fromName`.
- **Messaging follows the API's new messaging contract, and needs it.**
  The messaging surface below is new in this release, so no code written
  against 0.16.x changes. The Python client changes in the same way, with the
  same names.

  **Use 0.23.0 only with an API that has the change.** Against an API from
  before the change (for example, after the API change is rolled back), the
  API refuses EVERY record with a 400, also a record with no media:
  `messages.record()` always sends `mediaUrls` (as `[]` when you give no
  links), and that API does not know the member.

  **A redelivered webhook keeps the values it was built with.** When the API
  delivers an event again, it sends the stored body unchanged. So an event
  built before the API change still carries the old values, and
  `parseMessageEvent()` reads them as follows (it never throws on them):
  - A media item with `bytes` and `encoding`: `size` is `null`; `bytes` and
    `encoding` stay on `raw`.
  - The cause `outcome_unknown` or `submission_interrupted`: `failureCause`
    is that plain string, not in `FAILURE_CAUSES`. Treat it as
    `send_interrupted`.
  - `providerPartIds: []`: `providerPartIds` is `[]`.

  What the new contract is:
  - Each media item is described by `contentType` and `size` (bytes), with
    no `encoding`. An item on a received message also has `filename`.
  - The failure cause `send_interrupted` replaces `outcome_unknown` and
    `submission_interrupted`: treat the text as not sent (rarely, it may
    still arrive).
  - `providerPartIds` is `null`, not `[]`, for a message the provider never
    accepted.
  - The record call fetches all media links at once, each within 10 seconds
    of the call, and the API ends any request at 30 seconds of its own time.
    `record()` waits at least 35 seconds (`RECORD_MIN_TIMEOUT_MS`): a
    5-second margin, because the client's clock starts first. The floor is
    the whole request; in the Python client it is the wait for the answer.
  - A media link that fails has its own `code`: 422 `media_rejected`, 504
    `media_timeout`, 502 `media_unreachable`, 503 `media_store_unavailable`.
    When the links pass 20 MB together, the 422 `media_rejected` points at
    the list, `/data/attributes/mediaUrls`, not at one link. The record no
    longer answers 404, or 429 for media in flight.

## 0.23.0 (2026-10-22) — Added

- **Text messaging, at parity with the Python SDK.**
  `client.messages.record()` records a text your own system already sent;
  `senderLabel()` makes any text a valid label.
  `client.inboundMessages.list()` and `get()` read the texts sent to your
  numbers. `parseMessageEvent()` reads `message.received`, `message.sent`,
  `message.delivered` and `message.failed` as a union told apart by `type`,
  and anything else as an `UnknownMessageEvent` (`type: null`); it never
  throws. Route by direction with `INBOUND_MESSAGE_EVENT_TYPES` and
  `OUTBOUND_MESSAGE_EVENT_TYPES`. Media items are described, never carried:
  `OutboundMessageMediaItem` (`contentType`, `size`) on a recorded or sent
  message, and `InboundMessageMediaItem` (`contentType`, `filename`, `size`)
  on a received one. `record()` waits at least 35 seconds
  (`RECORD_MIN_TIMEOUT_MS`), the API's own cut plus a margin. A media link that fails
  names itself in `errors[0].source.pointer` and the reason in `code`.
- **`isRetryable(error)`**: the API's retry contract (no answer, 408, 429,
  5xx).
- **`FailureCause` and `FAILURE_CAUSES`**: the seven `failure.cause` values
  the API documents for `message.failed`. `failureCause` still accepts any
  other string: more causes can be added.
- **`client.request(request, { timeoutMs })`**: a timeout for one request.

## 0.23.0 (2026-10-22) — Fixed

- **An id of `"."` or `".."` is refused before any request**, on every
  method that takes one, as an empty id already was. URL parsing resolves
  those dot segments, so `inboundMessages.get("..")` was sent as `GET /v1/`.
- **`messages.record()` refuses `https:example.com` and
  `https:\\example.com` locally**, as the Python client does. The URL parser
  read both as `https://example.com/`, and the API then refused the string as
  sent with a 422.

## Earlier upgrade notes

Moved here from the README unchanged, except that their links now point back at the README; each applies to the version named.

### 0.12.0: the API's v1 naming cleanup

The API renamed its last snake_case names on the resource surface to
camelCase, with no alias. The ones this client touches are four `faxes`
filters, the `faxAccountUsers` filter, two `webhookEndpoints` filters, the
`webhookDeliveries` filter, the send acknowledgement's `clientReference` and
`createdAt`, and the media link's `expiresAt` and `byteSize`. **Your code does
not change:** the options and fields already had these names.

**The compatibility code is gone** (see CHANGELOG.md). 0.12.x to 0.16.x
asked with the new filter names and, when an API from before the rename
refused them with a 400, asked once more with the old names; they also read
the old snake_case and kebab-case response members. This release sends and
reads the camelCase names only: an API from before the rename answers that
400 to you. `faxes.send()`'s `coverPage` takes `toName` and `fromName`; a
snake_case `to_name` is sent as given, not renamed. `raw` and anything you
read through `client.request()` carry whatever the API sent.

### 0.11.0

**0.11.0 breaks the whole `client.pbx` surface, on purpose.** The API renamed
it, and this release catches up in one step:

- **`pbx.users` is `pbx.subscribers`.** The API path `/v1/pbx/users` is gone,
  with no alias. `PbxUser`/`PbxUserPage`/`PbxUsers`/`ListPbxUsersOptions` are
  `PbxSubscriber`/`PbxSubscriberPage`/`PbxSubscribers`/
  `ListPbxSubscribersOptions`, and a page's rows are `page.subscribers`. The
  list now returns machines too — auto attendants, queues, AI agents — so a
  people-only list needs `{ kind: "user" }`. See
  [Who is on the phone system](https://github.com/Ringivo/ringivo-typescript/blob/main/README.md#who-is-on-the-phone-system-and-what-is-registered).
- **The links back to a subscriber moved:** `PbxDevice.pbxUserId` is
  `subscriberId`, `CallRecord.fromPbxUserId`/`toPbxUserId` are
  `fromSubscriberId`/`toSubscriberId`, and `user` on `devices.list()` and
  `callRecords.list()` is `subscriber`. `user` on `subscribers.list()` is still
  the extension.
- **`CallRecord` is the API's one clean shape.** `vendorType`, `fromUser`,
  `fromUri`, `toUser`, `toUri`, `dialed`, `byUser`, `termUser`, `tag`,
  `duration` and `talkTime` are gone. It now carries `fromNumber`, `toNumber`
  and `dialedNumber` (E.164 or `null`), `fromExtension`, `routedByExtension`,
  `answeringExtension`, `durationSeconds`, `talkSeconds`, `releaseCode`,
  `releaseText`, `tenantId` and `territory`, plus an extended tier you ask for
  with `fields`. See [Call records](https://github.com/Ringivo/ringivo-typescript/blob/main/README.md#call-records-subscribers-devices-and-click-to-dial).
- **The `direction` filter word `on-net` is `internal`** (a call that stayed
  inside one domain).
- **The wire moved to camelCase.** 0.10.x read the old kebab-case member
  names, which the current API no longer sends. Nothing to change in your code
  for this one beyond the renames above.

The scopes are unchanged: `pbx-users:read` still covers subscribers and their
devices.

### 0.8.0

**0.8.0 carries a webhook break you did not ask for.** It is the release that
first ships a change to `client.webhookEndpoints`: `create()` now **requires**
`events` and refuses an empty list, and `update()` never sends `null` — an
endpoint that named no events would be subscribed to every event type the
platform ever adds. Both are compile errors rather than 422s, so a typed
caller finds out at build time; see [Webhook endpoints](https://github.com/Ringivo/ringivo-typescript/blob/main/README.md#webhook-endpoints).
Nothing else in 0.8.0 changes an existing call — the rest is new: the
`client.pbx` surface and `client.customers`.

### 0.4.x

**0.2.x has no future.** It mints at `POST /v1/integration/token`, and that
endpoint is **deleted** on the platform — not deprecated, not serving out a
migration window. The day your provider ships that change, every 0.2.x call
fails at the token exchange. There is no version left to wait on.

**0.4.x needs a provider whose platform mints at `POST /oauth/token`.** Ask
your provider whether they have made that change.

This matters more than a version bump usually does, because an older platform
will not tell you no. That path already exists there, serving a different
population: it ignores `tenant` and `customer`, and answers **200** with a
token that carries no tenant at all. Nothing fails until you spend it, and then
every call is refused with a 403 that says nothing about the mint that caused
it. A version you cannot use looks exactly like a credential problem.

**Name your `tenant`.** It was optional in 0.3.0 and is required now, in the
type and at construction — see "Your base URL, your tenant, your scopes" in the README for what changed and why.
