// Tests for the records cleanup. Run: node --test
"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");
const Records = require("../records.js");

test("different people sharing a phone stay separate, flagged and present in CSV", () => {
  const result = Records.clean("Alice Example,07700 900123,alice@example.com,UK\nBob Example,07700 900123,bob@example.com,UK");
  assert.equal(result.counts.kept, 2);
  assert.equal(result.counts.merged, 0);
  assert.equal(result.counts.flagged, 2);
  assert.match(Records.toCsv(result.rows), /Alice Example.*alice@example.com/);
  assert.match(Records.toCsv(result.rows), /Bob Example.*bob@example.com/);
});

test("a second email is retained even when the name and phone match", () => {
  const result = Records.clean("Alice Example,07700 900123,alice@example.com,UK\nAlice Example,07700 900123,work@example.com,UK");
  assert.equal(result.counts.kept, 2);
  assert.equal(result.counts.flagged, 2);
  assert.match(Records.toCsv(result.rows), /work@example.com/);
});

test("exact duplicates of either person still merge after a shared-phone conflict", () => {
  const a = "Alice Example,07700 900123,alice@example.com,UK";
  const b = "Bob Example,07700 900123,bob@example.com,UK";
  for (const input of [[a,b,a,b], [b,a,b,a]]) {
    const result = Records.clean(input.join("\n"));
    assert.equal(result.counts.kept, 2);
    assert.equal(result.counts.merged, 2);
    assert.equal(result.counts.flagged, 2);
    assert.deepEqual(result.rows.map(r => r.email).sort(), ["alice@example.com", "bob@example.com"]);
  }
});

test("a sparse row cannot join two conflicting contacts through different keys", () => {
  const result = Records.clean("Alice Example,07700 900123,alice@example.com,UK\nBob Example,07700 900456,bob@example.com,UK\n,07700 900123,bob@example.com,UK");
  assert.equal(result.counts.kept, 3);
  assert.equal(result.counts.merged, 0);
  assert.equal(result.counts.flagged, 3);
});

test("a matching row's invalid field is kept rather than lost during a merge", () => {
  const result = Records.clean("Alice Example,07700 900123,alice@example.com,UK\nAlice Example,07700 900123,alice@example,UK");
  assert.equal(result.rows.length, 2);
  assert.match(Records.toCsv(result.rows), /alice@example,/);
});

test("comma-form names identify the same person without changing their written name", () => {
  const result = Records.clean('"Example, Alice",07700 900123,alice@example.com,UK\nAlice Example,,ALICE@example.com,UK');
  assert.equal(result.counts.merged, 1);
  assert.equal(result.rows[0].name, "Example, Alice");
});

test("an invalid email filling a blank is retained with its warning", () => {
  const result = Records.clean("Alice Example,07700 900123,,UK\nAlice Example,07700 900123,alice@example,UK");
  assert.equal(result.counts.merged, 1);
  assert.equal(result.counts.flagged, 1);
  assert.match(Records.toCsv(result.rows), /alice@example,/);
});

function one(line) {
  const result = Records.clean(line);
  return result.rows[0];
}

test("a UK number written the national way becomes international", () => {
  assert.equal(Records.phone("07700 900123", "GB").e164, "+447700900123");
  assert.equal(Records.phone("020 7946 0018", "GB").e164, "+442079460018");
});

test("the (0) in +44 (0)7700 is dropped", () => {
  assert.equal(Records.phone("+44 (0)7700 900123", "").e164, "+447700900123");
});

test("00 at the start means an international number", () => {
  const p = Records.phone("0044 7700 900123", "");
  assert.equal(p.e164, "+447700900123");
  assert.equal(p.country, "GB");
});

test("Arabic-Indic and Persian digits are read as digits", () => {
  assert.equal(Records.phone("٠٥٠ ٠٠٠ ٠٠٠٠", "AE").e164, "+971500000000");
  assert.equal(Records.phone("۰۵۰ ۰۰۰ ۰۰۰۰", "AE").e164, "+971500000000");
});

