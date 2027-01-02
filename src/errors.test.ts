/**
 * The error fold, from both sides of the line it straddles.
 *
 * `throwForResponse` folds two answer shapes into one typed error, and which
 * one arrives is decided by WHICH SURFACE refused:
 *
 *  - the mint, `POST /oauth/token`, answers RFC 6749's flat
 *    `{"error": ..., "error_description": ...}`;
 *  - every `/v1` resource answers a JSON:API error document.
 *
 * The JSON:API side is covered from the caller's side by the refusal tests in
 * faxes.test.ts; the mint's vocabulary is covered from the caller's side in
 * auth.test.ts. What is left for this file is the FOLD ITSELF — that both
 * shapes reach the same members, that the flat one puts its `error` where a
 * caller branches rather than only in a message, and that the two do not
 * shadow each other when a body could be read as either.
 */
import { type Server, createServer } from "node:http";
import type { AddressInfo } from "node:net";

import { describe, expect, it, vi } from "vitest";

import {
  ApiError,
  AuthenticationError,
  BadRequestError,
  ConflictError,
  InternalServerError,
  NotFoundError,
  PermissionDeniedError,
  RateLimitError,
  RecordingAudioMissingError,
  RingivoError,
  TranscriptionCappedError,
  UnprocessableEntityError,
  isRetryable,
  throwForResponse,
} from "./errors.js";

/** The typed error this response folds into, without the try/catch noise. */
async function fold(body: unknown, status: number): Promise<ApiError> {
  return foldRaw(JSON.stringify(body), status, "application/json");
}

/** The same, for a body that is not JSON at all and must not be assumed to be. */
async function foldRaw(body: string, status: number, contentType: string): Promise<ApiError> {
  const response = new Response(body, { status, headers: { "Content-Type": contentType } });

  return (await throwForResponse(response).catch((caught: unknown) => caught)) as ApiError;
}

/** The same again, for a refusal whose HEADERS are the thing under test. */
async function foldHeaders(status: number, headers: Record<string, string>): Promise<ApiError> {
  const response = new Response("<!DOCTYPE html><html><body>429</body></html>", {
    status,
    headers: { "Content-Type": "text/html", ...headers },
  });

  return (await throwForResponse(response).catch((caught: unknown) => caught)) as ApiError;
}

describe("the RFC 6749 flat error shape", () => {
  it("folds into the same typed error a JSON:API document would", async () => {
    const error = await fold(
      { error: "invalid_client", error_description: "Client authentication failed" },
      401,
    );

    expect(error).toBeInstanceOf(AuthenticationError);
    expect(error).toBeInstanceOf(ApiError);
    expect(error.statusCode).toBe(401);
    // `error` is the machine vocabulary here, so it lands on `code` — the
    // member a caller branches on — and not only in the message.
    expect(error.code).toBe("invalid_client");
    expect(error.errors[0]?.detail).toBe("Client authentication failed");
    expect(error.message).toContain("[invalid_client]");
    expect(error.message).toContain("Client authentication failed");
  });

  it("carries the whole mint vocabulary onto code, not just the one it was written for", async () => {
    // The five the mint can answer with. A fold that special-cased
    // `invalid_client` would pass the test above and fail every caller who
    // branched on one of the other four.
    //
    // Four of the five share a status: RFC 6749 section 5.2 gives the token
    // endpoint 400 for every refusal but a bad credential, so `code` is the
    // only member that separates them. `unauthorized_client` was a 403 until
    // 2026-08-21 and is a 400 now, which changed nothing here — the fold
    // reports whatever status arrived.
    //
    // `unsupported_grant_type` was missing from this list until 0.4.1, and
    // the omission is why the list is worth writing down: the spec and the
    // server have published five all along, and a table that names four
    // reads as the complete set to whoever copies it into a switch.
    const vocabulary = [
      { code: "unauthorized_client", status: 400 },
      { code: "invalid_request", status: 400 },
      { code: "invalid_scope", status: 400 },
      { code: "unsupported_grant_type", status: 400 },
      { code: "invalid_client", status: 401 },
    ];

    for (const { code, status } of vocabulary) {
      const error = await fold({ error: code, error_description: "why" }, status);
      expect(error.code, `the ${code} refusal`).toBe(code);
      expect(error.statusCode, `the ${code} refusal`).toBe(status);
    }
  });

  it("keeps a member the standard does not require and this client does not read", async () => {
    // Some OAuth servers add a `hint` beside the two required members, and a
    // parser that dropped whatever it did not recognise would take a detail
    // the caller could act on out of their reach. `raw` is the whole
    // document, so an unmodelled member survives the fold.
    const error = await fold(
      {
        error: "invalid_scope",
        error_description: "The requested scope is invalid, unknown, or malformed",
        hint: "Check the `fax:reed` scope",
      },
      400,
    );

    expect(error.code).toBe("invalid_scope");
    expect(error.errors[0]?.raw).toEqual({
      error: "invalid_scope",
      error_description: "The requested scope is invalid, unknown, or malformed",
      hint: "Check the `fax:reed` scope",
    });
  });

  it("survives a refusal that states an error and no description", async () => {
    // `error_description` is optional in RFC 6749. Absent, the caller still
    // gets the code to branch on and a message that says the status.
    const error = await fold({ error: "invalid_scope" }, 400);

    expect(error.code).toBe("invalid_scope");
    expect(error.errors[0]?.detail).toBeNull();
    expect(error.message).toContain("[invalid_scope]");
  });
});

