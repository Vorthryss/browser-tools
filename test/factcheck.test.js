// Tests for bounded numeric and quote consistency. Run: node --test assets/proofs/test/
"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");
const FactCheck = require("../factcheck.js");

test("a loss is not a profit even when the company and amount match", () => {
  assert.deepEqual(verdicts("Acme reported a loss of £5 million.", "Acme reported a profit of £5 million."), ["refused"]);
  assert.deepEqual(verdicts("Acme reported a profit of £5 million.", "Acme reported a loss of £5 million."), ["refused"]);
});

test("each amount stays with its financial measure in a sentence with several measures", () => {
  const source = "Acme reported revenue of £5 million and a loss of £2 million.";
  assert.deepEqual(verdicts(source, "Acme reported revenue of £5 million. Acme reported a loss of £2 million. Acme reported a profit of £2 million. Acme reported revenue of £2 million."), ["fields_matched", "fields_matched", "refused", "refused"]);
});

test("wording and amount notation can change without changing the measure", () => {
  assert.deepEqual(verdicts("Acme reported revenue of £5 million.", "Acme recorded £5m in revenue."), ["fields_matched"]);
  assert.deepEqual(verdicts("Acme recorded £5m in revenue.", "Acme reported revenue of £5 million."), ["fields_matched"]);
  assert.deepEqual(verdicts("Acme reported a loss of £5 million.", "Acme recorded losses of £5m."), ["fields_matched"]);
});

test("equal amounts for different measures do not hide a missing measure", () => {
  const source = "Acme reported revenue of £5m and expenses of £5m.";
  assert.deepEqual(verdicts(source, "Acme reported expenses of £5m. Acme reported a profit of £5m."), ["fields_matched", "refused"]);
});

test("a financial measure not named in the source needs a check", () => {
  assert.deepEqual(verdicts("Acme reported £5m.", "Acme reported a profit of £5m."), ["review"]);
});

test("an explicit unit cannot be supplied by a unitless number", () => {
  assert.deepEqual(verdicts("Acme sold 5 units.", "Acme sold £5."), ["refused"]);
  assert.deepEqual(verdicts("Sales rose 5 points.", "Sales rose 5%."), ["refused"]);
});

test("one-word measures and financial synonyms can still match", () => {
  assert.deepEqual(verdicts("Revenue was £5m.", "Revenue totalled £5 million."), ["fields_matched"]);
  assert.deepEqual(verdicts("Acme reported expenses of £5m.", "Acme reported expenditure of £5m."), ["fields_matched"]);
});

const SOURCE = [
  "Northwind Hardware lists the Atlas cordless drill at £89.00, in stock for next-day delivery.",
  "Harbour Tools lists the Atlas cordless drill at £94.50, with delivery in 3 working days.",
  "The Kestrel Supplies product page did not load, so no price was read.",
].join("\n");

function verdicts(source, answer) {
  return FactCheck.check(source, answer).sentences.map((s) => s.verdict);
}

test("the worked example: a figure tied to the wrong seller is refused", () => {
  const answer = "The cheapest seller is Northwind Hardware at £89.00. Harbour Tools also sells it for £89.00. " +
    "Kestrel Supplies has it for £79.00. Harbour Tools delivers in 3 working days.";
  const result = FactCheck.check(SOURCE, answer);
  assert.deepEqual(result.sentences.map((s) => s.verdict), ["fields_matched", "refused", "refused", "fields_matched"]);
  assert.match(result.sentences[1].reasons.join(" "), /Northwind Hardware/);
  assert.match(result.sentences[2].reasons.join(" "), /£79\.00 is not in the source/);
  assert.deepEqual(result.counts, { fields_matched: 2, refused: 2, review: 0, unknown: 0, unchecked: 0 });
});

test("a figure is matched by value, so £89 equals £89.00", () => {
  assert.deepEqual(verdicts(SOURCE, "Northwind Hardware charges £89."), ["fields_matched"]);
});

test("the same number in a different currency is refused", () => {
  assert.deepEqual(verdicts(SOURCE, "Northwind Hardware charges $89.00."), ["refused"]);
});

