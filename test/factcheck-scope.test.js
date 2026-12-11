"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");
const FactCheck = require("../factcheck.js");

test("a date match cannot certify the unsupported incident claim from the public audit", () => {
  const result = FactCheck.check(
    "Acme had 12 incidents in 2025. Beta had 3 incidents in 2025.",
    "Acme had 3 incidents in 2025. Acme eliminated all incidents in 2025."
  );
  assert.equal(result.sentences[0].verdict, "review");
  const second = result.sentences[1];
  assert.equal(second.verdict, "fields_matched");
  assert.equal(second.claim_status, "needs_review");
  assert.deepEqual(second.checked_fields.map((field) => field.text), ["2025"]);
  assert.deepEqual(second.checked_fields[0].source_contexts, ["Acme had 12 incidents in 2025."]);
  assert.match(second.unchecked, /full meaning/);
  assert.equal(result.counts.fields_matched, 1);
  assert.equal(Object.hasOwn(result.counts, "supported"), false);
});

test("unrelated unchecked predicates remain unverified even when every number matches", () => {
  const source = "Harbour Tools recorded 4 orders in 2025.";
  for (const answer of [
    "Harbour Tools guaranteed compliance in 2025.",
    "Harbour Tools won an international award in 2025.",
    "Harbour Tools sold 4 counterfeit products in 2025.",
    "Harbour Tools recorded 4 orders in 2025."
  ]) {
    const row = FactCheck.check(source, answer).sentences[0];
    assert.equal(row.claim_status, "needs_review", answer);
    assert.equal(row.verdict, "fields_matched", answer);
    assert.match(row.unchecked, /reliability of the source/, answer);
    assert.ok(row.checked_fields.every((field) => field.kind === "figure"), answer);
  }
});

test("a quoted phrase match does not establish speaker attribution or truth", () => {
  const result = FactCheck.check(
    'Alpha Labs said "READY FOR RELEASE". Beta Labs asked for further review.',
    'Beta Labs said "ready for release".'
  );
  const row = result.sentences[0];
  assert.equal(row.verdict, "fields_matched");
  assert.equal(row.claim_status, "needs_review");
  assert.deepEqual(row.checked_fields.map((field) => [field.kind, field.text]), [["quote", "ready for release"]]);
  assert.match(row.checked_fields[0].comparison, /case, spacing/);
  assert.ok(!row.reasons.some((reason) => reason.includes("word for word")));
});

test("a matching date stays visible without overriding a conflicting amount", () => {
  const result = FactCheck.check(
    "Acme Ltd reported revenue of £5 million in 2025.",
    "Acme Ltd reported revenue of £8 million in 2025."
  );
  const row = result.sentences[0];
  assert.equal(row.verdict, "refused");
  assert.deepEqual(row.checked_fields.map((field) => field.text), ["2025"]);
  assert.equal(row.claim_status, "needs_review");
  assert.equal(result.counts.refused, 1);
  assert.equal(result.counts.fields_matched, 0);
});

test("the API identifies its bounded contract for empty, unchecked and unknown answers", () => {
  const empty = FactCheck.check("", "");
  assert.equal(empty.schema_version, 2);
  assert.equal(empty.scope, "numeric_and_quote_consistency");
  assert.deepEqual(empty.counts, { fields_matched: 0, refused: 0, review: 0, unknown: 0, unchecked: 0 });
  const rows = FactCheck.check("A product page was unavailable.", "It is excellent. The price is unknown.").sentences;
  assert.deepEqual(rows.map((row) => row.verdict), ["unchecked", "unknown"]);
  for (const row of rows) {
    assert.equal(row.claim_status, "needs_review");
    assert.deepEqual(row.checked_fields, []);
  }
  assert.ok(!rows[1].reasons.some((reason) => reason.includes("not guessing is right")));
});