describe("the rate limit's Retry-After", () => {
  it("reads the delta-seconds form, which is what the mint's limiter sends", async () => {
    // The 429 is the one refusal a caller can do something useful about, and
    // the seconds to wait were on the response all along — reachable only by
    // digging the raw header out of a Response the caller never gets handed.
    const error = await foldHeaders(429, { "Retry-After": "60" });

    expect(error.statusCode).toBe(429);
    expect(error.retryAfter).toBe(60);
  });

  it("reads the HTTP-date form too, as seconds from now", async () => {
    // BOTH FORMS ARE LEGAL (RFC 9110 section 10.2.3) and the caller does not
    // get to choose which one arrives. Reading only the integer would answer
    // `undefined` against a perfectly conformant server. It is converted
    // rather than surfaced as a Date so a caller has ONE type to sleep on.
    vi.useFakeTimers();
    try {
      vi.setSystemTime(new Date("2026-08-22T12:00:00Z"));
      const error = await foldHeaders(429, { "Retry-After": "Sat, 22 Aug 2026 12:02:00 GMT" });

      expect(error.retryAfter).toBe(120);
    } finally {
      vi.useRealTimers();
    }
  });

  it("floors a date already past at zero instead of answering a negative sleep", async () => {
    // A skewed clock, or a queued retry read late. Zero means "go now",
    // which is an instruction; a negative number is one a caller would hand
    // to setTimeout, where it means the same thing but only by accident.
    vi.useFakeTimers();
    try {
      vi.setSystemTime(new Date("2026-08-22T12:00:00Z"));
      const error = await foldHeaders(429, { "Retry-After": "Sat, 22 Aug 2026 11:58:00 GMT" });

      expect(error.retryAfter).toBe(0);
    } finally {
      vi.useRealTimers();
    }
  });

  it("says nothing rather than inventing a number it cannot justify", async () => {
    // `undefined` is "the server gave no instruction", which is the caller's
    // cue to use their own backoff. A number invented here would be read as
    // the server's, which is worse than silence.
    //
    // THE LAST TWO ARE THE TRAP, and they are why the date branch may not
    // simply be `Date.parse`. That function is far more forgiving than the
    // grammar: `Date.parse("-5")` is 2001-05-01 and `Date.parse("1.5")` is
    // 2001-01-05 — both real dates, both in the past, so a naive fallback
    // would answer `0` ("retry immediately") for a header that is malformed.
    // `Date.parse("60")` is 1960, which is why the digits are read FIRST.
    const nothing = [
      ["no header at all", {}],
      ["a word", { "Retry-After": "soon" }],
      ["an empty value", { "Retry-After": "" }],
      ["a negative count", { "Retry-After": "-5" }],
      ["a fractional count", { "Retry-After": "1.5" }],
    ] as const;

    for (const [what, headers] of nothing) {
      const error = await foldHeaders(429, headers);
      expect(error.retryAfter, what).toBeUndefined();
    }
  });

  it("is undefined on a refusal that carried no such header, whatever the status", async () => {
    // Nothing about it is 429-only: the member is absent unless the server
    // sent one, so a caller reads `retryAfter` and not the status to decide
    // whether they were told to wait.
    const error = await fold({ error: "invalid_scope" }, 400);

    expect(error.retryAfter).toBeUndefined();
  });
});

