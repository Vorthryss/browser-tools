# Browser tools

[![test](https://github.com/Vorthryss/browser-tools/actions/workflows/test.yml/badge.svg)](https://github.com/Vorthryss/browser-tools/actions/workflows/test.yml)

Four small tools, each one JavaScript file with no dependencies. The same file runs in a browser and in Node, and
nothing you paste leaves your device. You can try all four at [vorthryss.com/proofs](https://vorthryss.com/proofs/).

| Tool | What it does | Tests | Try it |
|---|---|---|---|
| [factcheck.js](factcheck.js) | Compares numeric and quoted details with a supplied source using bounded context rules. Lists matched details, mismatches and review cases; every complete claim remains unverified. | 38 | [numeric and quote check](https://vorthryss.com/proofs/fact-check/) |
| [headers.js](headers.js) | Reviews a site's HTTP response headers and raises what a security review would: CSP, HSTS, framing, cookies, CORS, version leaks. Each finding comes with its fix, and the whole gets a grade. | 19 | [header review](https://vorthryss.com/proofs/header-review/) |
| [logs.js](logs.js) | Reads web server access logs and groups attacks by source: scanners, injection, path traversal, password guessing, probes for secrets. The most urgent comes first. | 16 | [log triage](https://vorthryss.com/proofs/log-triage/) |
| [records.js](records.js) | Formats contact fields using rules for 19 countries, flags uncertainty and conflicting records, and exports review notes plus the original input for every retained or merged source record. | 49 | [records cleanup](https://vorthryss.com/proofs/records-cleanup/) |

## Run it

```bash
node --test        # all repository tests; there is nothing to install
node examples.js   # one real run of each tool
```

CI runs both on Node 22, 24 and 26 for every push, and fails if `examples.js` prints anything other than
[examples.out.txt](examples.out.txt). So the output below is what the code prints, not a description of it.

## What they print

All input is made up: the shops, the people, and the addresses (documentation IP ranges and `example.com`).

```
NUMERIC AND QUOTE CONSISTENCY CHECK
  source: Northwind Hardware lists the drill at £89.00. Harbour Tools lists it at £94.50.
  i fields matched; claim needs review  Northwind Hardware sells it for £89.00.
                 The figure £89.00 is in the source with Northwind Hardware.
  ✕ refused    Harbour Tools also sells it for £89.00.
                 The source gives £89.00 in “Northwind Hardware lists the drill at £89.00”, not for Harbour Tools.
  ! review     Harbour Tools raised its price to £94.50.
                 The answer says the figure went up (“raised”); the source does not say so.

SECURITY HEADER REVIEW
  grade F (score 0 of 100)
  medium  No Content-Security-Policy
          fix: Content-Security-Policy: default-src 'self'; object-src 'none'; base-uri 'none'; frame-ancestors 'none'
  medium  Other sites can frame this page
          fix: Content-Security-Policy: frame-ancestors 'none' (or X-Frame-Options: DENY)
  medium  No Strict-Transport-Security
          fix: Strict-Transport-Security: max-age=31536000; includeSubDomains
  medium  Cookie “PHPSESSID” is not marked Secure
          fix: Set-Cookie: PHPSESSID=…; Secure
  medium  Cookie “PHPSESSID” can be read by scripts
          fix: Set-Cookie: PHPSESSID=…; HttpOnly
  medium  CORS allows credentials with a wildcard origin
          fix: Allow only the exact origins that need access, and allow credentials only for them.
  low     MIME sniffing is not turned off
          fix: X-Content-Type-Options: nosniff
  low     The server reveals its version
          fix: Remove the version from the Server header.
  low     X-Powered-By reveals the technology
          fix: Remove the X-Powered-By header.
  low     Cookie “PHPSESSID” has no SameSite
          fix: Set-Cookie: PHPSESSID=…; SameSite=Lax
  info    No Referrer-Policy
          fix: Referrer-Policy: strict-origin-when-cross-origin
  info    No Permissions-Policy
          fix: Permissions-Policy: camera=(), microphone=(), geolocation=()

LOG TRIAGE
  203.0.113.7   high   Password guessing, then a login that may have worked (5 failures, then a 302: check it)
  198.51.100.9  high   SQL injection attempt answered with a server error (check it first); Known scanner: Nikto; Probes for sensitive files
  9 lines read, 1 with nothing to report

RECORDS CLEANUP
  read 5, kept 4, merged 1, fixed 2, flagged 2
  line 2  fixed    Alice Example  +447700900123  alice@example.com  GB
                   Merged with line 3.
  line 4  fixed    بشير  +971501234567  AE
  line 5  flagged  Carlos Ruiz  +525512345678  carlos@example  MX
                   “carlos@example” is not a full address.
  line 6  flagged  Dana Example  12345  dana@example.com  GB
                   5 digits is not a valid length for the United Kingdom (needs 9 to 10 digits).
                   Not placed, kept here as written: “ZZ”.
```

## Use one in Node or in a page

```js
const FactCheck = require("./factcheck.js");
const result = FactCheck.check(source, answer);
```

In a page, `<script src="factcheck.js"></script>` defines `FactCheck`, and likewise `HeaderReview`, `LogTriage` and
`RecordsCleanup`.

| Tool | Call | Returns |
|---|---|---|
| `FactCheck` | `check(source, answer)` | `{ schema_version: 2, scope, sentences: [{ text, verdict, reasons, checked_fields, claim_status, unchecked }], counts }`. Detail verdicts: `fields_matched`, `refused`, `review`, `unknown`, `unchecked`. Every `claim_status` is `needs_review`. |
| `HeaderReview` | `review(text)`, or `review(parse(text))` | `{ grade, score, findings: [{ id, severity, title, detail, fix }], passed }` |
| `LogTriage` | `triage(text)` | `{ parsed, skipped, clean, sources: [{ ip, severity, labels, requests, statuses, evidence, first, last }] }` |
| `RecordsCleanup` | `clean(text)`, then `toCsv(rows)` | `{ schema_version: 2, scope: "contact_cleanup_with_provenance", rows: [{ line, name, phone, email, country, notes, status, sources: [{ line, text, header? }] }], counts }`. CSV includes normalized fields, review information and original source records. |

## Result contracts and export format

The numeric and quote check is a **bounded comparison**, not a truth detector. `scope` is
`numeric_and_quote_consistency`. `checked_fields` lists the matched figure or normalized quote; figure entries
include source contexts. `fields_matched` means those details passed the implemented comparisons. `refused`
means a checked detail did not match; it does not establish that the full sentence is false. No verdict verifies
arbitrary predicates, quote attribution or source reliability. A date such as 2025 can match while the surrounding
claim is unsupported. The response makes this remaining review explicit.

The API-v2 status change replaces the old `supported` verdict and count with `fields_matched`. Consumers must
migrate those keys and display `claim_status` and `unchecked`; the website UI rejects a mismatched engine version.

The cleanup API also uses schema version 2; consumers must handle the provenance fields and the website UI rejects a mixed-version engine. The CSV keeps `name,phone,email,country` as its first four columns and adds:

| Column | Meaning |
|---|---|
| `status` | `ok`, `fixed` or `flagged` under the implemented rules; not proof of identity or contact validity |
| `notes` | Review reasons and merge notes, separated by newlines within the CSV field |
| `source_lines` | Starting physical input line numbers, separated by semicolons |
| `source_records` | JSON array containing the original text and starting line for every source record, including merged copies and the original header when present |

Importers expecting exactly four columns must update their mapping. Review flagged rows and proposed merges before
importing them. The exporter prefixes formula-like values and international phone numbers with an apostrophe;
spreadsheet importers differ, so import those columns as text. The original values remain recoverable from
`source_records`. Use a CSV parser before parsing that JSON field; quoted multiline CSV fields are valid output.

## Corrections and their limits

- **Partial matching previously looked like a verified statement.** A matching year could produce a green
  sentence-level success even when the rest of the claim was unchecked. The engine now identifies matched
  details and requires review of the whole claim. New tests include the observed incident claim and independent
  predicate and quote-attribution cases.
- **Cleanup lost short or unclassified values from its useful output.** Short numbers now remain visible and
  flagged; unknown countries and other values are retained. Export now includes notes and original source
  records, including copies combined during a merge. Quote-aware parsing supports quoted separators and
  multiline records. These mechanisms preserve evidence for review; they do not make heuristic classification
  infallible.
- **Header review originally treated raw text as empty.** The earlier repair accepts raw response headers or
  parsed headers. Its grade is a review of the supplied headers, not a security assessment of a live site.

Repository changes and public deployment are separate. Check the website release evidence before assuming a
repository revision is the version served at a public URL. A passing local test run is not a deployment receipt.

## Limits, said plainly

- The numeric and quote check compares extracted details. It does not understand arbitrary meaning or prove
  the complete answer or its source true. Quotes match after case, spacing and apostrophe normalization.
- The header review judges only the headers you give it. It does not fetch a site or test the page itself.
- The log triage works from patterns in combined-format access logs. It shows a person what to check first;
  it does not decide what happened.
- Contact parsing is heuristic when no recognized header is present. Phone rules cover 19 countries, not every
  national numbering condition, active phone service or a person's identity. Unknown values, conflicting
  country/phone details, unsupported phone characters and malformed quotes require review. Original text is
  preserved to inspect or reverse normalization and merging.

## Terms

Copyright 2026 Shaaf. You are welcome to read and run this code to judge my work. For anything else, get in touch
through [vorthryss.com](https://vorthryss.com/).
