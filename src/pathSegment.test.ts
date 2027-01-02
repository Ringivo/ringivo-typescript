/**
 * Every id a public method puts in a path is ONE path segment, or a refusal.
 *
 * `""`, `"."` and `".."` get past `encodeURIComponent` and still steer the
 * request: the empty id collapses into the collection, and the two dot
 * segments are resolved by URL parsing — `/v1/inbound-messages/..` is sent as
 * `/v1/`. This walks every public method that takes an id, so a new method
 * that skips the guard fails here. The mock server answers the token request
 * only: an id that got through would reach a URL nobody handles, and msw
 * fails that request with its own error, not the refusal asserted below.
 */
import { HttpResponse, http } from "msw";
import { beforeEach, describe, expect, it } from "vitest";

import { mockServer } from "../tests/msw.js";
import { Ringivo } from "./index.js";
import { pathSegment } from "./pathSegment.js";

const BASE_URL = "https://api.yourprovider.example";
const ID = "0198c4a1-2b3c-7d4e-8f50-1a2b3c4d5e6f";

const server = mockServer();

beforeEach(() => {
  server.use(
    http.post(`${BASE_URL}/oauth/token`, () =>
      HttpResponse.json({ token_type: "Bearer", access_token: "tok", expires_in: 3600 }),
    ),
  );
});

function client(): Ringivo {
  return new Ringivo({
    baseUrl: BASE_URL,
    clientId: "cid",
    clientSecret: "csecret",
    tenant: "0198c4a1-3d4e-7f50-a1b2-c3d4e5f6a7b8",
    scopes: ["fax:read"],
  });
}

type Call = (ringivo: Ringivo, id: string) => Promise<unknown>;