describe("the two shapes side by side", () => {
  it("reads a JSON:API document as JSON:API even when it also carries an error member", async () => {
    // The shapes are decided by surface, not sniffed per body — but nothing
    // stops a `/v1` error document growing a top-level `error` member, and
    // the richer shape is the one that must win. `errors[]` carries a
    // `source` that names the member to fix; the flat branch has no such
    // thing to offer.
    const error = await fold(
      {
        errors: [
          {
            status: "422",
            code: "validation_failed",
            detail: "The to field format is invalid.",
            source: { parameter: "to" },
          },
        ],
        error: "invalid_request",
      },
      422,
    );

    expect(error.code).toBe("validation_failed");
    expect(error.errors[0]?.source).toEqual({ parameter: "to" });
  });

  it("gives a body that is not even JSON back to the caller whole", async () => {
    // THE RATE LIMIT, AND IT ARRIVES AS AN HTML PAGE. The limiter sits in
    // front of the mint and is not part of either contract, so its 429 is
    // `text/html` whatever `Accept` was sent — measured against the running
    // platform, not assumed. A parser that took "the mint answers JSON" as
    // licence to call `JSON.parse` without a guard would throw a SyntaxError
    // here and bury a plain rate limit under a crash in the error handler.
    //
    // So the STATUS is the contract and the body is not: nothing is invented
    // from it, it survives verbatim on `.body`, and it is excerpted into the
    // message for whoever reads the log line.
    const page = "<!DOCTYPE html><html><body><h1>429 Too Many Requests</h1></body></html>";
    const error = await foldRaw(page, 429, "text/html");

    expect(error).toBeInstanceOf(ApiError);
    expect(error).not.toBeInstanceOf(AuthenticationError);
    expect(error.statusCode).toBe(429);
    expect(error.code).toBeNull();
    expect(error.errors).toEqual([]);
    expect(error.body).toBe(page);
    expect(error.message).toContain("429 Too Many Requests");
  });

  it("gives back a JSON body it can read as neither shape", async () => {
    // The other half of "neither shape": parseable, but carrying no `errors`
    // array and no `error` member. Nothing is invented from that either.
    const error = await fold({ message: "Something went wrong." }, 503);

    expect(error.statusCode).toBe(503);
    expect(error.code).toBeNull();
    expect(error.errors).toEqual([]);
    expect(error.message).toContain("Something went wrong.");
  });
});

/**
 * `isRetryable()`: the API's retry contract, as one table — retry on no
 * answer, 408, 429 and any 5xx; never on any other refusal.
 *
 * "No answer" is asserted against REAL failures of Node's own `fetch`, from a
 * local socket nobody listens on and a local server that hangs up, not
 * against hand-built look-alikes: the shape of those errors is the
 * runtime's, and a test that built its own would agree with itself.
 */