test("countries without a leading zero keep every digit", () => {
  assert.equal(Records.phone("210 000 000", "PT").e164, "+351210000000");
  assert.equal(Records.phone("600 000 000", "ES").e164, "+34600000000");
});

test("a US number may start with 1, and needs ten digits", () => {
  assert.equal(Records.phone("(202) 555-0143", "US").e164, "+12025550143");
  assert.equal(Records.phone("1-202-555-0143", "US").e164, "+12025550143");
  const short = Records.phone("555 0142", "US");
  assert.equal(short.e164, null);
  assert.match(short.note, /10 digits/);
});

test("a number with no country is left alone and flagged, never guessed", () => {
  const p = Records.phone("7700 900123", "");
  assert.equal(p.e164, null);
  assert.match(p.note, /country/);
});

test("a number with a country code we have no rules for is flagged", () => {
  const p = Records.phone("+999 123 456 789", "");
  assert.equal(p.e164, null);
  assert.match(p.note, /country code/);
});

test("the country is read from the number when the row has none", () => {
  assert.equal(one("Priya Nair, 0091 98000 00000, priya@example.com").country, "IN");
});

test("country names are read in English and Arabic", () => {
  assert.equal(Records.country("United Kingdom"), "GB");
  assert.equal(Records.country("uk"), "GB");
  assert.equal(Records.country("الإمارات"), "AE");
  assert.equal(Records.country("السعودية"), "SA");
  assert.equal(Records.country("مصر"), "EG");
  assert.equal(Records.country("Narnia"), null);
});

test("names are trimmed and given ordinary capitals only when they have none", () => {
  assert.equal(Records.name("  AMIRA   HASSAN "), "Amira Hassan");
  assert.equal(Records.name("james o'neill"), "James O'Neill");
  assert.equal(Records.name("anne-marie smith"), "Anne-Marie Smith");
  assert.equal(Records.name("Sofia de Marques"), "Sofia de Marques");
  assert.equal(Records.name("  ليلى   أحمد "), "ليلى أحمد");
});

test("emails are lower-cased and checked", () => {
  assert.deepEqual(Records.email(" Amira.Hassan@Example.COM "), { value: "amira.hassan@example.com", note: null });
  assert.equal(Records.email("mailto:tom@example.org").value, "tom@example.org");
  assert.match(Records.email("tom@example").note, /not a full address/);
});

test("cells are recognised by what they hold, in any order and with any separator", () => {
  const a = one("Amira Hassan, 010 0000 0000, amira@example.com, Egypt");
  const b = one("amira@example.com; Egypt; Amira Hassan; 010 0000 0000");
  const c = one("Egypt | 010 0000 0000 | Amira Hassan | amira@example.com");
  for (const row of [a, b, c]) {
    assert.equal(row.name, "Amira Hassan");
    assert.equal(row.phone, "+201000000000");
    assert.equal(row.email, "amira@example.com");
    assert.equal(row.country, "EG");
  }
});

test("a heading row is skipped", () => {
  const result = Records.clean("Name, Phone, Email, Country\nAmira Hassan, 010 0000 0000, amira@example.com, Egypt");
  assert.equal(result.rows.length, 1);
  assert.equal(result.counts.read, 1);
});

test("the same person twice becomes one record, and gaps are filled from the copy", () => {
  const text = [
    "\"  james   o'neill \", +44 (0)7700 900123, , UK",
    "James O'Neill; 07700 900123; JAMES@EXAMPLE.ORG; United Kingdom",
  ].join("\n");
  const result = Records.clean(text);
  assert.equal(result.rows.length, 1);
  assert.equal(result.rows[0].phone, "+447700900123");
  assert.equal(result.rows[0].email, "james@example.org");
  assert.equal(result.counts.merged, 1);
  assert.match(result.rows[0].notes.join(" "), /line 2/);
});

