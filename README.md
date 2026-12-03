# Browser tools

[![test](https://github.com/shaafbleh/browser-tools/actions/workflows/test.yml/badge.svg)](https://github.com/shaafbleh/browser-tools/actions/workflows/test.yml)

Four small tools, each one JavaScript file with no dependencies. The same file runs in a browser and in Node, and
nothing you paste leaves your device. You can try all four at [vorthryss.com/proofs](https://vorthryss.com/proofs/).

| Tool | What it does | Tests | Try it |
|---|---|---|---|
| [factcheck.js](factcheck.js) | Checks an answer against its source, statement by statement. A figure tied to the wrong name, a different financial measure, a "not" on one side only, or "rose" against "fell" is refused. What the source does not say goes to a person. | 33 | [fact check](https://vorthryss.com/proofs/fact-check/) |
| [headers.js](headers.js) | Reviews a site's HTTP response headers and raises what a security review would: CSP, HSTS, framing, cookies, CORS, version leaks. Each finding comes with its fix, and the whole gets a grade. | 19 | [header review](https://vorthryss.com/proofs/header-review/) |
| [logs.js](logs.js) | Reads web server access logs and groups attacks by source: scanners, injection, path traversal, password guessing, probes for secrets. The most urgent comes first. | 16 | [log triage](https://vorthryss.com/proofs/log-triage/) |
| [records.js](records.js) | Cleans contact rows: phone numbers to international (E.164) form for 19 countries, Arabic-Indic digits read as digits, duplicates merged, and anything it cannot place kept and flagged, never guessed. | 33 | [records cleanup](https://vorthryss.com/proofs/records-cleanup/) |

## Run it

```bash
node --test        # all 101 tests; there is nothing to install
node examples.js   # one real run of each tool
```

CI runs both on Node 22, 24 and 26 for every push, and fails if `examples.js` prints anything other than
[examples.out.txt](examples.out.txt). So the output below is what the code prints, not a description of it.

## What they print

All input is made up: the shops, the people, and the addresses (documentation IP ranges and `example.com`).

```
FACT CHECK
  source: Northwind Hardware lists the drill at £89.00. Harbour Tools lists it at £94.50.
  ✓ supported  Northwind Hardware sells it for £89.00.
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
| `FactCheck` | `check(source, answer)` | `{ sentences: [{ text, verdict, reasons }], counts }` with verdicts supported, refused, review, unknown and unchecked |
| `HeaderReview` | `review(text)`, or `review(parse(text))` | `{ grade, score, findings: [{ id, severity, title, detail, fix }], passed }` |
| `LogTriage` | `triage(text)` | `{ parsed, skipped, clean, sources: [{ ip, severity, labels, requests, statuses, evidence, first, last }] }` |
| `RecordsCleanup` | `clean(text)`, then `toCsv(rows)` | `{ rows: [{ line, name, phone, email, country, notes, status }], counts }` |

## Fixed since the website version

I found two defects while preparing this repository. Each fix came after a test that failed on the published code.

- **Records cleanup dropped what it could not place.** A five-digit number, or an unknown country code such as `ZZ`,
  vanished from its row without a note, against the tool's own rule. Now a short number stays in the phone column and
  is flagged, and anything else is kept in the row's notes and flagged.
- **Header review graded raw text as if it were empty.** `review()` expected parsed headers. Given the raw text, it
  returned a confident F built only from the headers it thought were missing, and none of the real problems. It now
  reads either form the same way.

## Limits, said plainly

- The fact check compares text. A match means the answer lines up with the source, not that the source is true.
- The header review judges the headers you give it. It does not fetch a site or test the page itself.
- The log triage works from patterns in combined-format access logs. It shows a person what to check first; it does
  not decide what happened.
- The records cleanup knows the phone rules of 19 countries. Numbers from anywhere else are flagged, not guessed.

## Terms

Copyright 2026 Shaaf. You are welcome to read and run this code to judge my work. For anything else, get in touch
through [vorthryss.com](https://vorthryss.com/).