describe("isRetryable", () => {
  function apiError(status: number): ApiError {
    return new ApiError(`HTTP ${status}`, { statusCode: status });
  }

  async function listening(handler: Parameters<typeof createServer>[1]): Promise<Server> {
    const server = createServer(handler);
    await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
    return server;
  }

  function urlOf(server: Server): string {
    return `http://127.0.0.1:${(server.address() as AddressInfo).port}/`;
  }

  async function failure(run: () => Promise<unknown>): Promise<unknown> {
    return run().then(
      () => {
        throw new Error("expected the call to fail");
      },
      (caught: unknown) => caught,
    );
  }

  it.each([408, 429, 500, 502, 503, 504, 599])("retries a %i", (status) => {
    expect(isRetryable(apiError(status))).toBe(true);
  });

  it("never retries a 500 internal_error, which is refused again until the API is repaired", async () => {
    const error = await fold({ errors: [{ status: "500", code: "internal_error" }] }, 500);

    expect(isRetryable(error)).toBe(false);
  });

  it.each([400, 403, 404, 409, 410, 413, 415, 422])("never retries a %i unchanged", (status) => {
    expect(isRetryable(apiError(status))).toBe(false);
  });

  it("retries a 409 idempotency_key_in_use, which asks for the same key again", async () => {
    // The first request with this `Idempotency-Key` still runs. The API's own
    // answer says to retry after `Retry-After` WITH THE SAME KEY to get the
    // first request's result — a new key could do the act twice. So "try
    // this call again, unchanged" is exactly the contract.
    const response = new Response(
      JSON.stringify({ errors: [{ status: "409", code: "idempotency_key_in_use" }] }),
      { status: 409, headers: { "Content-Type": "application/vnd.api+json", "Retry-After": "15" } },
    );
    const error = (await throwForResponse(response).catch((caught: unknown) => caught)) as ApiError;

    expect(isRetryable(error)).toBe(true);
    expect(error.retryAfter).toBe(15);
  });

  it.each(["fax_account_suspended", "recording_audio_missing", "idempotency_key_reused", "conflict"])(
    "never retries any other 409 unchanged (%s)",
    async (code) => {
      // Only the one code is carved out: these answer the same however often
      // they are sent.
      const error = await fold({ errors: [{ status: "409", code }] }, 409);

      expect(isRetryable(error)).toBe(false);
    },
  );

  it("does not retry a refused credential", () => {
    expect(isRetryable(new AuthenticationError("HTTP 401", { statusCode: 401 }))).toBe(false);
  });

  it("retries a connection nobody accepted", async () => {
    const server = await listening(() => undefined);
    const url = urlOf(server);
    await new Promise((resolve) => server.close(resolve));

    const error = await failure(() => fetch(url));

    expect(error).toBeInstanceOf(TypeError);
    expect(isRetryable(error)).toBe(true);
  });

  it("retries a connection the server hung up on", async () => {
    const server = await listening((request) => request.socket.destroy());

    const error = await failure(() => fetch(urlOf(server)));
    server.close();

    expect(isRetryable(error)).toBe(true);
  });

  it("retries a request that ran out of time", async () => {
    const server = await listening(() => undefined);

    const error = await failure(() =>
      fetch(urlOf(server), { signal: AbortSignal.timeout(50) }),
    );
    server.closeAllConnections();
    server.close();

    expect((error as Error).name).toBe("TimeoutError");
    expect(isRetryable(error)).toBe(true);
  });

  it.each([
    ["an unknown URL scheme", "ftp://127.0.0.1/"],
    ["a port fetch forbids", "http://127.0.0.1:1/"],
    ["a URL that does not parse", "not a url"],
  ])("does not retry %s, which this client caused", async (_name, url) => {
    const error = await failure(() => fetch(url));

    expect(error).toBeInstanceOf(TypeError);
    expect(isRetryable(error)).toBe(false);
  });

  it.each([
    ["an Error", new Error("bad")],
    ["a RingivoError", new RingivoError("x")],
    ["a TypeError with no cause", new TypeError("scopes is required")],
    ["a string", "fetch failed"],
    ["null", null],
    ["undefined", undefined],
  ])("does not retry %s, which this package did not throw for the API", (_name, error) => {
    expect(isRetryable(error)).toBe(false);
  });
});

describe("the class a refusal becomes", () => {
  async function thrown(status: number, body: object = {}, headers: Record<string, string> = {}): Promise<unknown> {
    return throwForResponse(
      new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/vnd.api+json", ...headers } }),
    ).catch((caught: unknown) => caught);
  }

  it.each([
    [400, BadRequestError],
    [401, AuthenticationError],
    [403, PermissionDeniedError],
    [404, NotFoundError],
    [409, ConflictError],
    [422, UnprocessableEntityError],
    [429, RateLimitError],
    [500, InternalServerError],
    [503, InternalServerError],
    [418, ApiError],
  ] as const)("a %i is a %s, and still an ApiError", async (status, Class) => {
    const error = await thrown(status, { errors: [{ status: String(status) }] }, { "X-Request-Id": "req-1" });

    expect((error as Error).constructor).toBe(Class);
    expect(error).toBeInstanceOf(ApiError);
    expect((error as ApiError).statusCode).toBe(status);
    expect((error as ApiError).headers.get("x-request-id")).toBe("req-1");
  });

  it("a code with a class of its own wins, and that class is still its status's", async () => {
    const capped = await thrown(429, { errors: [{ status: "429", code: "transcription_capped" }] });
    expect((capped as Error).constructor).toBe(TranscriptionCappedError);
    expect(capped).toBeInstanceOf(RateLimitError);

    const missing = await thrown(409, { errors: [{ status: "409", code: "recording_audio_missing" }] });
    expect((missing as Error).constructor).toBe(RecordingAudioMissingError);
    expect(missing).toBeInstanceOf(ConflictError);
  });
});