test("a shared email with different names or numbers keeps both original contacts", () => {
  const result = Records.clean("Tom Baker, (202) 555-0143, tom@example.org, USA\nT. Baker, (202) 555-0199, TOM@example.org, USA");
  assert.equal(result.rows.length, 2);
  assert.equal(result.counts.merged, 0);
  assert.equal(result.counts.flagged, 2);
  assert.match(Records.toCsv(result.rows), /\+12025550143/);
  assert.match(Records.toCsv(result.rows), /\+12025550199/);
});

test("a row with a problem is kept and flagged, with the reason", () => {
  const row = one("Tom Baker, 555 0142, tom@example, USA");
  assert.equal(row.status, "flagged");
  assert.equal(row.phone, "555 0142");
  assert.equal(row.notes.length, 2);
});

test("counts add up", () => {
  const text = [
    "Name, Phone, Email, Country",
    "AMIRA HASSAN, 010 0000 0000, Amira@Example.com, Egypt",
    "Amira Hassan, +20 10 0000 0000, amira@example.com, EG",
    "Tom Baker, 555 0142, tom@example, USA",
    "",
  ].join("\n");
  const c = Records.clean(text).counts;
  assert.deepEqual(c, { read: 3, kept: 2, merged: 1, fixed: 1, flagged: 1 });
});

test("the cleaned records can be written back as CSV, with quotes where needed", () => {
  const result = Records.clean("\"Smith, Anne\", 020 7946 0018, anne@example.org, UK");
  assert.equal(result.rows[0].name, "Smith, Anne");
  // The export keeps the four leading contact columns and now includes provenance.
  assert.ok(Records.toCsv(result.rows).startsWith("name,phone,email,country,status,notes,source_lines,source_records\n\"Smith, Anne\",'+442079460018,anne@example.org,GB,fixed,,1,"));
  assert.equal(result.rows[0].sources[0].text, "\"Smith, Anne\", 020 7946 0018, anne@example.org, UK");
});

test("empty input gives an empty result", () => {
  assert.deepEqual(Records.clean("").rows, []);
});

test("a cell that could run as a spreadsheet formula is made safe in the CSV", () => {
  const result = Records.clean("=SUM(A1:A9), 020 7946 0018, anne@example.org, UK");
  const csv = Records.toCsv(result.rows);
  assert.match(csv, /\n'=/);
  assert.match(csv, /,'\+442079460018,/);
});

test("a (0) is dropped even where the country has no leading zero", () => {
  assert.equal(Records.phone("+34 (0)600 000 000", "").e164, "+34600000000");
});

test("a leading zero is dropped even when the number is a valid length with it", () => {
  assert.equal(Records.phone("02 2000 0000", "EG").e164, "+20220000000");
});

test("there are rules for 19 countries, each with its calling code", () => {
  const all = Records.countries();
  assert.equal(all.length, 19);
  for (const c of all) assert.match(c.code, /^\+\d{1,3}$/);
  assert.equal(new Set(all.map((c) => c.iso)).size, 19);
});

test("a cell it cannot place is flagged and kept in the notes, never dropped", () => {
  const result = Records.clean("Dana Example,dana@example.com,UK,ZZ");
  const row = result.rows[0];
  assert.equal(row.status, "flagged");
  assert.ok(row.notes.some((n) => n.includes("“ZZ”")), JSON.stringify(row.notes));
  assert.equal(result.counts.flagged, 1);
});

test("a number too short to be a phone stays in the phone column, flagged", () => {
  const result = Records.clean("Dana Example,12345,dana@example.com,UK");
  const row = result.rows[0];
  assert.equal(row.phone, "12345");
  assert.equal(row.status, "flagged");
  assert.ok(row.notes.some((n) => /not a valid length/.test(n)), JSON.stringify(row.notes));
  assert.match(Records.toCsv(result.rows), /12345/);
});