const CALLS: Array<[string, Call, string]> = [
  ["faxes.get", (r, id) => r.faxes.get(id), "a fax id is required"],
  ["faxes.cancel", (r, id) => r.faxes.cancel(id), "a fax id is required"],
  ["faxes.mediaLink", (r, id) => r.faxes.mediaLink(id), "a fax id is required"],
  ["faxes.thumbnailLink", (r, id) => r.faxes.thumbnailLink(id), "a fax id is required"],
  ["faxes.media", (r, id) => r.faxes.media(id), "a fax id is required"],
  ["faxAccounts.get", (r, id) => r.faxAccounts.get(id), "a fax account id is required"],
  ["faxAccounts.numbers", (r, id) => r.faxAccounts.numbers(id), "a fax account id is required"],
  [
    "faxAccounts.update",
    (r, id) => r.faxAccounts.update(id, { name: "x" }),
    "a fax account id is required",
  ],
  ["faxAccounts.delete", (r, id) => r.faxAccounts.delete(id), "a fax account id is required"],
  [
    "faxAccountUsers.get",
    (r, id) => r.faxAccountUsers.get(id),
    "a fax account user id is required",
  ],
  [
    "faxAccountUsers.delete",
    (r, id) => r.faxAccountUsers.delete(id),
    "a fax account user id is required",
  ],
  [
    "webhookEndpoints.get",
    (r, id) => r.webhookEndpoints.get(id),
    "a webhook endpoint id is required",
  ],
  [
    "webhookEndpoints.update",
    (r, id) => r.webhookEndpoints.update(id, { active: false }),
    "a webhook endpoint id is required",
  ],
  [
    "webhookEndpoints.delete",
    (r, id) => r.webhookEndpoints.delete(id),
    "a webhook endpoint id is required",
  ],
  [
    "webhookEndpoints.rotateSecret",
    (r, id) => r.webhookEndpoints.rotateSecret(id),
    "a webhook endpoint id is required",
  ],
  [
    "webhookEndpoints.sendTest",
    (r, id) => r.webhookEndpoints.sendTest(id),
    "a webhook endpoint id is required",
  ],
  [
    "webhookDeliveries.get",
    (r, id) => r.webhookDeliveries.get(id),
    "a webhook delivery id is required",
  ],
  [
    "webhookTestDeliveries.get",
    (r, id) => r.webhookTestDeliveries.get(id),
    "a webhook test id is required",
  ],
  [
    "webhookTestDeliveries.wait",
    (r, id) => r.webhookTestDeliveries.wait(id),
    "a webhook test id is required",
  ],
  ["customers.get", (r, id) => r.customers.get(id), "a customer id is required"],
  [
    "customers.setAppPage",
    (r, id) => r.customers.setAppPage(id, { url: "https://a.example", label: "A" }),
    "a customer id is required",
  ],
  ["customers.getAppPage", (r, id) => r.customers.getAppPage(id), "a customer id is required"],
  ["customers.clearAppPage", (r, id) => r.customers.clearAppPage(id), "a customer id is required"],
  [
    "customers.setRoleAppPage (customer)",
    (r, id) => r.customers.setRoleAppPage(id, "Office Manager", { url: "https://a.example", label: "A" }),
    "a customer id is required",
  ],
  [
    "customers.setRoleAppPage (role)",
    (r, id) => r.customers.setRoleAppPage(ID, id, { url: "https://a.example", label: "A" }),
    "a role is required",
  ],
  [
    "customers.getRoleAppPage (customer)",
    (r, id) => r.customers.getRoleAppPage(id, "Office Manager"),
    "a customer id is required",
  ],
  ["customers.getRoleAppPage (role)", (r, id) => r.customers.getRoleAppPage(ID, id), "a role is required"],
  [
    "customers.clearRoleAppPage (customer)",
    (r, id) => r.customers.clearRoleAppPage(id, "Office Manager"),
    "a customer id is required",
  ],
  ["customers.clearRoleAppPage (role)", (r, id) => r.customers.clearRoleAppPage(ID, id), "a role is required"],
  ["phoneNumbers.update", (r, id) => r.phoneNumbers.update(id, { notes: null }), "a phone number id is required"],
  [
    "phoneNumbers.setOutboundCallerName",
    (r, id) => r.phoneNumbers.setOutboundCallerName(id, "Harbor Dental"),
    "a phone number id is required",
  ],
  [
    "phoneNumbers.removeOutboundCallerName",
    (r, id) => r.phoneNumbers.removeOutboundCallerName(id),
    "a phone number id is required",
  ],
  ["verifiedCallerIds.get", (r, id) => r.verifiedCallerIds.get(id), "a verified caller id is required"],
  [
    "verifiedCallerIds.update",
    (r, id) => r.verifiedCallerIds.update(id, { label: null }),
    "a verified caller id is required",
  ],
  ["verifiedCallerIds.delete", (r, id) => r.verifiedCallerIds.delete(id), "a verified caller id is required"],
  [
    "verifiedCallerIds.subscribers",
    // `async`: a list refuses its id synchronously, before it builds the
    // PagePromise, and this turns that throw into the rejection asserted.
    async (r, id) => r.verifiedCallerIds.subscribers(id),
    "a verified caller id is required",
  ],
  [
    "verifiedCallerIds.sendCode",
    (r, id) => r.verifiedCallerIds.sendCode(id, { codeMethod: "call" }),
    "a verified caller id is required",
  ],
  [
    "verifiedCallerIds.verify",
    (r, id) => r.verifiedCallerIds.verify(id, { code: "123456" }),
    "a verified caller id is required",
  ],
  [
    "verifiedCallerIds.create (customer)",
    (r, id) => r.verifiedCallerIds.create({ customer: id, e164: "+15105550119", rightToUseConfirmed: true }),
    "a customer id is required",
  ],
  ["byotTrunks.get", (r, id) => r.byotTrunks.get(id), "a BYOT trunk id is required"],
  ["byotTrunks.update", (r, id) => r.byotTrunks.update(id, { name: "x" }), "a BYOT trunk id is required"],
  ["byotTrunks.delete", (r, id) => r.byotTrunks.delete(id), "a BYOT trunk id is required"],
  ["outboundRoutes.get", (r, id) => r.outboundRoutes.get(id), "an outbound route id is required"],
  [
    "outboundRoutes.update",
    (r, id) => r.outboundRoutes.update(id, { note: null }),
    "an outbound route id is required",
  ],
  ["outboundRoutes.delete", (r, id) => r.outboundRoutes.delete(id), "an outbound route id is required"],
  [
    "inboundMessages.get",
    (r, id) => r.inboundMessages.get(id),
    "an inbound message id is required",
  ],
  ["pbx.callRecords.get", (r, id) => r.pbx.callRecords.get(id), "a call record id is required"],
  [
    "pbx.callRecords.recordings",
    (r, id) => r.pbx.callRecords.recordings(id),
    "a call record id is required",
  ],
  [
    "pbx.callRecords.transcripts",
    (r, id) => r.pbx.callRecords.transcripts(id),
    "a call record id is required",
  ],
  [
    "pbx.callRecords.transcript (call record)",
    (r, id) => r.pbx.callRecords.transcript(id, ID),
    "a call record id is required",
  ],
  [
    "pbx.callRecords.transcript (recording)",
    (r, id) => r.pbx.callRecords.transcript(ID, id),
    "a recording id is required",
  ],
  [
    "pbx.callRecords.requestTranscript (call record)",
    (r, id) => r.pbx.callRecords.requestTranscript(id, ID),
    "a call record id is required",
  ],
  [
    "pbx.callRecords.requestTranscript (recording)",
    (r, id) => r.pbx.callRecords.requestTranscript(ID, id),
    "a recording id is required",
  ],
  ["pbx.subscribers.get", (r, id) => r.pbx.subscribers.get(id), "a pbx subscriber id is required"],
  [
    "pbx.subscribers.call",
    (r, id) => r.pbx.subscribers.call(id, { destination: "1001" }),
    "a pbx subscriber id is required",
  ],
  [
    "pbx.subscribers.setAppPage",
    (r, id) => r.pbx.subscribers.setAppPage(id, { url: "https://a.example", label: "A" }),
    "a pbx subscriber id is required",
  ],
  [
    "pbx.subscribers.getAppPage",
    (r, id) => r.pbx.subscribers.getAppPage(id),
    "a pbx subscriber id is required",
  ],
  [
    "pbx.subscribers.clearAppPage",
    (r, id) => r.pbx.subscribers.clearAppPage(id),
    "a pbx subscriber id is required",
  ],
  ["pbx.devices.get", (r, id) => r.pbx.devices.get(id), "a pbx device id is required"],
  ["pbx.contacts.get", (r, id) => r.pbx.contacts.get(id), "a contact id is required"],
  ["pbx.contacts.update", (r, id) => r.pbx.contacts.update(id, { email: null }), "a contact id is required"],
  ["pbx.contacts.delete", (r, id) => r.pbx.contacts.delete(id), "a contact id is required"],
  [
    "pbx.contacts.create (customer)",
    (r, id) => r.pbx.contacts.create({ customer: id, lastName: "Lovelace" }),
    "a customer id is required",
  ],
  ["pbx.voicemails.list", (r, id) => r.pbx.voicemails.list(id), "a pbx subscriber id is required"],
  [
    "pbx.voicemails.get (subscriber)",
    (r, id) => r.pbx.voicemails.get(id, "vm-1"),
    "a pbx subscriber id is required",
  ],
  ["pbx.voicemails.get (key)", (r, id) => r.pbx.voicemails.get(ID, id), "a voicemail key is required"],
  ["pbx.voicemails.save (subscriber)", (r, id) => r.pbx.voicemails.save(id, "vm-1"), "a pbx subscriber id is required"],
  ["pbx.voicemails.save (key)", (r, id) => r.pbx.voicemails.save(ID, id), "a voicemail key is required"],
  [
    "pbx.voicemails.delete (subscriber)",
    (r, id) => r.pbx.voicemails.delete(id, "vm-1"),
    "a pbx subscriber id is required",
  ],
  ["pbx.voicemails.delete (key)", (r, id) => r.pbx.voicemails.delete(ID, id), "a voicemail key is required"],
];

describe.each(CALLS)("%s", (_name, call, refusal) => {
  it.each(["", ".", ".."])("refuses %j before any request", async (id) => {
    await expect(call(client(), id)).rejects.toThrow(refusal);
  });
});

describe("pathSegment", () => {
  it("hands back an id that is one segment, dots inside it included", () => {
    expect(pathSegment(ID, "x")).toBe(ID);
    expect(pathSegment("...", "x")).toBe("...");
    expect(pathSegment("a.b", "x")).toBe("a.b");
  });

  it("names the dot segment it refused", () => {
    expect(() => pathSegment("..", "a fax id is required")).toThrow(
      'a fax id is required; got "..", a dot segment',
    );
  });
});