test("thousands separators do not matter", () => {
  assert.deepEqual(verdicts("Depot North holds 1,250 units.", "Depot North holds 1250 units."), ["fields_matched"]);
});

test("a figure with two subjects needs both in the same place in the source", () => {
  assert.deepEqual(verdicts(SOURCE, "Harbour Tools sells the Atlas drill for £89.00."), ["refused"]);
  assert.deepEqual(verdicts(SOURCE, "Harbour Tools sells the Atlas drill for £94.50."), ["fields_matched"]);
});

test("unknown wording is classified without certifying that the value is absent", () => {
  assert.deepEqual(verdicts(SOURCE, "The Kestrel Supplies price is unknown."), ["unknown"]);
});

test("a name that is not in the source is refused even without a figure", () => {
  assert.deepEqual(verdicts(SOURCE, "Falcon Tools also stocks it."), ["refused"]);
});

test("a sentence with nothing to check is marked as not checked", () => {
  assert.deepEqual(verdicts(SOURCE, "It is a good drill."), ["unchecked"]);
});

test("quotes must match the source under the documented normalization", () => {
  assert.deepEqual(verdicts(SOURCE, "Northwind says it is “in stock for next-day delivery”."), ["fields_matched"]);
  assert.deepEqual(verdicts(SOURCE, "Northwind says it has “free returns for a year”."), ["refused"]);
});

test("sentences split on full stops but not inside decimals", () => {
  assert.deepEqual(FactCheck.sentences("It costs £89.00. Next one."), ["It costs £89.00.", "Next one."]);
});

test("a capitalised first word is not taken for a name", () => {
  assert.deepEqual(FactCheck.names("The cheapest seller is Northwind Hardware at £89.00."), ["Northwind Hardware"]);
  assert.deepEqual(FactCheck.names("Prices start at £89.00."), []);
});

test("short all-capital words such as VAT are not names", () => {
  assert.deepEqual(verdicts(SOURCE, "Northwind Hardware charges £89.00 including VAT."), ["fields_matched"]);
});

test("a scale word is part of the figure, so £2.4m is not £2.4bn", () => {
  const source = "Acme Ltd reported revenue of £2.4m.";
  assert.deepEqual(verdicts(source, "Acme Ltd reported revenue of £2.4bn."), ["refused"]);
  assert.deepEqual(verdicts(source, "Acme Ltd reported revenue of £2.4 million."), ["fields_matched"]);
  assert.deepEqual(verdicts("Depot North holds 12k units.", "Depot North holds 12,000 units."), ["fields_matched"]);
  assert.equal(FactCheck.values("£2.4m in sales")[0].raw, "£2.4m");
});

test("digits inside a word are not figures", () => {
  assert.deepEqual(FactCheck.values("Model X2 costs £5").map((v) => v.raw), ["£5"]);
});

test("empty input gives an empty result", () => {
  assert.deepEqual(FactCheck.check("", "").sentences, []);
});

// Cases from an outside review of 15 Nov 2026 (reproduced on the preview), plus siblings.
test("a figure belongs to the subject in its own part of the sentence", () => {
  const source = "Northwind costs £89 and Harbour costs £49.";
  const wrong = FactCheck.check(source, "Harbour costs £89.").sentences[0];
  assert.equal(wrong.verdict, "refused");
  assert.match(wrong.reasons.join(" "), /Northwind/);
  assert.deepEqual(verdicts(source, "Northwind costs £89."), ["fields_matched"]);
  assert.deepEqual(verdicts(source, "Harbour costs £49."), ["fields_matched"]);
});

test("two subjects sharing one figure are not split apart", () => {
  assert.deepEqual(verdicts("Northwind Hardware and Harbour Tools both sell it at £89.", "Northwind Hardware sells it at £89."), ["fields_matched"]);
  assert.deepEqual(verdicts("Northwind Hardware and Harbour Tools both sell it at £89.", "Harbour Tools sells it at £89."), ["fields_matched"]);
});

