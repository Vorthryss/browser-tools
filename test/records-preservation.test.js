"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");
const path = require("node:path");
const Records = require(process.env.RECORDS_MODULE ? path.resolve(process.env.RECORDS_MODULE) : "../records.js");

test("audit counterexample retains short phone and unknown country in both result and export", () => {
  const input = "name, phone, email, country\nDana Example, 12345, dana@example.com, GB\nLee Example, 07700 900123, lee@example.com, ZZ";
  const result = Records.clean(input);
  assert.equal(result.counts.kept, 2);
  assert.equal(result.counts.flagged, 2);
  assert.equal(result.rows[0].phone, "12345");
  assert.equal(result.rows[1].country, "ZZ");
  const csv = Records.toCsv(result.rows);
  assert.match(csv, /^name,phone,email,country,status,notes,source_lines,source_records\n/);
  assert.match(csv, /12345/);
  assert.match(csv, /ZZ/);
  assert.match(csv, /flagged/);
});

test("original text, whitespace and unknown values survive a duplicate merge", () => {
  const lines = ["Name,Phone,Email,Country,Customer note", "  DANA Example  ,07700 900123,dana@example.com,GB,alpha;beta", "Dana Example,+447700900123,DANA@example.com,GB,second unknown value"];
  const result = Records.clean(lines.join("\n"));
  assert.equal(result.counts.merged, 1);
  const row = result.rows[0];
  assert.equal(row.status, "flagged");
  assert.deepEqual(row.sources.map(s => s.text), lines.slice(1));
  assert.deepEqual(row.sources.map(s => s.line), [2, 3]);
  assert.ok(row.sources.every(s => s.header === lines[0]));
  assert.match(Records.toCsv(result.rows), /alpha;beta/);
  assert.match(Records.toCsv(result.rows), /second unknown value/);
});

test("header positions preserve blank fields, malformed addresses and unknown columns", () => {
  const result = Records.clean("email,country,name,phone,department\nnot-an-email,ZZ,,12345,Support");
  const row = result.rows[0];
  assert.equal(row.name, "");
  assert.equal(row.email, "not-an-email");
  assert.equal(row.country, "ZZ");
  assert.equal(row.phone, "12345");
  assert.equal(row.status, "flagged");
  assert.match(row.notes.join(" "), /Support/);
  assert.match(row.notes.join(" "), /not a full address/);
});

test("quoted punctuation never selects a different field separator", () => {
  const input = '"Example; Dana|QA\tTeam, Inc.",07700 900123,dana@example.com,GB';
  const row = Records.clean(input).rows[0];
  assert.equal(row.name, "Example; Dana|QA Team, Inc.");
  assert.equal(row.email, "dana@example.com");
  assert.equal(row.phone, "+447700900123");
  assert.equal(row.sources[0].text, input);
});

test("quoted multiline fields remain one record and subsequent physical lines remain traceable", () => {
  const first = '"Example,\r\nDana",07700 900123,dana@example.com,GB';
  const second = 'Lee Example,07700 900456,lee@example.com,GB';
  const result = Records.clean("name,phone,email,country\r\n" + first + "\r\n" + second + "\r\n");
  assert.equal(result.counts.read, 2);
  assert.equal(result.rows[0].name, "Example, Dana");
  assert.equal(result.rows[0].sources[0].text, first);
  assert.equal(result.rows[1].line, 4);
  assert.equal(result.rows[1].sources[0].text, second);
});

test("unclosed quotes keep the entire original remainder and require review", () => {
  const broken = '"Dana Example,07700 900123,dana@example.com,GB\nLee Example,12345,lee@example.com,ZZ';
  const result = Records.clean(broken);
  assert.equal(result.counts.flagged, 1);
  assert.equal(result.rows[0].sources[0].text, broken);
  assert.match(result.rows[0].notes.join(" "), /quote/i);
  assert.match(Records.toCsv(result.rows), /Lee Example/);
});

test("a header-like data row later in the input is retained, not silently skipped", () => {
  const result = Records.clean("Name,Phone,Email,Country\nDana Example,12345,dana@example.com,GB\nName,Phone,Email,Country");
  assert.equal(result.counts.read, 2);
  assert.equal(result.rows[1].sources[0].text, "Name,Phone,Email,Country");
  assert.equal(result.rows[1].status, "flagged");
});

