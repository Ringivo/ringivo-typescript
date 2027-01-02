# ringivo

The TypeScript and JavaScript client for the Ringivo API. Create your
customers and give them a phone system, assign and route their numbers, and
read those phone systems: their call records, who holds which extension, what
their phones have registered, and click-to-dial. Set the web page their phone
apps show in the menu. Send a fax, read one, list
them, cancel one, fetch its pages, manage your customers' fax accounts, say who
may read them, register the webhooks that tell you what happened — and verify
them when they arrive. For text
messaging, it records the texts your own system sent, reads the texts sent to
your numbers, and parses the `message.*` webhooks. It verifies the numbers
your customers show as their caller ID, and connects your own carrier with
BYOT trunks and outbound routes.

```sh
npm install ringivo
```

Node 20 or newer (Node 22 or 24 recommended: Node 20 left upstream support on
2026-04-30). The only runtime dependency is `openapi-fetch`. The package ships
both ES modules and CommonJS, with types for each, and has no side effects on
import.

**Webhook verification needs Node.** `verifyWebhook()` uses `node:crypto`,
so it runs on a server. That is where it belongs: the signing secret is a
server-side credential, and a `whsec_` sent to a browser is a `whsec_` that
has been published.

Upgrade notes and breaking changes: [CHANGELOG.md](https://github.com/Ringivo/ringivo-typescript/blob/main/CHANGELOG.md).

## Your base URL, your tenant, your scopes

There is no default host, and none is compiled in. Your provider gives you
the API root, a client id, a client secret, and the **tenant** id your
credential was granted for; everything in this README uses
`https://api.yourprovider.example` where yours goes.

The client exchanges all of that for a bearer token on the first call, and
mints a fresh one before the short-lived token it holds expires — or as soon
as the server refuses the one it has. You never handle a token.

**Name your tenant. It is required**, and the client refuses to build without
one. The mint used to work it out for you when your credential held exactly
one grant — and that inference is gone. It worked right up to the day a
reseller granted your credential a *second* tenant, and then an integration
that had run for months began failing, in code nobody had touched, because of
a change made on somebody else's screen. A tenant you wrote down cannot rot
that way. Acting for another tenant means another client.

**Ask for the scopes you need**, or the client refuses to build one at all.
What you get is your ask narrowed to what your grant allows, so an empty ask
narrows to nothing — and a token that authorises nothing is refused rather
than issued. There is no default set, so an empty ask is a mistake worth
hearing about at construction rather than one round trip later.

A **published** scope outside your grant is dropped silently rather than
refused, as long as something survives. So ask for exactly the scopes you were
granted: a dropped one costs you nothing here and surfaces much later, as a
403 on a call that looks unrelated.

Two cases are loud instead. A scope **name** nobody publishes is refused
outright — a typo is a mistake, not an answer about permissions. And if every
scope you asked for is dropped, so that nothing at all is left, the mint
refuses rather than handing you a token no endpoint accepts.

The scopes this client's calls need are `fax:read` and `fax:write` for
faxes, `fax-accounts:write` for opening, changing or deleting a fax
account and for granting or withdrawing access to one — a reseller-tier
scope, so a credential issued for one customer cannot hold it however it is
asked for — and `webhooks:read` / `webhooks:write` for webhook endpoints and
their deliveries. The phone-system surface needs `pbx-call-records:read` for
the call log, `pbx-users:read` for the subscribers and their devices alike,
and `pbx-calls:write` for click-to-dial. The app page in your customers' phone
apps needs `pbx-app-pages:write` to set or clear it (an account-wide scope) and
`pbx-app-pages:read` to read it. `customers:read` lists your customers
and reads one, and only a credential issued for your whole account holds it.
Recording a text you already sent needs `messages:record`, and reading the
texts sent to your numbers needs `numbers:read` or `numbers:messaging`.
Verified caller IDs need `caller-ids:read` and `caller-ids:write`; BYOT
trunks need `byot-trunks:read` and `byot-trunks:write`; outbound routes and
the emergency route need `outbound-routes:read` and `outbound-routes:write`.
A client that provisions accounts and then reads them asks for `fax:read` and
`fax-accounts:write`:

```ts
const provisioning = new Ringivo({
  baseUrl: "https://api.yourprovider.example",
  clientId: "0198c4a1-1f2e-7a3b-9c40-5f6e7d8a9b01",
  clientSecret: "9tK2xr4mQ7vBnZ1sD5hL0pWfC8jY3aE6",
  tenant: "0198c4a1-3d4e-7f50-a1b2-c3d4e5f6a7b8",
  scopes: ["fax:read", "fax-accounts:write"],
});

const account = await provisioning.faxAccounts.create({
  customer: "0198c4a1-4d5e-7f60-a172-3c4d5e6f7081",
  name: "Front desk",
});
console.log(account.id, account.retentionDays);
```

## Send a fax

```ts
import { readFile } from "node:fs/promises";
import { Ringivo } from "ringivo";

const client = new Ringivo({
  baseUrl: "https://api.yourprovider.example",
  clientId: "0198c4a1-1f2e-7a3b-9c40-5f6e7d8a9b01",
  clientSecret: "9tK2xr4mQ7vBnZ1sD5hL0pWfC8jY3aE6",
  tenant: "0198c4a1-3d4e-7f50-a1b2-c3d4e5f6a7b8",
  scopes: ["fax:read", "fax:write"],
});

const fax = await client.faxes.send({
  faxAccount: "0198c4a1-3c4d-7e5f-9061-2b3c4d5e6f70",
  to: "+13025556789",
  file: await readFile("chart-4471.pdf"),
  clientReference: "chart-4471",
});

console.log(fax.id, fax.status); // 0198c4a1-… queued
```

`send()` returns as soon as the fax is **accepted**, as a complete `Fax`
(0.16.0 asks for JSON:API; `cancel()`, `mediaLink()` and `thumbnailLink()` do
too). The render and the call happen afterwards, so `status` is `queued` here — read the fax again to see
how it ended:

```ts
const finished = await client.faxes.get(fax.id);
console.log(finished.status, finished.pagesTransferred);
```

`file` takes a `Buffer`, a `Uint8Array`, a `Blob`, a `File`, an `ArrayBuffer`,
or an array of up to five of them. A `File` keeps its own name; anything else
is named `document-0`, `document-1` and so on. **A path is not a document** —
read it first, as above; passing the path itself is refused rather than sent
as an empty page.

Point at pages instead of uploading them with `urls: [...]` (up to five
`https` links). Uploads and URLs cannot be mixed in one request.

### Retrying a send safely

Every send carries an `Idempotency-Key`, and the client invents one when you
do not pass it. If you intend to **retry** a send whose response you never
saw — a timeout, a dropped connection — pass your own key and reuse it. The
server replays the first fax instead of sending a second, and tells you it
did. The same key with a different request (other pages, another number) is
refused with a 422 `idempotency_key_reused`, and nothing is sent. The same
key while the first send still runs is refused with a 409
`idempotency_key_in_use`; send it again after `error.retryAfter` seconds,
with the same key. A key is 1 to 255 printable ASCII characters. An empty
key is sent as given and refused with a 400 `idempotency_key_required`; only
an omitted key gets a fresh one:

```ts
const fax = await client.faxes.send({
  faxAccount,
  to: "+13025556789",
  file: pdfBytes,
  idempotencyKey: "chart-4471-attempt-1",
});

if (fax.idempotentReplay) {
  console.log("this was already sent");
}
```

## Read, list, cancel, download

```ts
const fax = await client.faxes.get(faxId);

// Every item on every page, newest first: the client follows the cursor.
for await (const one of client.faxes.list({ direction: "inbound", read: false })) {
  console.log(one.id, one.from, one.pagesTotal);
}

await client.faxes.cancel(faxId); // before the far end answers

const pdf = await client.faxes.media(faxId); // the document's bytes
await writeFile("received.pdf", pdf);
```

`media()` mints a short-lived download link and follows it for you. Use
`mediaLink()` instead if you want the URL and its expiry — but do not cache
it or pass it on: anyone holding it reads that document. It also carries
the document's `id`, `kind` and `contentType` (`null` against an older API).

`thumbnailLink()` mints the same kind of link for the first-page preview, a
PNG — the one a list screen shows beside each fax.

### Lists and pages

Every `list()` works the same way, whatever it lists. `for await` it for
every item on every page, or `await` it for one page:

```ts
const page = await client.faxes.list({ pageSize: 50 });
page.data; // this page's faxes
page.nextCursor; // pass it as `after` for the next page; null on the last one
page.hasNextPage(); // and page.getNextPage() reads it
page.total; // the size of the whole list, on the lists that report one; else null

for await (const each of page.iterPages()) {
  // page by page, from this one on
}
```

Every list the API sorts takes `sort` (`sort: "-createdAt"`; each list's
fields are in its API reference). Keep it the same while you walk a list: a
cursor belongs to the order that made it.

The next page is the same query with `after` set to the server's cursor —
never one this client built. A list asked for with `before` (the polling read:
"what arrived since this cursor") is one page, and `for await` over it stops
there.

## Fax accounts

A fax account is a customer's container: the numbers routed to it, the faxes
sent and received on it, and the settings that govern both. Opening,
changing and deleting one is `client.faxAccounts`.

```ts
const account = await client.faxAccounts.create({
  customer: "0198c4a1-4d5e-7f60-a172-3c4d5e6f7081",
  name: "Front desk",
  headerText: "ACME VETERINARY",
  retentionDays: 365,
});

const page = await client.faxAccounts.list({
  customer: "0198c4a1-4d5e-7f60-a172-3c4d5e6f7081",
});
for (const one of page.data) {
  console.log(one.id, one.name, one.status);
}

for (const number of await client.faxAccounts.numbers(account.id)) {
  console.log(number.e164, number.status);
}

await client.faxAccounts.update(account.id, { status: "suspended" }); // receive only
await client.faxAccounts.delete(account.id);
```

**An account belongs to one customer for its whole life.** Every fax it
holds carries the customer it was sent or received for, so there is no way
to move it and no option that would try.

**Numbers are attached through the routing API, not here.** A number points
at one destination, and that rule belongs to the number:
`client.phoneNumbers.route()` with a fax target. `numbers()` reads
back what is pointed at this account — all of them, walking the pages for
you, because a half-list of a fax account's numbers looks exactly like a
full one.

```ts
await client.phoneNumbers.route(numberId, { targetType: "fax", faxAccount: account.id });
```

Give each fax line its own account: access to faxes is granted per account,
so one number per account keeps each line's inbox separate.

Send these camelCase names. The API refuses the old
`target_type`/`fax_account` body with a 422 rather than routing the number to the PBX. **The body is not
portable across the API's v1 naming cleanup** (see "0.12.0" in CHANGELOG.md): an API that has not taken the rename reads only
`target_type`/`fax_account`, ignores `targetType`, and routes the number to
the customer's PBX with a 204. Check where the number routes after the call
if you cannot be sure which API you are talking to.

### Retention: two rules, either of them off

Retention here DELETES; it never holds anything back.

| Option | What it does | Off |
|---|---|---|
| `retentionDays` | Delete a fax's pages once they are older than this many days. | `null` — kept for ever |
| `retentionPages` | Keep only this many of the newest pages on the account. | `null` — no page limit |

A new account gets your provider's defaults — a year, and no page limit, at
the time of writing — because this client sends nothing for an option you
did not pass.

```ts
await client.faxAccounts.update(account.id, { retentionDays: 90, retentionPages: 5000 });
await client.faxAccounts.update(account.id, { retentionDays: null }); // keep for ever
```

Deleting a FAX is never blocked by retention: `DELETE /v1/faxes/{id}`
removes its pages now.

### Changing one setting changes one setting

`update()` is a sparse PATCH: it sends only the members you pass, so
suspending an account leaves its retention rules exactly as they were.
`undefined` is "not given"; `null` is a value that clears a nullable field.

```ts
await client.faxAccounts.update(account.id, { defaultFromE164: null }); // clears it
await client.faxAccounts.update(account.id, {});                       // throws
```

### Deleting an account

`delete()` DESTROYS the stored pages of every fax on the account and cannot
be undone — download anything worth keeping first. The account then leaves
your listings and the people granted it lose access; the fax records
themselves survive as the billing and audit evidence, and nothing bills
after the delete.

It is refused while any number still routes to the account:

```ts
try {
  await client.faxAccounts.delete(account.id);
} catch (refusal) {
  if (refusal instanceof ApiError && refusal.code === "fax_account_has_routed_numbers") {
    console.log("move or release its numbers first");
  }
}
```

Branch on `code`, not on the 409: a fax that cannot be cancelled is a 409
too, and it carries no code at all.

## Who can see an account's faxes

A **grant** is one row: this person may read this account's faxes. They are
`client.faxAccountUsers`, and the question they answer is "who can see
this?" — which is why every row carries the grantee's `userEmail` and not
only an id.

```ts
const faxAccount = "0198c4a1-3c4d-7e5f-9061-2b3c4d5e6f70";

const grant = await client.faxAccountUsers.create({
  faxAccount,
  user: "0198c4a1-7081-72a3-d4a5-6f7081920314",
});

const page = await client.faxAccountUsers.list({ faxAccount });
for (const one of page.data) {
  console.log(one.userEmail, one.userId);
}

await client.faxAccountUsers.delete(grant.id); // withdraw it
```

Reading grants needs `fax:read`; granting and withdrawing need
`fax-accounts:write`.

**A grant is not what lets somebody administer the account.** Administering
one is decided by the person's role, and reading its CONTENT is decided by a
grant, so the two answer different questions — a manager who can rename an
account may hold no grant on it. That is also why `create()` may name an
account you hold no grant on yourself: somebody has to add the first member.

**There is nothing on a grant to change**, so there is no `update()`.
Withdraw one by deleting it, and `delete()` takes the GRANT's own id — the
`id` of a row from `list()`, not the account's and not the person's.
Withdrawing removes the grant and nothing else: the account, its numbers and
every fax on it are untouched, and a person who reaches the account some
other way goes on reaching it.

## Webhook endpoints

A webhook endpoint is a URL of yours plus what it hears about. Registering
one, changing it, switching it off, rotating its secret and sending it a test
event is `client.webhookEndpoints`.

Reads need `webhooks:read` and writes need `webhooks:write`. A `fax:*` token
reaches the **fax-account-scoped** endpoints alone: `fax:write` may register
one, and a customer- or tenant-scoped endpoint is absent from a `fax:read`
listing and answers 404 to a `fax:*` read.

### Register one, and store the secret

```ts
const endpoint = await client.webhookEndpoints.create({
  url: "https://hooks.acme-vet.example/faxes",
  scopeType: "fax_account",
  scopeId: account.id,
  events: ["fax.received"],
});

await vault.put("ringivo-webhook-secret", endpoint.secret); // the only time you see it
```

**The secret is in that response and nowhere else.** Store it before you do
anything else: every other read answers `secret: null`, because the platform
keeps no readable copy. `verifyWebhook()` is what you spend it on.

`scopeType` is `tenant`, `customer` or `fax_account`, and `scopeId` is the id
of that one thing. Neither can be changed afterwards — the delivery history is
the record of what that scope was told, so a different scope is a new
endpoint. A `fax:write` token may only say `fax_account`; naming a `customer`
or `tenant` scope with it is a 422.

`events` is required, and it must name at least one type. **There is no
spelling that means *every event in scope*:** `null` and `[]` are each a 422,
and the option type is a non-empty array, so an empty list is a compile error
before it is a round trip. Name the events you handle — `update()` below is how
you add more. An event name the platform does not publish is a 422 too, so a
typo cannot subscribe you to silence.

The URL must be `https` on a public host. A hostname that does not resolve yet
is accepted on purpose, so you can register before you publish DNS.

### Adding events to an endpoint you already have

This is the one that catches people. Register for `fax.received` alone and
that is all you will ever hear about — the outbound lifecycle events never
arrive, and nothing fails to tell you so. Add them:

```ts
await client.webhookEndpoints.update(endpoint.id, {
  events: ["fax.received", "fax.delivered", "fax.partial", "fax.failed"],
});
```

**The list REPLACES the old one**, so name every event you want, not only the
new ones. It must still name at least one: `[]` is a 422; this client never
sends `null` — a JavaScript caller's `null` is dropped from the PATCH, and
refused if nothing else was named. A PATCH that could empty the list would
otherwise reach, one request later, the every-event state a registration
refuses.

`update()` is a sparse PATCH, like `faxAccounts.update()`: it sends only the
members you pass, so changing the events leaves the URL and the switch exactly
as they were. An empty options object throws.

### Switching one off

```ts
await client.webhookEndpoints.update(endpoint.id, { active: false });
```

The fan-out stops and everything else stays: the secret, the URL, the event
list and the delivery history. `delete()` removes the endpoint instead — the
fan-out stops at once, and the deliveries survive, which is what answers "why
did our integration stop hearing about faxes?".

### Rotating the secret

```ts
const rotated = await client.webhookEndpoints.rotateSecret(endpoint.id);

await vault.put("ringivo-webhook-secret", rotated.secret);
console.log(rotated.secretPreviousExpiresAt); // roll your copy before this
```

A rotation starts a clock rather than cutting you off. **The previous secret
goes on signing for 24 hours**, and `secretPreviousExpiresAt` is the deadline;
during that window a delivery carries two signatures and `verifyWebhook()`
accepts either. So a rotation costs you no deliveries as long as your own copy
is replaced before the deadline.

### Sending a test event

Check that your server receives and verifies our webhooks without waiting for
a real event:

```ts
const test = await client.webhookEndpoints.sendTest(endpoint.id, { type: "fax.delivered" });
const result = await client.webhookTestDeliveries.wait(test);

result.status; // "delivered" (your server answered 2XX) or "failed"
result.statusCode; // what your server answered, or null if we never reached it
result.responseBody; // the first 1 KiB of that answer
result.error; // why it failed, when it did
```

We send **one** test event to that endpoint and to no other, through the same
path as a real delivery: the same signature, the same headers, the same
addresses. It is sent once and never retried. `type` is a type the endpoint
may receive, or `webhook.test` for a plain ping; leave it out and the endpoint's
first type is sent. An empty or blank `type` is refused before any request.

**The body is the published example for its type**, with a new `eventId`, the
time of the test as `occurredAt`, and `test: true`. The delivery also carries
the header `Ringivo-Webhook-Test: true`. Every id in a sample is illustrative,
so a receiver must check `test` first and answer 2XX without doing the work —
`parseMessageEvent()` reads it as `event.test` (see [Message events](#message-events)).

`sendTest()` answers with the test's result, normally `pending`. A result that
is already `failed` means the test could not be queued: send it again later.
`wait()` reads the result again every 2 seconds until it is no longer
`pending`, for at most 150 seconds — longer than the 2 minutes after which the
API marks a test with no result `failed`. Pass `{ intervalMs, timeoutMs }` to
change either. Past `timeoutMs` it throws a `WebhookTestTimeoutError`, whose
`delivery` is the last result read. Its reads count against the API's rate
limit: a 429 on a read with a `Retry-After` is waited out, for at least
`intervalMs` and inside the deadline, and every other refused read is thrown. `endpointId` names the endpoint the
test was sent to, on every result. `webhookTestDeliveries.get(id)` and
`list({ endpoint?, ids? })` read results yourself; they are kept for 7 days.

The refusals are `ApiError`s:

| Status | Why | `isRetryable()` |
|---|---|---|
| 409 | The endpoint is disabled. Nothing is sent to it, a test included. | `false` |
| 422 | `type` is not one the endpoint may receive. `source.pointer` is `/eventType`. | `false` |
| 429 | More than 5 tests a minute to this endpoint, or 5 a minute from you, or the API's own rate limit. Wait `retryAfter` seconds. | `true` |
| 503 | The limit could not be checked, so nothing was sent. Wait `retryAfter` seconds. | `true` |

`sendTest()` sends no `Idempotency-Key` and never sends a test again by itself:
every send is a new test, with a new id. It needs the scope a change to the
endpoint needs — `webhooks:write`, or `fax:write` for a fax-account-scoped
endpoint. Reading a result needs `webhooks:read`.

### What we could not deliver

`client.webhookDeliveries` is evidence of what went wrong, not a history. A
delivery that reaches you leaves no row at all: one appears when an attempt
fails, moves along the retry ladder, and is removed the moment a later attempt
succeeds.

```ts
const missed = await client.webhookDeliveries.list({ status: "dead" });
for (const delivery of missed.data) {
  console.log(delivery.eventType, delivery.eventId, delivery.statusCode, delivery.error);
}
```

**`status: "dead"` is the query this collection exists for.** Delivery is
at-least-once with a dead-letter, so "we tried and gave up" is a state that is
reached without your server ever hearing about it — this is where you learn
what an outage cost you. `pending` is everything still on the ladder. There is
no `delivered`, and asking for one is a 400.

Narrow it with `endpoint`, `eventType` and the page params, and read one row
with `webhookDeliveries.get(id)`. The body we POSTed is never published here —
only its `payloadSha256`, so an integrator who kept what they received can
prove it is what we sent. For proof that one event arrived, use your own
receipt: every POST carries `Ringivo-Event-Id`.

Reads need `webhooks:read`. A delivery borrows its endpoint's reach, so
`fax:read` lists only the deliveries of fax-account-scoped endpoints.

## Verify a webhook

Every delivery carries a `Ringivo-Signature` header. Check it before you
trust the body — this needs no client and no network:

```ts
import express from "express";
import { SIGNATURE_HEADER, SignatureVerificationError, verifyWebhook } from "ringivo";

const app = express();

// Keep the RAW bytes. `express.json()` alone throws them away, and a
// re-encoded body never verifies.
app.use(express.json({ verify: (request, _response, raw) => { request.rawBody = raw; } }));

app.post("/hooks/fax", (request, response) => {
  try {
    verifyWebhook(request.rawBody, request.get(SIGNATURE_HEADER), "whsec_...");
  } catch (error) {
    if (error instanceof SignatureVerificationError) {
      // A bare 400. Do NOT echo the message: it names which check failed,
      // which is help a forger should not get. Log it on your own side.
      return response.sendStatus(400);
    }
    throw error;
  }

  handle(request.body);
  return response.sendStatus(202);
});
```

Two rules decide whether this works:

- **Give it the raw body.** Parsing the JSON and re-encoding it before
  verifying will fail, and correctly so — key order, escaping and number
  formatting are free choices no two encoders make alike. Reach for your
  framework's raw-body accessor.
- **Answer any 2XX to accept.** Deliveries are at-least-once: dedupe on
  `eventId`, because a retry carries the same one.

`verifyWebhook()` returns nothing and throws `SignatureVerificationError` on
any failure — a stale timestamp, the wrong secret, a malformed header, or no
header at all. That last one includes whatever your framework hands over when
the header is absent (`undefined`, `null`) or arrived twice (a `string[]`), so
the one `catch` above is enough to answer 400 and never 500.
During a secret rotation the header carries two signatures and either secret
verifies, so a rotation costs you no deliveries.

## Message events

`message.received` describes a text somebody sent TO one of your numbers.
`message.sent`, `message.delivered` and `message.failed` describe a text
sent FROM one of your numbers. Verify the raw body, decode it yourself, then
parse it, set test events aside, and branch on `event.type`:

```ts
import { SIGNATURE_HEADER, SignatureVerificationError, parseMessageEvent, verifyWebhook } from "ringivo";

app.post("/hooks/messages", (request, response) => {
  try {
    verifyWebhook(request.rawBody, request.get(SIGNATURE_HEADER), "whsec_...");
  } catch (error) {
    if (error instanceof SignatureVerificationError) {
      return response.sendStatus(400);
    }
    throw error;
  }

  const event = parseMessageEvent(JSON.parse(request.rawBody.toString("utf8")));

  if (event.test) {
    return response.sendStatus(204); // a test event: its ids are samples, do not act on them
  }

  switch (event.type) {
    case "message.received": // somebody texted one of your numbers
      console.log(event.message.from, "wrote to", event.message.to, ":", event.message.body);
      break;
    case "message.sent":
    case "message.delivered":
      if (event.message.source === "phone_system" && event.message.sentBy !== null) {
        console.log(event.message.sentBy.name, "replied:", event.message.body);
      }
      break;
    case "message.failed":
      console.log("failed:", event.message.failureCause); // treat a cause you do not know as a failure
      break;
    default: // not a message event (type is null): accept it and ignore it
  }
  return response.sendStatus(204);
});
```

- **Check `event.test` first.** It is `true` on a test event sent with
  `webhookEndpoints.sendTest()` — on every variant, the `webhook.test` ping
  (an `UnknownMessageEvent`) included — and `false` on a real event. A test
  carries the published example body for its type, so every id in it is
  illustrative and names nothing of yours: answer 2XX and do nothing else.
  It is `true` only when the body's `test` member is literally `true`.
- **One variant per event type.** `event.type` tells them apart, and each
  variant carries only its own members: a received message has `receivedAt`
  and no provider ids; the three sent-message events share
  `OutboundMessageEventData`; only `message.failed` has `failureCause`.
- **Anything else is an `UnknownMessageEvent`**, whose `type` is `null` and
  which has no `message`: another event type, a type this release does not
  know yet, or a body that is not a JSON object. The type that arrived, if
  any, is `event.raw.type`.
- **To route by direction without parsing**, use
  `INBOUND_MESSAGE_EVENT_TYPES` (`message.received`) and
  `OUTBOUND_MESSAGE_EVENT_TYPES` (`message.sent`, `message.delivered`,
  `message.failed`). There is no list of all four: a receiver that read every
  type in one list as a sent message would file received texts as sent.
- **The parse never throws on content.** A member that is missing or of the
  wrong type reads `null`, and the whole body stays on `event.raw` — the same
  rule as every model here. Decide for yourself which `null` you cannot work
  without (for example, no `message.providerMessageId`).
- **`source` and `failureCause` are strings, not enums**: the API can add
  values, and a value this release does not know still reaches you.
  `FAILURE_CAUSES` lists the seven causes the API documents today, and
  `failureCause` is typed `FailureCause` or any other string. **Treat a
  cause you do not know as a failure.** The seven causes are
  `provider_refused`, `provider_unreachable`, `send_interrupted`,
  `opted_out`, `no_send_key`, `media_unavailable` and `undelivered`.
  `send_interrupted` means the send was interrupted before the carrier
  confirmed it: treat the text as not sent (rarely, it may still arrive).
  The platform never sends it again.
- **`sentBy`** is set only for a staff reply (`source === "phone_system"`),
  and its `name` can be `null`. For a message the provider never accepted,
  **`sentAt`, `providerMessageId` and `providerPartIds` are `null`**. The
  provider ids are set only on your own provider account; on any other
  account both are `null`. `providerPartIds` is `null` exactly when
  `providerMessageId` is `null`, and never `[]`.
- **On `message.received`**, `message.id` is the id
  `client.inboundMessages.get()` takes, and `receivedAt` is when it was sent.
- **Media items are described, never linked.** On `message.received`,
  `media` holds `InboundMessageMediaItem`s (`contentType`, `filename`,
  `size`). To download a file, read the message with
  `client.inboundMessages.get(message.id)`: its items carry a link (see
  "Downloading the media of a received MMS" below). On the three outbound
  events it holds
  `OutboundMessageMediaItem`s (`contentType`, `size`), with no filename.
  `size` is in bytes.
- **A redelivery carries the values its event was built with.** An event
  built before the API's 0.23.0 messaging change still has the old values
  when it is delivered again: `bytes` and `encoding` on a media item (`size`
  then reads `null`; the old members stay on `raw`), the causes
  `outcome_unknown` and `submission_interrupted` (they arrive as plain
  strings; treat them as `send_interrupted`), and `providerPartIds: []`
  (reads `[]`).
- Deliveries are at least once, and the three outbound events can arrive in
  any order. Dedupe on `event.eventId`, or on the pair (`message.id`,
  `event.type`). Never on the message id alone: that would drop the
  `message.delivered` or `message.failed` that follows the `message.sent` of
  the same message.

## Customers

`client.customers` lists the businesses you sell to, reads one, creates,
changes and deletes them, and gives one a phone system.

### Set up a customer, its phone system and a number

These calls, in this order. Use a credential issued for your whole account,
with `customers:read`, `customers:write`, `numbers:read`, `numbers:assign` and
`numbers:route`. [`examples/create-customer.ts`](examples/create-customer.ts)
is the same flow as a script you can run.

```ts
// 1. Where you may place a customer: the values a create takes.
const [us] = await client.regions.list(); // { country: "US", options: [{ value: "partner_default", … }, …] }

// 2. The customer. Synchronous: it exists when this resolves, with no phone system.
const customer = await client.customers.create({
  name: "Acme Dental",
  country: "US",
  addressLines: ["233 S Wacker Dr"],
  city: "Chicago",
  region: "IL",
  postalCode: "60606",
  timeZone: "America/Chicago",
  dataResidencyCountry: us.country,
  regionPreference: "partner_default",
});

// 3. Its phone system. Every setting is optional; domainLabel becomes the
//    customer's `code` and the first label of the domain its users sign in with.
await client.customers.enablePbx(customer.id, { domainLabel: "acme-dental" });

// 4. The build runs in the background: wait until it is active (or failed).
const ready = await client.customers.waitForPbx(customer.id);
if (ready.provisioningState !== "active") throw new Error("the phone system was not built");

// 5. A number you hold, by its E.164 form (buy numbers in the portal)...
const [number] = (await client.phoneNumbers.list({ e164: "+13025550100" })).data;

// 6. ...given to the customer, and pointed at its phone system.
await client.phoneNumbers.assign(number.id, customer.id);
await client.phoneNumbers.route(number.id);

// 7. The phone system learns the number ("Add to PBX") and where it rings; `pending` until the write lands.
await client.pbxNumbers.create({ phoneNumberId: number.id, destination: { type: "user", user: "101" } });
```

**A number with no destination is not answered.** Name one in step 7, or
later with `pbxNumbers.update(id, { destination })`: a user, an AI agent, an
auto attendant, a voicemail box, a call queue, a conference bridge or a
forward to an outside number. An update answers 202 with your request in
`destinationChange` until the phone system shows it; it is safe to send again,
so the client resends it after a 5xx. A failed add carries the reason in
`stateDetail`; `pbxNumbers.retry()` re-drives it.

**The service address is checked**, as one postal address, and the customer
keeps the corrected spelling: read `addressLines` off the answer. An address
that cannot be confirmed is an `UnprocessableEntityError` whose
`errors[0].source.pointer` is `/data/attributes/addressLines` and whose
`detail` says what is wrong. Send `city`, `region` and `postalCode` when you
have them. `dataResidencyCountry` can never change after the create.

**A create is sent once.** The API takes no `Idempotency-Key` on it, so the
client does not resend it on a failure: a lost answer may hide a customer that
was made. If a create fails with no answer, look the customer up by name or
`code` before you send it again. The same holds for `enablePbx()`, whose second
attempt would answer `ConflictError` `Phone system already enabled`.

`update()` is a sparse PATCH of `name`, `timeZone` and the phone system
settings. `delete()` and `removePbx()` answer as soon as the change is
accepted, and finish the phone system's removal in the background. Both are
refused with a `ConflictError`, and nothing changes, while the phone system
still holds numbers, users or SIP trunks; `errors[0].title` and `detail` say
what to remove first.

### Reading customers

```ts
for await (const clinic of client.customers.list()) {
  console.log(clinic.name, clinic.code, clinic.pbx, clinic.effectiveRegion);
}

const found = await client.customers.list({ code: "acme-dental" }); // the domainLabel chosen above
const [clinic] = found.data;
```

**A customer's `id` is what the other resources take as `customer`** —
`client.pbx.callRecords.list({ customer })`, `pbx.subscribers.list` and
`pbx.devices.list`, the fax-account calls, and `phoneNumbers.assign()`.
`code` is unique on the platform, so it finds one customer or none; it is made
from the customer's name, and you may choose it once, with `enablePbx()`'s
`domainLabel`.

`ids` reads several customers by id in one request, and combines with `code`.

**An account-wide credential only.** `customers:read` and `customers:write`
ride a credential issued for your whole account. A credential issued for one
customer never holds them: they are dropped when the token is minted.

`pbx` says whether the customer has a phone system. When it is `false`,
`residential`, `callLimit`, `callLimitExternal`, `transports` and
`provisioningState` are all `null`. The order of `transports` is data: it is
the order the transports are offered in DNS, first preferred. A customer that
is not on your account answers **404**, not 403.

### The app page in your customers' phone apps

An app page is one web page of yours, shown as an entry in the menu of the
iOS app, the Android app and the web phone. It has an address (`url`), a menu
label (`label`) and an icon (`icon`, a Material icon name). Set it for a
customer, and every user of that customer with no page of its own sees it,
unless your provider set a page for many customers, which outranks it. Set it
for one subscriber,
and that page outranks the customer's for that user, which is how you show a
page to one user first.

```ts
await client.customers.setAppPage(customer.id, {
  url: "https://app.example.com/phone",
  label: "Missed calls",
  icon: "call_missed",
});

// One user only:
await client.pbx.subscribers.setAppPage(subscriber.id, {
  url: "https://app.example.com/phone",
  label: "Missed calls",
});

// A few seconds later: what the apps show, and where it comes from.
const page = await client.customers.getAppPage(customer.id);
console.log(page.effective?.url, page.source, page.complete);

await client.pbx.subscribers.clearAppPage(subscriber.id); // back to the customer's page
```

**Your page signs its users in itself.** The apps load the address as you set
it and give your page nothing about the user. Use your own sign-in on the
page. Never put a secret in the address: anyone can read it. A value of your
own in it, such as your own customer id, is a hint only. To match a signed-in
user to a phone user, read `client.pbx.subscribers.list()`: each subscriber has
its extension, its email and its customer.

A set replaces the whole page. The body is flat JSON, and `icon` is left off
when you do not name it (the API then uses `open_in_new`). The API says a
repeated set changes nothing, so the client resends a set on a transient
failure, like an update, the 502 that says the phone system failed part way
included. A `ConflictError` titled `Change in progress` is not resent, and
`isRetryable()` is `false` for it ("Retrying from a queue" says how to match
it): send it again yourself in a moment. A refused address or label is an
`UnprocessableEntityError` whose `errors[0].source.pointer` names it (`/url`,
`/label`), and nothing is written: for `url`, an IP address as the host, a
user name or password, and `[` or `]` (also percent-encoded) are each refused,
and the `detail` says why.

**The answer of a set is an echo, not a read.** It is what was written:
`complete` is always `true` there, and `effective` is the page you sent. A
page your provider set for many customers (`source` `default`) outranks yours,
and only `getAppPage()` shows that. The phone system applies a change a few
seconds after it answers, so read the page a few seconds later and compare
`page` with what you sent: `complete` is `false` until the three apps hold the
same page.

`page` is the page set for that customer or subscriber itself, `null` when it
has none. `effective` is what the apps show, and `source` says where it comes
from (`subscriber`, `role`, `customer` or `default`). Setting and clearing need
`pbx-app-pages:write`, on a credential for your whole account; reading needs
`pbx-app-pages:read`.

**A page for one role.** Set a page for the users of one role of a customer,
such as every `Office Manager`. It outranks the customer's page for those
users; a subscriber's own page still outranks it. With a role page and no
customer page, only the users of that role get the entry. The role is
spelled as `pbx.subscribers` shows it in `scope`, and the client puts it in
the path for you (`Office Manager` goes out as `Office%20Manager`). A role
the API does not know is a `NotFoundError` (`No such role`) whose `detail`
lists the roles. The body, the answer, the errors and the resend are those of
the customer's page. A role page shows only in an app that sends the user's
role when it reads its settings.

```ts
await client.customers.setRoleAppPage(customer.id, "Office Manager", {
  url: "https://app.example.com/managers",
  label: "Clinic overview",
  icon: "dashboard",
});

const page = await client.customers.getAppPage(customer.id);
page.roles; // ["Office Manager"]: the roles with a page of their own

await client.customers.clearRoleAppPage(customer.id, "Office Manager");
```

## Phone numbers

`client.phoneNumbers` reads your inventory and moves numbers: `assign()` gives
one from your pool to a customer (`numbers:assign`), `route()` points it at
that customer's phone system, or at one of its fax accounts or SIP trunks
(`numbers:route`). `unroute()` and `unassign()` undo them, in that order.

```ts
const number = await client.phoneNumbers.get(numberId);
number.customerId; // the customer that holds it, or null while it is in your pool

await client.phoneNumbers.route(number.id, { targetType: "fax", faxAccount: faxAccountId });
```

Nothing moves in one call. A routed number moves to another customer in four
steps — `unroute()`, `unassign()`, `assign()`, `route()` — and the gap in the
middle is real. A refused step is a `ConflictError` whose `errors[0].title`
names the state (`Already assigned`, `Not routable`, `Still routed`, …).

`update()` sets your own note on a number, up to 255 characters, and `null`
or `""` removes it. The note is the one thing it changes. A credential issued
for one customer cannot change a note, and never reads one (`notes` is
`null`). It needs `numbers:assign`.

```ts
const number = await client.phoneNumbers.update(numberId, { notes: "Main line and 911" });
number.notes; // "Main line and 911"
```

`setOutboundCallerName()` sets the name that people see when a number calls
them (CNAM), and `removeOutboundCallerName()` removes it. Both need
`numbers:update`, a scope that does nothing else.

```ts
await client.phoneNumbers.setOutboundCallerName(numberId, "Harbor Dental");
(await client.phoneNumbers.get(numberId)).outboundCallerName; // "HARBOR DENTAL"
```

- **The rules for a name:** 1 to 15 characters; letters, digits, spaces and the
  marks `. , & - '`; at least one letter. Spaces at either end are removed, two
  or more spaces together become one, and a curly apostrophe becomes a straight
  one. We save capital letters, because phones show capital letters. Another
  name is an `UnprocessableEntityError` on `/name`.
- **A number on your own carrier and a number that has text messaging only
  cannot have a name:** a `ConflictError` with `code`
  `outbound_caller_name_not_available`. A toll-free number can have one. A
  remove is never refused this way.
- **The name stays on the number** when you take the number back from its
  customer or assign it to another customer.
- Both are safe to send again: the name that the number has changes nothing,
  and a remove resolves also when the number had no name.
- A credential issued for one customer cannot set or remove the name (403), and
  it reads `outboundCallerName` on that customer's numbers.

## Verified caller IDs

A verified caller ID is a number that one of your customers does not hold
here, but may show as its caller on outbound calls, because a code sent to
that number proved it. There are three steps: add the number, send a code,
enter the code.

```ts
const callerId = await client.verifiedCallerIds.create({
  customer: customer.id,
  e164: "+15105550119",
  label: "Oakland office",
  rightToUseConfirmed: true,
});

await client.verifiedCallerIds.sendCode(callerId.id, { codeMethod: "call" });
// The person at the number hears a 6-digit code.

const verified = await client.verifiedCallerIds.verify(callerId.id, { code: "407193" });
verified.state; // "verified"
verified.phoneSystemListState; // null until the phone-system list step is live; then "pending", then "active"
```

**Add.** `create()` adds the number `unverified` and sends nothing. The number
is a North American number, `+1` and 10 digits. `rightToUseConfirmed: true`
is required: it records that the customer has the right to use the number.
These are refused with an `UnprocessableEntityError` whose `code` says why:
not `+1` and 10 digits, or a `+1 900` number (`validation_failed`); one of
the customer's own numbers (`number_already_yours`); a number held for
another account (`number_not_available`); a customer at its limit of caller
IDs (`caller_id_limit_reached`, 25 by default). The same number twice for one
customer is a `ConflictError` `caller_id_exists`, and its
`errors[0].meta.verifiedCallerId` is the id of the first one. A create takes
no `Idempotency-Key`, so the client sends it once.

**Send a code.** `sendCode()` sends a 6-digit code by an automated call
(`call`) or a text message (`text`). For a number that a phone menu answers,
`extension` gives the keys to press (`ww2` waits one second, then presses 2).
Send it again with the other method when the first did not reach the number.
A code costs money, so the API requires an `Idempotency-Key`: the client
sends yours, or a fresh UUID, and the same key on each retry, so a retry
never sends a second code. `idempotentReplay` is `true` on an answer the API
replayed. The limits are 1 code to a number each 60 seconds, 5 to a number
each day, 20 for a customer each day and 100 for your account. A request past
a limit is a `RateLimitError` (`code` `rate_limited`, `errors[0].meta.limit`
names the limit): the client waits a `Retry-After` of up to 60 seconds and
sends it again, and throws a longer one at once with `retryAfter`. A
`verified` caller ID gets no new code (`ConflictError`
`caller_id_already_verified`). A number the code cannot reach this way is an
`UnprocessableEntityError` `code_not_deliverable`: use the other method.

**Enter the code.** `verify()` takes the code as a string, so a leading zero
is kept. A wrong code is an `UnprocessableEntityError`
`verification_code_wrong`, and `errors[0].meta.attemptsLeft` says how many
tries are left. After 5 wrong codes, or 10 minutes, the code is closed: a
`ConflictError` `verification_code_closed` says to send a new code. The API
asks for the same request again after a 502 (no try was used) and a 503 (the
number is verified, and the phone system was not told yet), so the client
sends `verify()` again on those, as it does after no answer. A repeat on a
`verified` caller ID answers it again. A resend after no answer can use a
second try of a code that was wrong.

**Remove.** `delete()` refuses a number that users of the phone system still
show: a `ConflictError` `caller_id_in_use`, with
`errors[0].meta.subscriberCount`. `subscribers()` lists those users; change
their caller ID in the phone system first. An empty list means the delete
can go. `update()` changes the label only.

## Your own carrier: BYOT trunks and outbound routes

A BYOT ("bring your own trunk") trunk is a SIP trunk between this platform
and your own carrier. An `outbound` trunk takes your customers' calls to your
carrier's `peers`. An `inbound` trunk takes calls from your carrier's
`sources`. A trunk uses the shared addresses of its direction, unless you
create it with `dedicatedAddresses: true`: then it has two addresses of its
own, one in each region (`addresses`): give both to your carrier. The shared
addresses are offered only where your provider's edges of that direction
take them, and an outbound trunk on them needs a `username` and a
`password`.

```ts
const trunk = await client.byotTrunks.create({
  name: "Example carrier",
  direction: "outbound",
  dedicatedAddresses: true,
  transport: "tcp",
  peers: [{ host: "sip.carrier.example" }],
  calledNumberFormat: "+e164",
  callingNumberFormat: "+e164",
});
console.log(trunk.addresses); // [{ region: "us-east", address: … }, { region: "us-west", … }]
```

`transport` is the trunk's one SIP transport (`udp`, the API's default,
`tcp` or `tls`), for every peer. An outbound TLS trunk checks your carrier's
certificate; `skipCertificateCheck: true` turns that check off for a carrier
with a private or self-signed certificate. `hostname` is the trunk's name.

A create carries an `Idempotency-Key`, which the API requires: yours, or a
fresh UUID, and the same key on each retry, so a retry never makes a second
trunk. `direction` and `dedicatedAddresses` never change.
`peers`, `skipCertificateCheck` and the two header lists are for an outbound
trunk, and `sources` is for an inbound one; an inbound trunk can ask your
carrier for digest authentication with a `username` and a `password`. An `update()` sends only the members you name; a list
you send replaces the stored one; `password: null` removes the password, and
`username: null` removes both. The password is never read back: `hasPassword`
says whether one is set. A trunk that a route or the emergency route names
cannot be deleted (`ConflictError` `byot_trunk_in_route`, with
`errors[0].meta.routes`, or `byot_trunk_in_emergency_route`).

An **outbound route** sends the calls to numbers that start with a prefix to
1 to 4 entries, tried in order. An entry is the id of one of your outbound
trunks, or the API's name for your provider's own termination (your
provider's API reference spells it). A call takes the route with the longest
prefix of the number, then the default route (the empty prefix). With no
route, a call goes to your provider's own termination.

```ts
await client.outboundRoutes.create({ prefix: "1629", entries: [trunk.id] });

const check = await client.outboundRoutes.check("+16292589668");
check.prefix; // "1629"
check.entries; // [{ kind: "trunk", trunkId: trunk.id, name: "Example carrier", active: true }]

// Keep every prefix route in step with your own system, in one request:
const result = await client.outboundRoutes.replace([
  { prefix: "1629", entries: [trunk.id] },
  { prefix: "1415", entries: [trunk.id], note: "Bay Area" },
]);
console.log(result.created, result.changed, result.deleted, result.unchanged);
```

`check()` changes nothing: it tells you the route a number takes now, and
whether each entry is tried now (`active`). `replace()` replaces every route
that has a prefix with the list you send; a route you leave out is deleted,
so `replace([])` deletes them all. The default route is not touched. One
refused item (an `UnprocessableEntityError` whose `source.pointer` names it,
such as `/data/3/attributes/prefix`) changes nothing. `911`, `933` and the N11
codes never take a route.

The **emergency route** says where your 911 and 933 calls go: up to 4
entries, tried in order, each an ACTIVE outbound trunk of yours or your
provider's own emergency carrier, by the API's name for it.
`getEmergencyRoute()` answers `null` when you have none; your 911 and 933
calls then go to your provider's emergency carrier. `setEmergencyRoute()`
sets the whole route, and `deleteEmergencyRoute()` removes it.

```ts
await client.outboundRoutes.setEmergencyRoute({ entries: [trunk.id], callerFormat: "e164" });
```

Trunks and routes take a credential for your whole account: one issued for a
customer gets a 403.

## Microsoft Teams calling

A customer's Teams users make and get phone calls on this platform. First
turn Teams calling on for the customer, and have its Microsoft admin approve
it; then connect Teams users to extensions of the customer's phone system, or
send numbers straight to Teams with a Teams trunk.

```ts
const connection = await client.teamsConnections.create({ customer: customer.id });
// read it until status is "waiting_for_admin"
await client.teamsConnections.sendConsentLink(connection.id, { adminEmail: "it@clinic.example" });
// the admin approves four permissions; read it until status is "ready"

// Teams rings with the desk phone on extension 102:
await client.teamsPbxUsers.create({ teamsConnection: connection.id, teamsUser: "dana@clinic.example", extension: "102" });

// Or a number straight to a Teams auto attendant, with no phone system:
const trunk = await client.teamsTrunks.create({ teamsConnection: connection.id, name: "Main", emergencyNumber: "+14155550100" });
// read it until status is "ready"
await client.teamsTrunkUsers.create({
  teamsTrunk: trunk.id,
  teamsUser: "main-menu@clinic.example",
  kind: "auto_attendant",
  defaultNumber: "+14155550100",
});
```

**Every create and delete answers 202.** A create answers the resource
`setting_up` and a delete answers it `removing`: the work runs after the answer. Read it again
until `status` is `ready`, or until a read is a `NotFoundError` (the removal is
done). A delete answered 204 was already done and resolves to `null`.
`failed` means a step stopped; support has the details.

**The creates are sent once**: the API takes no `Idempotency-Key` on them,
and a second create is a `ConflictError` (`teams_connection_exists`,
`teams_pbx_user_exists`, `teams_trunk_user_exists`). `sendConsentLink()` sends
an `Idempotency-Key` (yours, or a fresh UUID), the same on every retry, so the
admin gets no second email; `idempotentReplay` is `true` on a replayed answer.
The deletes, `teamsTrunks.update()` and the reads are resent like any read.

**A Teams trunk** sends numbers straight to Teams: to a person, an auto
attendant or a call queue. It is also a SIP trunk, read only on `sipTrunks`.
`emergencyNumber` is the number every 911 and 933 call of the trunk shows (one
of the customer's numbers with an E911 address), or `null` (also when left
off) for the caller ID of each call: then a 911 call from a number with no E911
address is an unregistered 911 call, and each one costs a fee.
`teamsTrunks.update()` changes it and nothing else. Each Teams
trunk user costs a monthly fee from `readyAt` until its removal is done.

Use a credential of your own account with `teams:read` and `teams:write`: a
credential issued for one customer gets a `PermissionDeniedError`.

## Call records, subscribers, devices and click-to-dial

`client.pbx` is your customers' phone systems: who holds which extension,
what their phones have registered, what was called — and asking one of
those phones to place a call.

```ts
const clinic = "0198c4a1-4d5e-7f60-a172-3c4d5e6f7081";

const page = await client.pbx.callRecords.list({
  customer: clinic,
  startedAfter: "2026-09-01T00:00:00Z",
  startedBefore: "2026-09-30T23:59:59Z",
  direction: "inbound",
});

for (const call of page.data) {
  console.log(call.startedAt, call.fromNumber, call.answeringExtension, call.durationSeconds);
}
```

**A `*Number` member is E.164 or `null`** — `fromNumber`, `toNumber` and
`dialedNumber` carry `+14075550101`, never an extension, a dial code or a star
code. An extension is in `fromExtension`, `routedByExtension` or
`answeringExtension` instead.

**Ask for the extended tier with `fields`.** `vendorId`, `origCallId`,
`termCallId`, `byAction`, `terminatedTo`, `codec`, `hostname`, `rawFromUri`,
`rawFromUser`, `rawToUser` and `rawRequestUser` are the phone system's own raw
values, served only when named. A sparse fieldset NARROWS rather than adds, so
name the standard members you still want beside them:

```ts
const raw = await client.pbx.callRecords.list({
  fields: ["direction", "startedAt", "vendorId", "terminatedTo"],
});
```

**Name a date range unless you mean the last two months.** The phone system
keeps one table per month, and your range picks which of them are opened at
all — so with no range you get the current month and the previous one, not
everything. A range wider than 13 months is refused with a 400.

**A record the phone system hides is left out of the list and served by
`get()`.** That asymmetry is its own portal's, not ours. Pass
`includeHidden: true` to put them back into a listing.

`direction` is `inbound`, `outbound` or `internal`; a word outside those is a
400 rather than an empty page. On a record you read back, though, `direction`
and `disposition` are both plain strings — the switch records one integer
carrying the pair, and one it has no word for arrives as its own digits.
Compare against the values you know rather than assuming there are no others.

**`recordingStatus` says where the call's recording stands:** `none`,
`processing`, `available` or `failed`. `available` means a recording is held;
it is not itself the audio — fetch it with `recordings(call.id)`, below.
`transcriptStatus` does the same for the transcript (`none`, `requested`,
`processing`, `available` or `failed`), and is `null` unless your credential
holds `pbx-transcripts:read`. Both are plain strings, like `direction`.

**`hasRecording` is deprecated in 0.15.0** (your editor strikes it through).
It is `true` exactly when `recordingStatus` is `available`, so it cannot tell
"on its way" from "never recorded" from "lost". Read `recordingStatus`
instead. The API still serves the old member until a later, announced release.

### Recordings and transcripts

```ts
for (const recording of await client.pbx.callRecords.recordings(call.id)) {
  console.log(recording.id, recording.duration, recording.contentType, recording.contentUrl);
}

for (const transcript of await client.pbx.callRecords.transcripts(call.id)) {
  console.log(transcript.id, transcript.status); // "ready", "pending" or "not_requested"
}
```

Both answer every **capture** of one call — a call can have more than one,
because the phone system's own capture id is `(call id, ccc id)` — and
neither is paginated: this is the captures of one call, bounded by its two
legs, never a walk over a growing table, so there is no `after`/`before`
cursor and nothing beyond the array you get back.

`recording.contentUrl` is a signed, time-limited link minted fresh on every
call. Do not cache it past its `expiresAt` or hand it to anyone else —
whoever holds the URL can fetch the audio with no further authorization. A
transcript has no link: its words are its `segments`.

**Save a recording with the extension its `contentType` names.** New
recordings are `audio/webm` (two-channel Opus: the first channel is the call's
first leg, the second the other party). Older ones may still be `audio/wav`.
Do not assume `.wav`.

`recording.callRecordId` and `transcript.callRecordId` name the ONE call
record the capture belongs to — the leg the phone system recorded. It need not
be the record you listed it through, and it is `null` when that record is in a
domain your credential cannot read or is not written yet.
`recording.recordingStatus` is always `available`, and
`transcript.transcriptStatus` uses the call record's vocabulary. It differs
from `transcript.status` in one case: after a request that ended without
words, `status` is `not_requested` (you may ask again) and `transcriptStatus`
is `failed`.

**0.16.0 removed `transcript.provider` and `transcript.model`.** The API
stopped sending them on 2026-10-01: which speech-to-text service made a
transcript is not part of it. Remove every read of them. Nothing replaces
them.

**0.16.0 also changed the transcript and the recording.** A `Transcript` has
a `channels` list — who is on each channel of a two-channel recording — and
each `TranscriptSegment` has a `channel` (0 or 1; 0 on a mono recording).
`cccId`, `byteSize`, `sha256`, `contentUrl` and `expiresAt` are removed from
`Transcript`, and the transcript download is gone: read `segments` instead.
`cccId` is removed from `Recording`. `Transcript.status` is deprecated: read
`transcriptStatus`. Faxes: `send()`, `cancel()`, `mediaLink()` and
`thumbnailLink()` now ask for JSON:API, and `MediaLink` gains `id`, `kind` and
`contentType` (`null` when an older server answers). Code that reads a removed
field, or BUILDS a `MediaLink` or `Transcript` value itself, no longer
type-checks: remove the reads, and add the new members (`null` is allowed).

`transcripts()` answers one item per **recording**, not one per transcript
that exists: a capture with no words yet still appears here, as a
`Transcript` with `transcriptStatus` of `none` or `requested`, no `segments` and
no `channels`, so you can tell "no transcript yet" from "no recording at all".
Needs `pbx-call-records:read` to fetch the call at all, and
`pbx-transcripts:read` — a separate grant, because the words of a call are
searchable and cheap to mine at scale in a way the call log itself is not —
to see whether anyone spoke.

#### Asking for a transcript, and reading its turns

```ts
import { TranscriptionCappedError, TranscriptRequestLimitedError } from "ringivo";

try {
  await client.pbx.callRecords.requestTranscript(call.id, recording.id);
} catch (error) {
  if (error instanceof TranscriptionCappedError || error instanceof TranscriptRequestLimitedError) {
    console.log("try again in", error.retryAfter, "seconds");
  } else throw error;
}

// later, or when the pbx.transcript.created webhook arrives:
const transcript = await client.pbx.callRecords.transcript(call.id, recording.id);
for (const turn of transcript.segments ?? []) {
  console.log(turn.speaker, turn.start, turn.text);
}
```

`requestTranscript()` returns at once. A 202 is a `pending` transcript; a
capture already transcribed answers the `ready` one and starts nothing new,
so it is safe to repeat. It needs `pbx-transcripts:write`. The refusals are
typed: `RecordingAudioMissingError` (409 — no audio for that capture),
`TranscriptionCappedError` (429 — the daily budget is spent; it resets at
00:00 UTC) and `TranscriptRequestLimitedError` (429 — the call was asked
about too often, 3 times a day by default across all of its captures). Both
429s carry `retryAfter` in seconds.

`transcript()` reads one capture with its `segments`, the turns of the
conversation, and its `channels`:

```ts
for (const { channel, party, role } of transcript.channels ?? []) {
  console.log(channel, party, role); // 0 "105" "callee", 1 "+15125550100" "caller"
}
```

`party` is an extension or an E.164 number. `role` is `caller` or `callee`,
and is absent when the call record does not say. **Which side is on which
channel is not fixed**, so read `role`; do not assume channel 0 is the
caller. `channels` is `null` where it is not served (the list and the
`requestTranscript()` answer) and `[]` for a one-channel recording. Until the words are ready it is a 404 whose `code` says why:
`transcript_not_requested`, `transcript_pending` or `transcript_failed`.

#### Waiting for a recording: webhooks, or polling the status

A recording lands about a minute after the call ends, and a transcript later
still. There are two ways to learn that it is ready.

**Webhooks (preferred).** Subscribe an endpoint to `pbx.recording.created`
and `pbx.transcript.created` (see [Webhook endpoints](#webhook-endpoints)).
The event body names what arrived but carries no link to it. Read its
`callRecordId` and ask for the media:

```ts
const event = JSON.parse(rawBody); // after verifyWebhook()
if (event.type === "pbx.recording.created") {
  const { callRecordId, callId } = event.data;
  const recordings =
    callRecordId !== null
      ? await client.pbx.callRecords.recordings(callRecordId)
      : null; // the call record was not written yet: list({ callId }) finds it
}
```

`callRecordId` and `contentType` are new in these payloads, so they are
**camelCase only**: they have no snake_case twin. The older members still carry
both spellings during the naming transition window (`callId` and `call_id`, for
example); read the camelCase ones.

**Polling.** If you cannot receive webhooks, read the call record again until
`recordingStatus` settles:

```ts
let record = await client.pbx.callRecords.get(call.id);
for (let i = 0; i < 20 && record.recordingStatus === "processing"; i++) {
  await new Promise((resolve) => setTimeout(resolve, 30_000));
  record = await client.pbx.callRecords.get(call.id);
}

if (record.recordingStatus === "available") {
  const recordings = await client.pbx.callRecords.recordings(call.id);
} else if (record.recordingStatus === "failed") {
  // not here 15 minutes after the call ended; treat it as lost
} else {
  // "none": nothing was recorded
}
```

`failed` is not final: if a slow conversion completes later, the recording
lands, the status becomes `available` and `pbx.recording.created` is sent
as usual. Poll `transcriptStatus` the same way after `requestTranscript()`: it
moves from `requested` to `processing` to `available` or `failed`.

### Voicemail

```ts
import { writeFile } from "node:fs/promises";

const mailbox = await client.pbx.voicemails.list(subscriber.id, { state: "new" });
for (const voicemail of mailbox.data) {
  console.log(voicemail.key, voicemail.fromNumber, voicemail.recordedAt, voicemail.transcriptStatus);
}

const voicemail = await client.pbx.voicemails.get(subscriber.id, mailbox.data[0]!.key!);
if (voicemail.transcriptStatus === "available") {
  console.log((await client.pbx.voicemails.transcript(subscriber.id, voicemail.key!)).text);
}
await writeFile(`${voicemail.key}.wav`, await client.pbx.voicemails.download(voicemail));
```

A voicemail lives under its subscriber, so every call names the subscriber
first; its id is from `client.pbx.subscribers`. `key` is the voicemail's file
name without `.wav`, and it does not change when the message is saved or
deleted. A copy that a forward put in a second mailbox has the same `key`
there, so name a voicemail by the subscriber AND the key.

**We keep no copy.** Every call reads the mailbox from the phone system, so a
list is what the mailbox holds now. When the phone system does not answer, the
API answers **503** with `code === "voicemail_source_unavailable"` and a
`Retry-After`. These are reads, so the client sends them again by itself (see
"Retries"); the last refusal is thrown as an `InternalServerError` with
`retryAfter`.

`list()` is **not paged**: a mailbox is read whole, newest first, up to 200
messages in each state, and `mailbox.truncated` is `true` when a state held
more. `state` is one word, a comma list or an array: `new`, `saved` and
`deleted` (in the trash, for one or two nights); left off, all three. A list
item has no link: read one with `get()`.

`get()` answers `contentUrl`, a signed link to the `audio/wav` file for five
minutes. Every read makes a new link and an audit entry. `download()` follows
the link with **no `Authorization` header**, as `faxes.media()` does, so your
token never travels with it. A 404 with `code === "voicemail_not_found"` means
the mailbox holds no voicemail with that key now.

**The transcript.** `transcript()` reads our own transcript of the message as
a `VoicemailTranscript`: `text` is plain text with no speaker labels (a
voicemail is one speaker), and an empty string when nobody spoke; `language` is
a BCP 47 tag (`en-US`); `createdAt` is when we made it. There is one only when
the voicemail's `transcriptStatus` is `available`; for `none` the call throws a
`NotFoundError` with `code === "voicemail_transcript_not_found"`. A new message
can be transcribed about a minute after it was left, and the
`pbx.voicemail_transcript.created` webhook says when. The phone system's own
transcript is never served.

#### After a voicemail webhook: ask the server that has the change first

The `data` of each voicemail webhook (`pbx.voicemail.created`, `.saved`,
`.deleted`, `.purged` and `pbx.voicemail_transcript.created`) can carry
`pbxHost`, the phone system server that has the change first. Send it back, as
it is:

```ts
const event = JSON.parse(rawBody); // after verifyWebhook()
if (event.type === "pbx.voicemail.created") {
  const { subscriberId, key, pbxHost } = event.data;
  const voicemail = await client.pbx.voicemails.get(subscriberId, key, { pbxHost });
}
```

`pbxHost` is a host name or `null`, and a body made before the API sent it has
no such member: read that as `null`. `get()`, `transcript()`, `save()` and
`delete()` take it in their last argument, beside the per-call options
(`VoicemailRequestOptions`); `null` and `undefined` send no parameter.
`download()` follows the link and needs none.

**You never need it.** With none, or an empty one, we ask the customer's primary
server. It chooses which server we ask first, and never what the answer is. A
host name that is not one of our servers now is ignored, so an old webhook
never makes a request fail. A value that is not one host name is refused with a
400: letters, digits, `.` and `-`, at most 253 characters.

`list()` does not take it: the list always reads the customer's primary server.
So for a moment after a save or a delete with `pbxHost`, the list can still
show the message where it was.

#### Saving and deleting a voicemail

```ts
const saved = await client.pbx.voicemails.save(subscriber.id, key); // new or deleted -> saved
await client.pbx.voicemails.delete(subscriber.id, key); // -> deleted (the trash)
```

`save()` moves a message to the saved folder, as the phone's own save does,
and restores a `deleted` one from the trash. `delete()` moves it to the trash:
its `state` becomes `deleted`, and the phone system removes it one or two
nights later. Until then, `save()` restores it. Nothing is removed at once.

The API moves the message, then reads the mailbox again, and answers what the
mailbox shows: `save()` resolves to the `Voicemail` (as a list item: no link,
no turns) and `delete()` to nothing (204). When the mailbox still shows the
message where it was, or the phone system did not answer, the API answers
**503** `voicemail_source_unavailable` with a `Retry-After`. Both are safe to
send again, so the client resends them by itself, as it does a read. A 404
`voicemail_not_found` on a restore means the phone system has already removed
the message from the trash.

A call and its voicemail point at each other. `callRecord.voicemailKey` is the
`key` to pass to `pbx.voicemails.get(callRecord.toSubscriberId, key)`; it is
`null` unless the call ended at a mailbox's voicemail recorder, and it is a
pointer, not a proof (a caller can hang up before the tone: the read answers
404 `voicemail_not_found`). `voicemail.callRecordId` is the id for
`pbx.callRecords.get()`, and `null` when we hold no record of that call.

Reading needs `pbx-voicemails:read`; saving and deleting need
`pbx-voicemails:write`, which includes the read. A credential for one customer
can hold either.

### Shared contacts

A customer's shared contacts are the names its users' phone apps show for a
number.

```ts
const contact = await client.pbx.contacts.create({
  customer: clinic,
  firstName: "Ada",
  lastName: "Lovelace",
  workNumber: "+15105550119",
});

await client.pbx.contacts.update(contact.id, { mobileNumber: "+15105550142", email: null });

const known = await client.pbx.contacts.list({ customer: clinic, number: "+15105550142" });
console.log(known.data[0]?.lastName);

await client.pbx.contacts.delete(contact.id);
```

A contact has a first name or a last name, and up to four numbers in E.164:
`workNumber`, `mobileNumber`, `homeNumber` and `faxNumber`. A name takes no
`<`, `>`, `"`, `=` or `\`, and no HTML character reference such as `&quot;`;
`O'Brien` and `Smith & Sons` are fine. `update()` changes only the fields you
name, and `null` clears one. A contact that one user keeps
for itself is not on this list.

**A write answers with the contact as the phone system holds it**, so there is
no need to read it again. `list()` and `get()` follow the phone system a few
seconds behind: right after a `create()`, `get()` can be a `NotFoundError`.

**A `create()` is safe to repeat with its key.** Each call sends an
`Idempotency-Key`, yours (`idempotencyKey`) or a fresh UUID, and the same one on
every resend, so a lost answer adds no second contact. To repeat a create
yourself, pass your own key and keep it with the job. A contact that is the same
in every name, every number and the email address as one that the customer has is
a `ConflictError` with `code` `contact_exists`.

A 503 with `code` `phone_system_unavailable` changed nothing. After a 504
`destination_not_confirmed` nobody knows yet whether the change was applied: send
the same call again, a `create()` with the same key. A 500 `internal_error` is
refused again until the API is repaired, so it is not resent.

Reading needs `pbx-contacts:read`, and a change needs `pbx-contacts:write`. A
credential for one customer can hold either.

### Who is on the phone system, and what is registered

```ts
const people = await client.pbx.subscribers.list({ customer: clinic, search: "perkins" });
for (const person of people.data) {
  console.log(person.user, person.displayName, person.kind);
}

const [person] = people.data;
if (person) {
  const phones = await client.pbx.devices.list({ subscriber: person.id, registered: true });
  for (const phone of phones.data) {
    console.log(phone.aor, phone.userAgent, phone.registrationExpiresAt);
  }
}
```

**`kind` says what a subscriber is.** A phone system holds people and
machines. `kind` is `user` for a person, and otherwise one of
`auto_attendant`, `call_queue`, `ai_agent`, `conference`, `department`, `site`,
`ring_group`, `trunk`, `time_of_day`, `domain` (the domain's settings template)
or `system`. `system` is any machine the platform has no word for yet — an
unknown marker is never read as `user`. `kind` is a plain `string`, so a word
added later arrives as itself; read one you do not know as `system`.

**For a click-to-call picker, ask for the people who have a phone:**

```ts
const callable = await client.pbx.subscribers.list({ kind: "user", hasDevices: true });
```

`kind` takes one word, a comma list (`"call_queue,auto_attendant"`) or an array
of words; a word the API does not know is a 400 that names the accepted
words. `hasDevices: false` asks for the subscribers with no registered device.
A subscriber's own devices are `subscriber.deviceIds`.

`search` is the directory box — one substring across the display name, both
halves of the person's name and the extension. `user` on `pbx.subscribers` is
the exact EXTENSION instead, and `101` does not match `1010`; `subscriber` on
`pbx.devices` is a **subscribers id**, not an extension.

**A device is one REGISTRATION, not one handset.** The row exists because
something sent a SIP REGISTER and it disappears when nothing does, so an
unplugged phone leaves no device at all and a phone that registered twice
leaves two. `registered: false` asks for the expired ones.

**A subscriber's and a device's timestamps are strings, not `Date`s** — the
only ones in this package that are. They come straight out of the phone
system, which has never published the format it writes them in, so the API
serves them unparsed and so do we: a date a year out would read exactly like
a date that is right. A call record's `startedAt`, `answeredAt` and
`releasedAt` ARE `Date`s, because those the switch stores as epochs.

### Asking somebody's phone to dial

```ts
const call = await client.pbx.subscribers.call(personId, {
  destination: "+13025556789",
  callerId: "+14075550101",
});

console.log(call.id, call.status); // 0198c4a1-… requested
```

The platform has that subscriber's phone place the call to `destination`, so
the call goes out as them rather than as you. The subscriber needs a registered
device: one with none, and the domain template (`kind: "domain"`), is refused
with a 422 titled `Not Callable`, and nothing is dialled. `autoAnswer: true` asks their
device to answer automatically where it supports that, and `device` says
which of their registrations to place it from.

**The 202 is not a call that happened.** It comes back the moment the
platform has accepted the request, so `status` is `requested` and nothing on
it says how the call went. `call.id` is the id the request was placed under,
and it finds the call record once the call has ended — see
[Finding the call a click-to-dial became](#finding-the-call-a-click-to-dial-became).

**There is no cancel, and this is not undoable.** Once the request is
accepted, the call is out of your hands.

**Retry only with the same key.** Every call carries an `Idempotency-Key`,
and the API requires it (a request without one is refused with a 400
`idempotency_key_required`). The client makes a fresh key for each call when
you do not pass one, and sends the same key again on the one retry it makes by
itself (after a 401). A second `call()` with no key is a second phone call to a
real person. If you intend to **retry** a call whose answer you never saw — a
timeout, a dropped connection — pass your own key and reuse it. The API returns
the first call's 202, with the same id, dials nothing, and tells you it did:

```ts
const call = await client.pbx.subscribers.call(personId, {
  destination: "+13025556789",
  idempotencyKey: "crm-task-8812-dial",
});

if (call.idempotentReplay) {
  console.log("this call was already placed");
}
```

A key is 1 to 255 printable ASCII characters, and it belongs to this endpoint
and to the customer or tenant your credential acts for. The API keeps it for
at least 24 hours. The same key with a different request (another destination,
another subscriber) is refused with a 422 `idempotency_key_reused`. The same
key while the first request still runs is refused with a 409
`idempotency_key_in_use`; send it again after `error.retryAfter` seconds,
with the same key — `isRetryable()` is `true` for it (see
[Retrying from a queue](#retrying-from-a-queue)). An empty key is sent as given
and refused with a 400 `idempotency_key_required`; only an omitted key gets a
fresh one. A key with a character above U+00FF never leaves the client
(`Headers` throws a `TypeError`), and one with another character that is not
printable ASCII, or longer than 255, is a 400 `idempotency_key_invalid`.
Nothing is dialled on these refusals, and only a 202 is kept against a key, so
after a refusal the same key may be sent again.

**A refused retry does not prove that nothing rang.** The API checks the
subscriber (404), your scope (403) and that the phone can be called (422
`Not Callable`) before it looks at the key. So if the first request placed the
call and the phone then went offline, the same-key retry gets the 422, not the
replay. Look at the call records before you conclude that no call was made.

The device must be that subscriber's own — one that is not is refused with a
422, whether it belongs to somebody else or does not exist, and nothing is
dialled. The pointer is `/data/attributes/device`. The check covers a
subscriber with the same extension on another domain, which is the case that would otherwise reach
a stranger.

A phone system that refuses or cannot be reached is a 502, with its own status
in `errors[0].meta.vendor_status`. **That one is safe to retry** — nothing was
dialled.

`call.callerId` is not an echo of what you sent: the platform stores caller
IDs as E.164 **without** the plus and answers with the spelling the called
party will see, so a `+1…` comes back as `1…`. It is `null` when the
subscriber's own caller ID was used.

### Finding the call a click-to-dial became

```ts
const call = await client.pbx.subscribers.call(personId, { destination: "+13025556789" });

// Later, once the call has ended — and inside the date range, see below:
const records = await client.pbx.callRecords.list({ callId: call.id });
for (const record of records.data) {
  console.log(record.disposition, record.talkSeconds);
}
```

`callId` takes the `id` that `subscribers.call()` returned. The record appears once
the call has ended. It also takes a leg's SIP Call-ID (`origCallId` or
`termCallId` on a record) and the `callId` of a `pbx.recording.created` or
`pbx.transcript.created` webhook.

**The date range still applies.** The call id is matched only inside the
months your range covers, and with no `startedAfter` or `startedBefore` that is
the current and the previous month. To find an older call, pass a range that
covers when it was placed.

An empty page means the call has not ended yet, it was placed outside the
range, or the id names no call. It is never an error.

One call writes two records: the phone system rings the subscriber first,
then dials out. The list returns the visible dial-out record; add
`includeHidden: true` to get the hidden ring leg as well. A call record's own
`id` comes from the phone system's row, so it never equals `call.id`.

### Scopes, and what a read can reach

Reading the call log needs `pbx-call-records:read`. Subscribers **and** their
devices are both `pbx-users:read` — one scope covers the two. Click-to-dial
needs `pbx-calls:write`.

```ts
const phones = new Ringivo({
  baseUrl: "https://api.yourprovider.example",
  clientId: "0198c4a1-1f2e-7a3b-9c40-5f6e7d8a9b01",
  clientSecret: "9tK2xr4mQ7vBnZ1sD5hL0pWfC8jY3aE6",
  tenant: "0198c4a1-3d4e-7f50-a1b2-c3d4e5f6a7b8",
  scopes: ["pbx-call-records:read", "pbx-users:read", "pbx-calls:write"],
});
```

**Every one of these reads is narrowed to your own customers' phone systems,
and there is no unscoped form.** A credential that reaches no customer with
a phone system is refused with a **400** rather than handed an empty page, so
"nobody has one yet" never reads as "nobody has any users". Anything outside
your reach answers **404**, not 403.

## Record a text you already sent

When your own system sends texts through your own messaging-provider
account, record each one so it shows in your staff's threads. The platform
sends nothing: the text already left, and the call files it in the
conversation with your label in front of it. It needs `messages:record`.

```ts
const recorded = await client.messages.record({
  from: "+14075550142",
  to: "+13215550187",
  body: "Reminder: Rex is due for his rabies booster on Oct 24.",
  senderLabel: "Appointment reminder",
  providerMessageId: "01JC8ZA1F5T3R8C2P6M0L4JSWQ", // your provider's id
  providerPartIds: ["01JC8ZA1F5T3R8C2P6M0L4JSWQ"], // every part; a one-part text names its own id
  sentAt: new Date("2026-10-19T15:02:44Z"),
  mediaUrls: [], // up to 10 https links to media
  markConversationRead: false,
});
recorded.id, recorded.status, recorded.replayed;
recorded.media; // each an OutboundMessageMediaItem { contentType, size }
```

- **Staff see `"<senderLabel>: <body>"`.** A label is one line, has at
  least one visible character, and is 1 to 40 Unicode code points after its
  ends are trimmed. `record()` refuses a label that breaks the rule before
  any request; it never changes your label. `senderLabel(text)` makes a valid
  label from any text — a person's name, say — and throws only when nothing
  visible is left.
- **The provider message id is the dedupe key.** No `Idempotency-Key` is
  sent. A repeat with the same id and the same `from`, `to`, `body` and
  media count answers 200 with the first record (`replayed` is `true`); the
  same id with different content is a 409.
- **`mediaUrls` links to media of any type**: an image, a contact card
  (vCard), audio, video, a PDF or any other file, copied into the staff
  threads as you sent it. The limits are **at most 10 media items, at most
  10 MB each and at most 20 MB together**. The API refuses `text/plain` (put
  the text in `body`), a SMIL layout, HTML, XML, SVG and script, by the
  declared type and by the file's first bytes, with a 422. The answer
  describes each item in `recorded.media` by content type and size, never
  by your link.
- **Media is fetched during the call and never again**, so make new
  presigned links for each attempt. The API fetches all links at once and
  gives each one 10 seconds from the start of the call (redirects and DNS
  lookups included), then stores the media. It ends any request at
  30 seconds of its own time. `record()` waits at least 35 seconds
  (`RECORD_MIN_TIMEOUT_MS`) whatever the client's own `timeoutMs` is: the
  API's cut plus a margin, because the client's clock starts first. So you
  always get the API's own answer. A client that gives up sooner can abandon
  a record that is about to succeed; its retry is answered 200, with no
  second fetch. The floor is the whole request (connect, send and wait).
- **If any link fails, nothing is stored.** The `ApiError` names the link in
  `error.errors[0].source.pointer` (`/data/attributes/mediaUrls/<index>`)
  and the reason in `error.code`:

  | Status | `error.code` | What happened | What to do |
  |---|---|---|---|
  | 422 | `media_rejected` | The link, or what it served, can never be used. | Fix the link. Do not retry it unchanged. |
  | 504 | `media_timeout` | The link did not finish within 10 seconds of the call. | Retry after `error.retryAfter`, with a new link. |
  | 502 | `media_unreachable` | Its host answered 5xx, refused the connection, or does not resolve. | Retry after `error.retryAfter`, with a new link. |
  | 503 | `media_store_unavailable` | The platform could not keep the media right now. | Retry after `error.retryAfter`. |

  `isRetryable()` is `true` for the last three. When your links pass 20 MB
  together (counted after any decompression), the API stops downloading and
  answers 422 `media_rejected` with the pointer `/data/attributes/mediaUrls`:
  the list, not one link.
- **Refused before any request**: an empty provider id or part-id list, a
  `sentAt` that is not a valid `Date`, neither a body nor a media link, more
  than ten links, a link that is not `https`, a label that breaks the rule.
  A wrong type (one string where a list belongs) is a `TypeError`, every
  other refusal an `Error`. None of these is worth retrying.
- **`markConversationRead: true`** marks the staff threads read — for a
  reply a person typed in your own inbox. The default leaves them as they
  were.

The API also limits the label, `": "` and the body together to 1024 code
points; a longer text is a 422. Only a text from one of your numbers on your
own provider account can be recorded. No `message.sent` event is raised for
a recorded text, but its delivery reports raise `message.delivered` and
`message.failed` with `source: "recorded"`.

## Read the texts sent to your numbers

`client.inboundMessages` reads every text message (SMS or MMS) somebody sent
to one of your text-enabled numbers, newest first. It needs `numbers:read`
or `numbers:messaging`.

```ts
let page = await client.inboundMessages.list({
  number: "+13215550101", // your number: the one it was sent TO
  receivedAfter: "2026-09-01T00:00:00Z",
});
for (const message of page.data) {
  console.log(message.from, message.kind, message.body, message.receivedAt);
}

if (page.nextCursor) {
  page = await client.inboundMessages.list({ number: "+13215550101", after: page.nextCursor });
}

const first = page.data[0]; // a page can be empty
if (first) {
  const message = await client.inboundMessages.get(first.id);
}
```

- **This is the polling half of a pair.** The other half is the
  `message.received` webhook (see "Message events" above). Read this
  collection to catch up on what you missed while your endpoint was down,
  or instead of a webhook when you have no public callback URL. The event's
  `message.id` is the id `get()` takes.
- **Filters:** `number`, `from`, `kind` (`sms` or `mms`), `receivedAfter`,
  `receivedBefore` (both ends inclusive; a value that is not a date matches
  nothing) and `ids` (a list). Pages walk with `after` / `before` and
  `pageSize`, as on every list here.
- **`receivedAt` is when the message was sent**, and the date filters match
  it. `createdAt` is when the platform stored it.
- **Media is described**: `media` holds `InboundMessageMediaWithLink`s
  (`contentType`, `filename`, `size`, `contentUrl`, `expiresAt`). `size` is
  in bytes; `filename` is the name the sender's carrier gave the item, or
  `null`. `body` is `null` for an MMS with no caption.

### Downloading the media of a received MMS

When the platform holds a media item's file, the item has a `contentUrl`: a
signed link on your API host. It works until `expiresAt`, five minutes after
the read. `downloadMedia()` follows the link and gives you the bytes:

```ts
import { writeFile } from "node:fs/promises";

// Your own extensions, for the types you accept.
const EXTENSIONS: Record<string, string> = {
  "image/jpeg": ".jpg",
  "image/png": ".png",
  "image/gif": ".gif",
  "video/mp4": ".mp4",
};

const message = await client.inboundMessages.get(messageId);
for (const [index, item] of message.media.entries()) {
  if (item.contentUrl === null) {
    continue; // the platform does not hold this file
  }
  const bytes = await client.inboundMessages.downloadMedia(item); // a Uint8Array
  // A name you build, never a path the sender chose.
  const extension = EXTENSIONS[item.contentType ?? ""] ?? "";
  await writeFile(`media-${message.id}-${index}${extension}`, bytes);
}
```

- **The download sends no bearer token.** The signature is the
  authorization. `downloadMedia()` uses the same path as `faxes.media()`, so
  your credential never goes with the link. Do not change the link: the
  signature covers all of it.
- **`filename` is sender input.** The sender's carrier chose it. Show it to
  people, but clean it before you use it as a file path (at least
  `path.basename()`, and your own allowlist).
- **`contentUrl` and `expiresAt` are `null` when the platform holds no
  file**: the number is not connected to your phone system, the item is the
  message's text, or the platform did not keep the file (for example, it is
  larger than 10 MB). For a customer-scoped
  credential they are also `null` when the file was kept for another
  customer or for your pool. Your messaging provider has those files.
  `downloadMedia()` refuses such an item with an `Error`, before any request.
- **Every read makes new links.** A link past `expiresAt`, or a changed link,
  is an `ApiError` with status 403: read the message again for a fresh link.
  A file the platform no longer holds is a 404 `not_found`.
- **Downloads count against the API rate limit**: 60 requests a minute from
  one client address. For a client credential, that limit is shared with
  your other API calls. Above that you get a 429 with `retryAfter`
  (`isRetryable()` is `true`). Read a page you can download in five minutes
  (`pageSize`), or read the message again for fresh links.
- **The file name the download answers with is not the sender's.** To show
  the sender's name, use the item's `filename`, and never as a path without
  cleaning it.
- **The `message.received` webhook has no links.** Its media items are
  `InboundMessageMediaItem`s, with no `contentUrl`. To download a file, read
  the message with `client.inboundMessages.get(event.message.id)`.

## When something is refused

Every refusal is an `ApiError`, and its class says which kind. Catch the class
you can act on; branch on `code` when one status covers several cases.

```ts
import { ApiError, NotFoundError, RateLimitError, UnprocessableEntityError } from "ringivo";

try {
  await client.faxes.send({ faxAccount, to: "not-e164", file: pdf });
} catch (error) {
  if (error instanceof UnprocessableEntityError) {
    error.statusCode; // 422
    error.code; // "validation_failed" — the vocabulary to branch on
    error.errors[0]?.detail; // "The to field format is invalid."
    error.errors[0]?.source; // { parameter: "to" }
  } else if (error instanceof NotFoundError) {
    // nothing of yours has that id
  } else if (error instanceof ApiError) {
    error.headers.get("retry-after"); // every response header is there
  }
}
```

| Class | Status | Means |
|---|---|---|
| `BadRequestError` | 400 | a query parameter, header or body this API does not take |
| `AuthenticationError` | 401 | the credential was refused (the client had already minted a new token and tried once more) |
| `PermissionDeniedError` | 403 | the credential is good and does not allow this — most often a missing scope |
| `NotFoundError` | 404 | nothing of yours has that id, including a row that belongs to somebody else |
| `ConflictError` | 409 | the state refused a well-formed request; `code` or `errors[0].title` says which state |
| `UnprocessableEntityError` | 422 | a member of the body was refused; `errors[n].source.pointer` names it |
| `RateLimitError` | 429 | too many requests; `retryAfter` says how long to wait |
| `InternalServerError` | 5xx | the API, or a system behind it, failed |
| `ApiError` | any other | the base class of all of the above |

Three transcript refusals have classes of their own, under their status's:
`RecordingAudioMissingError` (a `ConflictError`), `TranscriptionCappedError`
and `TranscriptRequestLimitedError` (both `RateLimitError`s).

A request that got **no answer** is not an `ApiError`:

| Class | Means |
|---|---|
| `ApiConnectionError` | the connection was refused or reset, a name did not resolve, TLS failed; the platform's error is `cause` |
| `ApiTimeoutError` | an `ApiConnectionError`: the attempt took longer than `timeoutMs` |
| `RequestAbortedError` | the `signal` you passed was aborted |

Every class here extends `RingivoError`, so `catch (e) { if (e instanceof
RingivoError) … }` catches everything this package throws on purpose.

A refusal from the **token exchange** is the same `ApiError`, and `code`
carries OAuth's vocabulary rather than the API's: `invalid_client` for a wrong
secret, `unauthorized_client` for a credential nobody granted this tenant,
`invalid_request` for a malformed ask, `invalid_scope` for a scope name
that does not exist or for scopes that narrowed to nothing, and
`unsupported_grant_type` for a `grant_type` this mint does not serve.

That last one should never reach you from this client, which sends
`grant_type: "client_credentials"` as a constant — so if it does, the mint
your `baseUrl` points at does not serve that grant, and the thing to check is
which deployment you are talking to. Do not read it as "my credential is not
allowed to use this grant": that is `unauthorized_client`, which is one of the
two causes wearing that code.

**Branch on `code`, never on the status.** Four of those five are a **400** —
every one but `invalid_client` — which is what RFC 6749 prescribes for a token
endpoint.

### Retries

**The client retries for you**, up to 2 more times by default. It retries only
what is safe to send twice, and only an answer that may be different next time:

- **What:** reads, deletes, the PATCH updates, the PUTs (`outboundRoutes.replace()`
  and `setEmergencyRoute()`, each a whole state), the writes that carry an
  `Idempotency-Key` (`faxes.send()`, `pbx.subscribers.call()`,
  `verifiedCallerIds.sendCode()`, `byotTrunks.create()`,
  `outboundRoutes.create()` and `pbx.contacts.create()`; the same key goes out on every attempt), and a
  POST the API declares safe to repeat (the app page sets, `setAppPage()` and
  `setRoleAppPage()`, each a whole replacement; `verifiedCallerIds.verify()`;
  `phoneNumbers.setOutboundCallerName()`;
  `outboundRoutes.check()`, which changes nothing). A create with no key is
  sent **once**: if its answer is lost, a second POST could make a second row.
- **When:** no answer (a refused or reset connection, a timeout), 408, 429,
  any 5xx but a 500 `internal_error`, and the 409 `idempotency_key_in_use`.
- **How long:** the server's `Retry-After` when it sends one of up to 60
  seconds; otherwise 0.5 s, then 1 s, doubling to at most 8 s, less up to 25 %
  random jitter. A longer `Retry-After` (a daily cap) is not waited out: the
  error is thrown at once, with `retryAfter` set.

A 401 is not a retry: the client mints a new token and sends the request once
more, whatever `maxRetries` says. A second 401 is thrown.

```ts
const client = new Ringivo({ ...credentials, maxRetries: 5 }); // or 0 to turn retries off
await client.faxes.get(faxId, {}, { maxRetries: 0 }); // for one call
```

### Per-call options

Every method takes one more argument, last, that changes that call only:

```ts
const controller = new AbortController();

await client.customers.get(customerId, {
  timeoutMs: 5_000, // each attempt
  maxRetries: 1,
  signal: controller.signal, // stops the call, or the wait before a retry
  headers: { "X-Correlation-Id": jobId },
});
```

A client-wide `defaultHeaders` and your own `fetch` (a proxy agent, a test
double) go to the constructor:

```ts
const client = new Ringivo({ ...credentials, fetch: myFetch, defaultHeaders: { "X-Team": "billing" } });
```

### Retrying from a queue

The client's retries are short, inside one call. For anything longer, use
your own queue, and `isRetryable(error)` as the API's retry contract —
`true` for no answer (`ApiConnectionError`, `ApiTimeoutError`), for 408, 429
and every 5xx but a 500 whose `code` is `internal_error`, and for a 409 whose
`code` is `idempotency_key_in_use`. `false` for every other refusal (400, 401,
403, 404, every other 409, 422): the same request gets the same answer until
something changes first. `false` for
`RequestAbortedError`, and for anything this package did not throw for the
API. A 401, 403 or 404 can be an account setting that is fixed later, such as
a missing scope; a queue may retry those slowly, after the change.

**One 409 is transient and carries no `code`:** the app page's `Change in
progress`, which says another change of the same page is running.
`isRetryable()` is `false` for it, because a 409 with no code is told apart
only by its title. Match `error.statusCode === 409 &&
error.errors[0]?.title === "Change in progress"`, and send the same call again
after a few seconds.

**Retry with the same `Idempotency-Key`.** For `faxes.send()` and
`pbx.subscribers.call()`, a retry is safe only when it sends the key the first
attempt sent: pass your own `idempotencyKey` and keep it with the queued job.
A new key can send the fax or ring the phone a second time.

```ts
import { ApiError, isRetryable } from "ringivo";

try {
  await client.messages.record({ ... });
} catch (error) {
  if (isRetryable(error)) {
    // Unchanged means the same idempotency key too, for a send or a call.
    const wait = error instanceof ApiError ? error.retryAfter : undefined; // seconds, or undefined
    queue.retryLater(wait ?? yourBackoff(attempt));
  } else if (
    error instanceof ApiError &&
    error.statusCode === 409 &&
    error.errors[0]?.title === "Change in progress"
  ) {
    queue.retryLater(5); // an app page change is still running
  } else if (error instanceof ApiError && [401, 403, 404].includes(error.statusCode)) {
    // An account setting, such as a missing scope: retry slowly, and
    // alert someone to fix it.
    queue.retryLater(yourSlowBackoff(attempt));
  } else {
    queue.giveUp(); // 400, 422, any other 409, or refused before sending: fix the call
  }
}
```

**The rate limiter in front of the mint answers an HTML page**, so on a 429
from the mint `code` is null and `errors` is empty: the status and
`retryAfter` are the whole machine-readable answer. Both forms the standard
allows are read for you, a count of seconds and an absolute date.

## What is in the box

Every method below also takes a last, optional `RequestOptions` argument
(`timeoutMs`, `maxRetries`, `signal`, `headers`) for that call alone. Every
`list()` answers a `PagePromise`.

| | Scope | |
|---|---|---|
| `new Ringivo({ baseUrl, clientId, clientSecret, scopes, tenant, customer?, timeoutMs?, maxRetries?, fetch?, defaultHeaders? })` | — | The client. `tenant` is required; `scopes` may not be empty. |
| `client.faxes.send({ faxAccount, to, file \| urls, … })` | `fax:write` | Send one fax. Resolves to the accepted `Fax`. |
| `client.faxes.get(faxId, { include? })` | `fax:read` | One fax, complete. |
| `client.faxes.list({ …filters, after?, before?, pageSize? })` | `fax:read` | A `PagePromise`: one `FaxPage` (`data`, `nextCursor`), or every item with `for await`. |
| `client.faxes.cancel(faxId)` | `fax:write` | Withdraw a fax before it is answered. |
| `client.faxes.media(faxId, { format? })` | `fax:read` | The document's bytes, as a `Uint8Array`. |
| `client.faxes.mediaLink(faxId, { format? })` | `fax:read` | The URL and its expiry, as a `MediaLink`. |
| `client.faxes.thumbnailLink(faxId)` | `fax:read` | The first-page preview (a PNG): its URL and expiry, as a `MediaLink`. |
| `client.faxes.thumbnail(faxId)` | `fax:read` | The first-page preview's bytes, as a `Uint8Array`. |
| `client.faxes.update(faxId, { read?, archived?, tags? })` | `fax:write` | A sparse PATCH of the three reader fields; `tags` replaces the old ones. |
| `client.faxes.delete(faxId)` | `fax:write` | Purge the fax's pages now; the record stays. |
| `client.faxAccounts.list({ customer?, status?, after?, before?, pageSize? })` | `fax:read` | A `PagePromise`: one `FaxAccountPage` (`data`, `nextCursor`), or every item with `for await`. |
| `client.faxAccounts.get(faxAccountId)` | `fax:read` | One `FaxAccount`. |
| `client.faxAccounts.numbers(faxAccountId)` | `fax:read` | Every `FaxAccountNumber` routed to it, all pages walked. |
| `client.faxAccounts.create({ customer, name, headerText?, defaultFromE164?, retentionDays?, retentionPages? })` | `fax-accounts:write` | Open an account for a customer. |
| `client.faxAccounts.update(faxAccountId, { … })` | `fax-accounts:write` | A sparse PATCH: only what you pass. |
| `client.faxAccounts.delete(faxAccountId)` | `fax-accounts:write` | Delete the account and its pages. 409 while numbers route to it. |
| `client.faxAccountUsers.list({ faxAccount?, user?, after?, before?, pageSize? })` | `fax:read` | A `PagePromise`: one `FaxAccountUserPage` (`data`, `nextCursor`), or every item with `for await`. Filter by the account, by the person, or by neither. |
| `client.faxAccountUsers.get(faxAccountUserId)` | `fax:read` | One `FaxAccountUser` — the grant's own id, not the account's or the person's. |
| `client.faxAccountUsers.create({ faxAccount, user })` | `fax-accounts:write` | Grant one person access to one account's faxes. |
| `client.faxAccountUsers.delete(faxAccountUserId)` | `fax-accounts:write` | Withdraw a grant. Nothing else changes. |
| `client.webhookEndpoints.list({ scopeType?, scopeId?, active?, after?, before?, pageSize? })` | `webhooks:read` | A `PagePromise`: one `WebhookEndpointPage` (`data`, `nextCursor`), or every item with `for await`. `fax:read` sees fax-account scopes only. |
| `client.webhookEndpoints.get(webhookEndpointId)` | `webhooks:read` | One `WebhookEndpoint`. Its `secret` is always `null` here. |
| `client.webhookEndpoints.create({ url, scopeType, scopeId, events, active? })` | `webhooks:write` | Register one. **The only response carrying the secret.** `events` names at least one type. `fax:write` may register a `fax_account` scope only. |
| `client.webhookEndpoints.update(webhookEndpointId, { url?, events?, active? })` | `webhooks:write` | A sparse PATCH: only what you pass. The event list replaces the old one and must name at least one type. |
| `client.webhookEndpoints.delete(webhookEndpointId)` | `webhooks:write` | Remove it. The fan-out stops; the deliveries survive. |
| `client.webhookEndpoints.rotateSecret(webhookEndpointId)` | `webhooks:write` | Mint a new secret. The old one signs for 24 more hours. |
| `client.webhookEndpoints.sendTest(webhookEndpointId, { type? })` | `webhooks:write` | Send one test event to that endpoint. Resolves to a `WebhookTestDelivery`, normally `pending`. Never sent again by itself. |
| `client.webhookTestDeliveries.list({ endpoint?, ids?, after?, before?, pageSize? })` | `webhooks:read` | A `WebhookTestDeliveryPage`: the test results of the last 7 days. |
| `client.webhookTestDeliveries.get(webhookTestDeliveryId)` | `webhooks:read` | One `WebhookTestDelivery`. |
| `client.webhookTestDeliveries.wait(test \| id, { intervalMs?, timeoutMs? })` | `webhooks:read` | Reads the result again until it is not `pending`, waiting out a 429's `Retry-After`. Throws `WebhookTestTimeoutError` past `timeoutMs` (150 s by default). |
| `client.webhookDeliveries.list({ endpoint?, eventType?, status?, after?, before?, pageSize? })` | `webhooks:read` | A `WebhookDeliveryPage`: what we still owe you (`pending`) and what we gave up on (`dead`). |
| `client.webhookDeliveries.get(webhookDeliveryId)` | `webhooks:read` | One `WebhookDelivery`. |
| `client.customers.list({ ids?, code?, after?, before?, pageSize? })` | `customers:read` | A `PagePromise`: one `CustomerPage` (`data`, `nextCursor`), or every item with `for await`. `ids` reads several customers by id in one request; `code` finds one customer. |
| `client.customers.get(customerId)` | `customers:read` | One `Customer`. Its `id` is what the `client.pbx` lists take as `customer`. |
| `client.customers.create({ name, country, addressLines, city?, region?, postalCode?, timeZone, dataResidencyCountry, regionPreference })` | `customers:write` | The new `Customer`, with no phone system. Sent once. |
| `client.customers.update(customerId, { name?, timeZone?, residential?, callLimit?, callLimitExternal?, transports? })` | `customers:write` | A sparse PATCH; the changed `Customer`. |
| `client.customers.delete(customerId)` | `customers:write` | Accepted; the phone system's domain is removed in the background. 409 while it is in use. |
| `client.customers.enablePbx(customerId, { residential?, callLimit?, callLimitExternal?, transports?, domainLabel? })` | `customers:write` | Starts building the phone system. Sent once. |
| `client.customers.waitForPbx(customerId, { intervalMs?, timeoutMs? })` | `customers:read` | Reads until `provisioningState` is `active` or `failed`. Throws `PbxProvisioningTimeoutError` past `timeoutMs` (5 min by default). |
| `client.customers.removePbx(customerId)` | `customers:write` | Accepted; takes the phone system away and keeps the customer. |
| `client.customers.setAppPage(customerId, { url, label, icon? })` | `pbx-app-pages:write` | Set or replace the customer's app page: the menu entry its users' phone apps show. The `AppPage` as written. Resent on a transient failure. |
| `client.customers.getAppPage(customerId)` | `pbx-app-pages:read` | The customer's `AppPage`: its own `page` (`null` when none), and the `effective` page with its `source`. |
| `client.customers.clearAppPage(customerId)` | `pbx-app-pages:write` | Removes the customer's app page. 204 also when there was none. |
| `client.customers.setRoleAppPage(customerId, role, { url, label, icon? })` | `pbx-app-pages:write` | Set or replace the app page of one role of the customer (`Office Manager`, …). The `AppPage` as written. Resent on a transient failure. |
| `client.customers.getRoleAppPage(customerId, role)` / `clearRoleAppPage(customerId, role)` | `pbx-app-pages:read` / `:write` | Read the role's `AppPage`; remove it (204 also when there was none). |
| `client.regions.list()` | — | Every `Region` (a country) with the `regionPreference` options you may choose there. |
| `client.phoneNumbers.list({ e164?, status?, sort?, after?, before?, pageSize? })` | `numbers:read` | A `PagePromise` of `PhoneNumber`s, each with its `customerId`. |
| `client.phoneNumbers.get(phoneNumberId)` | `numbers:read` | One `PhoneNumber`. |
| `client.phoneNumbers.update(phoneNumberId, { notes })` | `numbers:assign` | Set your note on a number, or clear it with `null`. |
| `client.phoneNumbers.assign(phoneNumberId, customerId)` / `unassign(phoneNumberId)` | `numbers:assign` | Give a number to a customer, or take it back. |
| `client.phoneNumbers.route(phoneNumberId, target?)` / `unroute(phoneNumberId)` | `numbers:route` | Point a number at its customer's phone system (the default), a fax account or a SIP trunk, or stop it. |
| `client.phoneNumbers.setOutboundCallerName(phoneNumberId, name)` / `removeOutboundCallerName(phoneNumberId)` | `numbers:update` | Set the name that people see when the number calls them (CNAM), or remove it. Safe to send again; resent like a read. |
| `client.pbxNumbers.list({ phoneNumber?, state?, ids?, sort?, after?, before?, pageSize? })` / `get(id)` | `numbers:read` | Numbers inside your customers' phone systems. |
| `client.pbxNumbers.create({ phoneNumberId, destination?, callerIdPrefix? })` / `delete(id)` / `retry(id)` | `numbers:route` | Add a routed number to its customer's phone system ("Add to PBX"; sent once), remove it, re-drive a `failed` add. |
| `client.pbxNumbers.update(id, { destination?, callerIdPrefix? })` | `numbers:route` | Set where the number rings in the phone system. Answers 202 with your request in `destinationChange`; safe to send again. |
| `client.pbx.callRecords.list({ customer?, startedAfter?, startedBefore?, direction?, fields?, subscriber?, callId?, includeHidden?, after?, before?, pageSize? })` | `pbx-call-records:read` | A `PagePromise`: one `CallRecordPage` (`data`, `nextCursor`), or every item with `for await`. The date range picks which months are read. `fields` asks for the extended tier (it narrows). `callId` finds the records that carry one call id: what a click-to-dial became, a leg's SIP Call-ID, or a recording webhook's `callId`. |
| `client.pbx.callRecords.get(callRecordId)` | `pbx-call-records:read` | One `CallRecord`. Serves a hidden record, which the list leaves out. |
| `client.pbx.callRecords.recordings(callRecordId)` | `pbx-call-records:read` | Every capture of that call, as a plain `readonly Recording[]` — NOT paginated: this is the captures of one call, not a walk over a table. Each `Recording.contentUrl` is a freshly minted, short-lived link. |
| `client.pbx.callRecords.downloadRecording(recording)` | — (the link is signed) | One recording's audio, as a `Uint8Array`. Follows `recording.contentUrl` with no bearer token. |
| `client.pbx.callRecords.transcripts(callRecordId)` | `pbx-call-records:read` + `pbx-transcripts:read` | One `Transcript` per capture — `status: "not_requested"` or `"pending"` and every other field `null` for one with no words yet. Also NOT paginated. |
| `client.pbx.callRecords.transcript(callRecordId, recordingId)` | `pbx-call-records:read` + `pbx-transcripts:read` | One `Transcript`, with its `segments`. A 404 `code` says whether it was not requested, is pending, or failed. |
| `client.pbx.callRecords.requestTranscript(callRecordId, recordingId)` | `pbx-call-records:read` + `pbx-transcripts:write` | Ask for one capture's transcript. Resolves to the `pending` (202) or `ready` (200) `Transcript`. Safe to repeat. |
| `client.pbx.voicemails.list(subscriberId, { state? })` | `pbx-voicemails:read` | One mailbox as a `VoicemailList`: `data` newest first, NOT paged, and `truncated`. `state` is one word, a comma list or an array (`new`, `saved`, `deleted`). Items have no link. |
| `client.pbx.voicemails.get(subscriberId, key, { pbxHost? })` | `pbx-voicemails:read` | One `Voicemail`, with `contentUrl` (five minutes). A `NotFoundError` with `code` `voicemail_not_found` when the mailbox no longer holds it. `pbxHost` is the server to ask first: the `pbxHost` of a voicemail webhook. |
| `client.pbx.voicemails.transcript(subscriberId, key, { pbxHost? })` | `pbx-voicemails:read` | Our `VoicemailTranscript` of one voicemail: plain `text` (empty when nobody spoke), `language`, `createdAt`. A `NotFoundError` with `code` `voicemail_transcript_not_found` when `transcriptStatus` is `none`. |
| `client.pbx.voicemails.save(subscriberId, key, { pbxHost? })` | `pbx-voicemails:write` | Save a `new` voicemail, or restore a `deleted` one. Resolves to the `Voicemail` as the mailbox shows it after the move (no link). Safe to send again; resent like a read. |
| `client.pbx.voicemails.delete(subscriberId, key, { pbxHost? })` | `pbx-voicemails:write` | Move the voicemail to the trash (`deleted`); `save()` restores it until the phone system removes it one or two nights later. Resolves on the 204. Safe to send again. |
| `client.pbx.voicemails.download(voicemail)` | — (the link is signed) | The `audio/wav` bytes behind a `get()` answer's `contentUrl`, as a `Uint8Array`, fetched with no `Authorization` header. A voicemail with no link is refused before anything is sent. |
| `client.pbx.contacts.list({ customer?, search?, number?, sort?, after?, before?, pageSize? })` | `pbx-contacts:read` | A `PagePromise` of shared `PbxContact`s, by last name. `number` finds who a number belongs to; `search` is a part of the name or email address. A few seconds behind the phone system. |
| `client.pbx.contacts.get(contactId)` | `pbx-contacts:read` | One `PbxContact`. |
| `client.pbx.contacts.create({ customer, firstName?, lastName?, email?, workNumber?, mobileNumber?, homeNumber?, faxNumber?, idempotencyKey? })` | `pbx-contacts:write` | Add a contact to one customer's list (sends an `Idempotency-Key`, yours or a fresh UUID); a `ConflictError` `contact_exists` when the same contact is there. |
| `client.pbx.contacts.update(contactId, { firstName?, … })` / `delete(contactId)` | `pbx-contacts:write` | Change the fields you name (`null` clears one), or delete the contact. Resent on a transient failure. |
| `client.pbx.subscribers.list({ customer?, user?, search?, kind?, hasDevices?, after?, before?, pageSize? })` | `pbx-users:read` | A `PagePromise`: one `PbxSubscriberPage` (`data`, `nextCursor`), or every item with `for await`. `user` is the exact extension; `search` is the directory box; `kind` is one word, a comma list or an array; `hasDevices` narrows to subscribers with (or without) a device. |
| `client.pbx.subscribers.get(subscriberId)` | `pbx-users:read` | One `PbxSubscriber`. Its `createdAt`/`updatedAt` are strings, not `Date`s. |
| `client.pbx.subscribers.call(subscriberId, { destination, callerId?, autoAnswer?, device?, idempotencyKey? })` | `pbx-calls:write` | Have that subscriber's phone place a call. Resolves to a `PbxCall` — an intent, not a call that happened. Sends an `Idempotency-Key` on every request (yours, or a fresh UUID); `idempotentReplay` says when the answer replays an earlier call. |
| `client.pbx.subscribers.setAppPage(subscriberId, { url, label, icon? })` | `pbx-app-pages:write` | Set or replace one subscriber's app page; it outranks the customer's. The `AppPage` as written. Resent on a transient failure. |
| `client.pbx.subscribers.getAppPage(subscriberId)` | `pbx-app-pages:read` | The subscriber's `AppPage`; `source` is `subscriber`, `customer` or `default`. |
| `client.pbx.subscribers.clearAppPage(subscriberId)` | `pbx-app-pages:write` | Removes the subscriber's own page; it then gets the customer's. |
| `client.pbx.devices.list({ customer?, subscriber?, registered?, after?, before?, pageSize? })` | `pbx-users:read` | A `PagePromise`: one `PbxDevicePage` (`data`, `nextCursor`), or every item with `for await`. `subscriber` is a subscribers id, not an extension. |
| `client.pbx.devices.get(pbxDeviceId)` | `pbx-users:read` | One `PbxDevice` — one registration, not one handset. |
| `client.messages.record({ from, to, senderLabel, providerMessageId, providerPartIds, sentAt, body?, mediaUrls?, markConversationRead? })` | `messages:record` | Record a text you already sent. Resolves to an `OutboundMessage`; `replayed` is `true` on a repeat. |
| `client.inboundMessages.list({ number?, from?, kind?, receivedAfter?, receivedBefore?, ids?, after?, before?, pageSize? })` | `numbers:read` or `numbers:messaging` | A `PagePromise`: one `InboundMessagePage` (`data`, `nextCursor`), or every item with `for await`. |
| `client.inboundMessages.get(inboundMessageId)` | `numbers:read` or `numbers:messaging` | One `InboundMessage`. |
| `client.inboundMessages.downloadMedia(item)` | — (the link is signed) | The bytes of one media item, as a `Uint8Array`. Follows `item.contentUrl` with no bearer token; refuses an item whose `contentUrl` is `null`. |
| `client.sipTrunks.list({ customer?, mode?, enabled?, region?, ids?, sort?, after?, before?, pageSize? })` / `get(id)` | `sip-trunks:read` | SIP trunks. `password` is always `null` on a read. |
| `client.sipTrunks.create({ customer, name, domainLabel, primaryRegion, mode, … })` / `update(id, { … })` / `delete(id)` | `sip-trunks:write` | Create (sent once), a sparse PATCH, delete. |
| `client.sipTrunks.revealPassword(id)` / `regeneratePassword(id)` | `sip-trunks:admin` | The trunk with its live `password`. Audited; sent once. |
| `client.sipTrunks.addresses(id)` / `destinations(id)` | `sip-trunks:read` | One trunk's address ranges or destinations. |
| `client.sipTrunkAddresses.list/get/create/update/delete` | `sip-trunks:read` / `:write` | The address ranges a `static` trunk's calls are trusted from (`sip-trunk-ips`). |
| `client.sipTrunkDestinations.list/get/create/update/delete` | `sip-trunks:read` / `:write` | The hosts a trunk's inbound calls go to (`sip-trunk-targets`). |
| `client.ztpDevices.list/get` | `ztp-devices:read` | Phone MACs registered with a vendor's redirect service. |
| `client.ztpDevices.create({ mac, label?, customer? })` / `update(id, { label?, customer? })` / `delete(id)` / `retry(id)` | `ztp-devices:write` | Register (sent once), change, deregister, re-drive a `failed` one. |
| `client.messagingEnablements.list({ status?, e164?, phoneNumber?, … })` / `get(id)` | `numbers:read` or `numbers:messaging` | Requests to turn text messaging on. Making one needs a person. |
| `client.hostedMessagingOrders.list/get` | `port-orders:read` | Orders that bring a number in for text messaging alone. |
| `client.hostedMessagingOrders.create({ e164, endUser: { name, email }, customer? })` | `port-orders:hosted-messaging` | Place one. Sent once. |
| `client.portOrders.list({ status?, … })` / `get(id)` | `port-orders:read` | Port orders. Their writes need a person's token. |
| `client.tenants.get(tenantId)` / `update(tenantId, { brandColorPrimary?, brandColorAccent?, supportEmail?, supportPhone? })` | `tenants:read` / `tenants:write` | Your own account; a sparse PATCH. |
| `client.verifiedCallerIds.list({ customer?, e164?, state?, sort?, after?, before?, pageSize? })` / `get(id)` | `caller-ids:read` | Numbers your customers may show as caller ID, verified or not. |
| `client.verifiedCallerIds.create({ customer, e164, label?, rightToUseConfirmed: true })` | `caller-ids:write` | Add a number, `unverified`. Sent once. |
| `client.verifiedCallerIds.sendCode(id, { codeMethod, extension?, idempotencyKey? })` | `caller-ids:write` | Send a 6-digit code by a call or a text. Sends an `Idempotency-Key` (yours, or a fresh UUID); `idempotentReplay` marks a replay. |
| `client.verifiedCallerIds.verify(id, { code })` | `caller-ids:write` | Enter the code: the caller ID, `verified`. Resent on a 502 or a 503, as the API asks. |
| `client.verifiedCallerIds.update(id, { label })` / `delete(id)` | `caller-ids:write` | Change the label; remove the caller ID (409 `caller_id_in_use` while users show it). |
| `client.verifiedCallerIds.subscribers(id, { after?, before?, pageSize? })` | `caller-ids:read` | The phone-system users that show the number, as `CallerIdSubscriber`s. |
| `client.byotTrunks.list({ direction?, after?, before?, pageSize? })` / `get(id)` | `byot-trunks:read` | Your SIP trunks to your own carrier. |
| `client.byotTrunks.create({ name, direction, peers? \| sources?, …, idempotencyKey? })` / `update(id, { … })` / `delete(id)` | `byot-trunks:write` | Make a trunk (sends an `Idempotency-Key`), a sparse PATCH, delete. |
| `client.outboundRoutes.list({ prefix?, trunk?, after?, before?, pageSize? })` / `get(id)` | `outbound-routes:read` | Your routes, by prefix; `prefix: ""` finds the default route. |
| `client.outboundRoutes.create({ prefix, entries, note?, idempotencyKey? })` / `update(id, { entries?, note? })` / `delete(id)` | `outbound-routes:write` | Add a route (sends an `Idempotency-Key`), a sparse PATCH, delete. |
| `client.outboundRoutes.replace(routes)` | `outbound-routes:write` | Replace every prefix route in one PUT. The counts, as an `OutboundRouteReplaceResult`. |
| `client.outboundRoutes.check(number)` | `outbound-routes:read` | The route a call to the number takes now, as an `OutboundRouteCheck`. Changes nothing. |
| `client.outboundRoutes.getEmergencyRoute()` / `setEmergencyRoute({ entries, callerFormat })` / `deleteEmergencyRoute()` | `outbound-routes:read` / `:write` | Where your 911 and 933 calls go; `null` when you have no emergency route. |
| `client.teamsConnections.list({ customer?, status?, … })` / `get(id)` | `teams:read` | Teams calling of your customers, with its `status`. |
| `client.teamsConnections.create({ customer })` / `delete(id)` / `sendConsentLink(id, { adminEmail, idempotencyKey? })` | `teams:write` | Turn Teams calling on (202, sent once) or off (202); email the Microsoft admin the consent link (sends an `Idempotency-Key`). |
| `client.teamsPbxUsers.list({ customer?, teamsConnection?, status?, … })` / `get(id)` | `teams:read` | Teams users connected to extensions. |
| `client.teamsPbxUsers.create({ teamsConnection, teamsUser, extension })` / `delete(id)` | `teams:write` | Connect a Teams user to an extension (202, sent once); remove it (202, or `null` on 204). |
| `client.teamsTrunks.list({ teamsConnection?, … })` / `get(id)` | `teams:read` | Trunks that send numbers straight to Teams. |
| `client.teamsTrunks.create({ teamsConnection, name, emergencyNumber? })` / `update(id, { emergencyNumber })` / `delete(id)` | `teams:write` | Add a Teams trunk (202, sent once), set its emergency caller ID, remove it and its users (202, or `null` on 204). |
| `client.teamsTrunkUsers.list({ customer?, teamsTrunk?, … })` / `get(id)` | `teams:read` | Teams users and resource accounts on Teams trunks, with their numbers. |
| `client.teamsTrunkUsers.create({ teamsTrunk, teamsUser, kind, defaultNumber, forwardedNumbers? })` / `delete(id)` | `teams:write` | Add one to a trunk with its numbers (202, sent once; a monthly fee from `readyAt`); remove it (202, or `null` on 204). |
| `client.request(request, { timeoutMs? })` | — | The escape hatch for an endpoint the API adds before this package names it. Every operation the API description documents for a client credential has a method above, as of the description vendored in this release (`tests/coverage.test.ts` checks it); operations that take only a person's token are left out. |
| `verifyWebhook(payload, header, secret, { toleranceSeconds?, now? })` | — | Throws unless the body is genuine and fresh. |
| `parseMessageEvent(payload)` | — | A decoded `message.*` body as its own `MessageEvent` variant, told apart by `type`. Never throws. |
| `INBOUND_MESSAGE_EVENT_TYPES`, `OUTBOUND_MESSAGE_EVENT_TYPES` | — | The message event types by direction, for routing. |
| `FAILURE_CAUSES` | — | The `failure.cause` values the API documents for `message.failed`. |
| `senderLabel(text)` | — | Any text as a label that keeps the label rule. |
| `isRetryable(error)` | — | Whether the API's contract allows the same call again. |

`AppPage`, `AppPageValue`, `ByotTrunk`, `ByotTrunkAddress`, `ByotTrunkPeer`,
`CallerIdSubscriber`, `EmergencyRoute`, `OutboundRoute`,
`OutboundRouteCheck`, `OutboundRouteCheckEntry`, `OutboundRouteReplaceResult`,
`VerifiedCallerId`,
`CallRecord`, `CallRecordPage`, `Customer`, `CustomerPage`, `Fax`,
`FaxAccount`, `FaxAccountNumber`, `FaxAccountPage`, `FaxAccountUser`,
`FaxAccountUserPage`, `FaxDocument`, `FaxPage`, `InboundMessage`,
`InboundMessageMediaItem`, `InboundMessageMediaWithLink`,
`InboundMessagePage`, `HostedMessagingOrder`, `MediaLink`, `MessageEvent`, `MessagingEnablement`
(each of its variants), `MessageSender`, `OutboundMessage`,
`OutboundMessageMediaItem`, `PbxCall`,
`PbxDevice`, `PbxDevicePage`, `PbxNumber`, `PbxSubscriber`, `PbxSubscriberPage`, `PortOrder`, `Recording`,
`SipTrunk`, `SipTrunkAddress`, `SipTrunkDestination`, `Tenant`, `ZtpDevice`,
`Transcript`, `TranscriptChannel`, `TranscriptSegment`, `Voicemail`, `VoicemailList`, `WebhookDelivery`, `WebhookDeliveryPage`, `WebhookEndpoint`,
`WebhookEndpointPage`, `WebhookTestDelivery` and `WebhookTestDeliveryPage` are frozen plain objects, and each keeps the JSON it was
built from in `.raw` — so a member the API adds after this release reaches
you without a new SDK. A member the API did not send reads `null`.

The whole endpoint surface is typed from the OpenAPI document at
`src/_generated/schema.d.ts`. Those types are private: they are regenerated
wholesale by `scripts/generate.sh`, and none of them is published in this
package's own types.

## Licence

MIT.
