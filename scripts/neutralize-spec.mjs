// Take the platform's own name out of the vendored API description.
//
// The upstream description is written for one provider's documentation, and
// a few of its sentences name the platform behind it. This package is
// grey-label: nothing it ships may name that platform, and
// `src/_generated/schema.d.ts` carries the spec's descriptions as doc
// comments, which tsup copies into `dist/` where they reach the public types.
// So `scripts/generate.sh`, which the spec sync runs right after it vendors
// the file, rewrites those words first. tests/grey-label.test.ts holds the
// result over every file `npm pack` ships.
//
// The names are rot13-encoded, so this public file does not spell them. The
// same rules run in the Python SDK (scripts/neutralize_spec.py).
// Usage: node scripts/neutralize-spec.mjs spec/openapi.yaml
import { readFileSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

const rot13 = (s) =>
  s.replace(/[a-z]/g, (c) => String.fromCharCode(((c.charCodeAt(0) - 97 + 13) % 26) + 97));

const WORDS = ["gryvzngvp", "gryanzvp"].map(rot13);
const NAMES = WORDS.join("|");
const CAPITALIZED = WORDS.map((word) => word[0].toUpperCase() + word.slice(1)).join("|");

// Most specific first. A reserved header prefix is named by its role; a
// capitalized name in prose becomes "the platform"; any other spelling (an
// example or a value) becomes "platform", the API's own word for its
// termination.
const RULES = [
  [new RegExp(`starting(\\s+)\`X-(?:${NAMES})\``, "gi"), "starting$1with your provider's reserved prefix"],
  [new RegExp(`\`X-(?:${NAMES})-\\*\``, "gi"), "a header with that prefix"],
  [new RegExp(`\`X-(?:${NAMES})\``, "gi"), "your provider's reserved prefix"],
  [new RegExp(`\\b(?:${NAMES}) support\\b`, "gi"), "your provider's support"],
  [new RegExp(`\\b([Tt]he) (?:${CAPITALIZED})\\b`, "g"), "$1 platform"],
  [new RegExp(`\\b(?:${CAPITALIZED})\\b`, "g"), "the platform"],
  [new RegExp(`(?:${NAMES})`, "gi"), "platform"],
];

/** `text` with every rule applied in order. Running it twice changes nothing. */
export function neutralize(text) {
  return RULES.reduce((result, [pattern, replacement]) => result.replace(pattern, replacement), text);
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const path = process.argv[2];
  if (!path || process.argv.length !== 3) {
    console.error("usage: node scripts/neutralize-spec.mjs <spec/openapi.yaml>");
    process.exit(2);
  }
  writeFileSync(path, neutralize(readFileSync(path, "utf8")));
}