test("short Arabic-Indic and Persian numbers remain phone candidates and require review", () => {
  for (const phone of ["١٢٣٤٥", "۱۲۳۴۵"]) {
    const row = Records.clean("Dana Example," + phone + ",dana@example.com,GB").rows[0];
    assert.equal(row.phone, phone);
    assert.equal(row.status, "flagged");
    assert.match(Records.toCsv([row]), new RegExp(phone));
  }
});

test("a phone-country conflict preserves both supplied values and requires review", () => {
  const row = Records.clean("name,phone,email,country\nDana Example,+44 7700 900123,dana@example.com,US").rows[0];
  assert.equal(row.phone, "+447700900123");
  assert.equal(row.country, "US");
  assert.equal(row.status, "flagged");
  assert.match(row.notes.join(" "), /GB.*US/);
});

test("unsupported phone characters cannot be stripped into an apparently valid phone", () => {
  for (const phone of ["call 07700 900123", "07700 900123 ext 42", "++447700900123"]) {
    assert.equal(Records.phone(phone, "GB").e164, null);
    const row = Records.clean("name,phone,email,country\nDana Example," + phone + ",dana@example.com,GB").rows[0];
    assert.equal(row.phone, phone);
    assert.equal(row.status, "flagged");
  }
});

test("all exported user-controlled columns receive formula-prefix protection", () => {
  const csv = Records.toCsv([{ name: "  =1+1", phone: "+447700900123", email: "@SUM(1)", country: "-1+1", status: "\t=1", notes: ["\r=1"], sources: [] }]);
  assert.match(csv, /\n'  =1\+1,'\+447700900123,'@SUM\(1\),'-1\+1,'\t=1,"'\r=1",,\[\]/);
});

test("all input records remain recoverable across conflicting and duplicate contacts", () => {
  const rows = [
    "Alice Example,07700 900123,alice@example.com,GB,ALPHA",
    "Bob Example,07700 900123,bob@example.com,GB,BETA",
    "Alice Example,+447700900123,ALICE@example.com,GB,GAMMA",
    "Lee Example,12345,lee@example.com,ZZ,DELTA"
  ];
  const result = Records.clean(rows.join("\n"));
  assert.equal(result.counts.read, 4);
  assert.equal(result.counts.kept, 3);
  assert.equal(result.counts.merged, 1);
  assert.deepEqual(result.rows.flatMap(row => row.sources).sort((a,b) => a.line - b.line).map(source => source.text), rows);
  for (const marker of ["ALPHA", "BETA", "GAMMA", "DELTA", "ZZ"]) assert.ok(Records.toCsv(result.rows).includes(marker));
});

test("a recognised header still permits the documented mixed row separators", () => {
  const result = Records.clean("name,phone,email,country\nDana Example;07700 900123;dana@example.com;GB\nLee Example|07700 900456|lee@example.com|GB");
  assert.equal(result.counts.kept, 2);
  assert.deepEqual(result.rows.map(row => row.phone), ["+447700900123", "+447700900456"]);
  assert.equal(result.counts.flagged, 0);
});

test("an explicit header delimiter takes precedence over punctuation in an unquoted note", () => {
  const input = "name,phone,email,country,note\nDana Example,07700 900123,dana@example.com,GB,alpha;beta;gamma;delta;omega";
  const row = Records.clean(input).rows[0];
  assert.equal(row.name, "Dana Example");
  assert.equal(row.phone, "+447700900123");
  assert.equal(row.email, "dana@example.com");
  assert.equal(row.country, "GB");
  assert.equal(row.status, "flagged");
  assert.match(row.notes.join(" "), /alpha;beta;gamma;delta;omega/);
});

test("invalid closed quote placement requires review without swallowing the next row", () => {
  for (const value of ['Da"na" Example', '"Dana"junk', 'Da"na Example']) {
    const first = value + ",07700 900123,dana@example.com,GB";
    const second = "Lee Example,07700 900456,lee@example.com,GB";
    const result = Records.clean(first + "\n" + second);
    assert.equal(result.counts.read, 2);
    assert.equal(result.rows[0].status, "flagged");
    assert.match(result.rows[0].notes.join(" "), /[Qq]uote/);
    assert.equal(result.rows[0].sources[0].text, first);
    assert.equal(result.rows[1].name, "Lee Example");
  }
});

test("empty and populated responses identify the provenance-preserving export contract", () => {
  for (const input of ["", "Dana Example,12345,dana@example.com,GB"]) {
    const result = Records.clean(input);
    assert.equal(result.schema_version, 2);
    assert.equal(result.scope, "contact_cleanup_with_provenance");
  }
});