test("a negation that only one side has needs a human check", () => {
  assert.deepEqual(verdicts("The temperature was 20 degrees.", "The temperature was not 20 degrees."), ["review"]);
  assert.deepEqual(verdicts("Northwind does not sell it for £89.", "Northwind sells it for £89."), ["review"]);
  assert.deepEqual(verdicts("Northwind does not sell it for £89.", "Northwind does not sell it for £89."), ["fields_matched"]);
});

test("an opposite direction is refused, and a direction the source lacks needs a check", () => {
  const rose = FactCheck.check("Revenue rose by 20%.", "Revenue fell by 20%.").sentences[0];
  assert.equal(rose.verdict, "refused");
  assert.match(rose.reasons.join(" "), /rose/);
  assert.deepEqual(verdicts("Revenue rose by 20%.", "Revenue rose by 20%."), ["fields_matched"]);
  assert.deepEqual(verdicts("Revenue was £2m in 2025.", "Revenue grew to £2m in 2025."), ["review"]);
});

test("saying unknown when the source gives the figure needs a check", () => {
  assert.deepEqual(verdicts(SOURCE, "The Northwind Hardware price is unknown."), ["review"]);
  assert.deepEqual(verdicts(SOURCE, "The Kestrel Supplies price is unknown."), ["unknown"]);
});

test("review is counted on its own", () => {
  const result = FactCheck.check("The temperature was 20 degrees.", "The temperature was not 20 degrees.");
  assert.equal(result.counts.review, 1);
});

// Found on 16 Nov 2026 by trying the download as a visitor would: a subject that only ever starts a sentence.
test("a one-word subject at the start of a sentence still ties the figure to it", () => {
  const source = "Northwind lists the drill at £89.00. Harbour lists it at £94.50.";
  const wrong = FactCheck.check(source, "Harbour sells it for £89.00.").sentences[0];
  assert.equal(wrong.verdict, "review");
  assert.match(wrong.reasons.join(" "), /does not mention Harbour/);
  assert.deepEqual(verdicts(source, "Harbour sells it for £94.50."), ["fields_matched"]);
  assert.deepEqual(verdicts(source, "Northwind sells it for £89.00."), ["fields_matched"]);
  assert.deepEqual(verdicts("Northwind costs £89 and Harbour costs £49.", "Northwind costs £49."), ["review"]);
});

test("the first word of a longer name is still that name", () => {
  const wrong = FactCheck.check(SOURCE, "Harbour sells it for £89.00.").sentences[0];
  assert.equal(wrong.verdict, "refused");
  assert.match(wrong.reasons.join(" "), /not for Harbour/);
  assert.deepEqual(verdicts(SOURCE, "Harbour sells it for £94.50."), ["fields_matched"]);
  assert.deepEqual(verdicts(SOURCE, "Kestrel has it for £89.00."), ["refused"]);
});

test("a subject that is an ordinary word is checked the same way", () => {
  const source = "Prices rose 5% in March. Sales fell 3%.";
  assert.deepEqual(verdicts(source, "Sales rose 5%."), ["review"]);
  assert.deepEqual(verdicts(source, "Prices rose 5%."), ["fields_matched"]);
  assert.deepEqual(verdicts(source, "Sales fell 3%."), ["fields_matched"]);
});

test("a subject matches in the singular or plural, and one the source never mentions needs a check", () => {
  assert.deepEqual(verdicts("The price is £89 at Northwind Hardware.", "Prices start at £89."), ["fields_matched"]);
  assert.deepEqual(verdicts(SOURCE, "Delivery takes 3 working days."), ["fields_matched"]);
  const other = FactCheck.check(SOURCE, "Shipping takes 3 working days.").sentences[0];
  assert.equal(other.verdict, "review");
  assert.match(other.reasons.join(" "), /does not mention Shipping/);
});

test("opening words that are not the subject are left alone", () => {
  for (const answer of ["Currently the drill costs £89.00.", "Today it costs £89.00.", "It costs £89.00.",
    "However, it costs £89.00 at Northwind Hardware.", "Expect to pay £89.00 at Northwind Hardware.",
    "Yesterday Northwind Hardware listed it at £89.00.", "Online it costs £89.00.", "Typically delivery takes 3 working days."]) {
    assert.deepEqual(verdicts(SOURCE, answer), ["fields_matched"], answer);
  }
});
