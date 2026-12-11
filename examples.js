// One real run of each tool on fixed, made-up input. CI checks this output against examples.out.txt.
// Run: node examples.js
"use strict";
const FactCheck = require("./factcheck.js");
const HeaderReview = require("./headers.js");
const LogTriage = require("./logs.js");
const RecordsCleanup = require("./records.js");

const MARK = { fields_matched: "i fields matched; claim needs review", refused: "✕ refused  ", review: "! review   ", unknown: "? unknown  ", unchecked: "- unchecked" };

console.log("NUMERIC AND QUOTE CONSISTENCY CHECK");
const source = "Northwind Hardware lists the drill at £89.00. Harbour Tools lists it at £94.50.";
const answer = "Northwind Hardware sells it for £89.00. Harbour Tools also sells it for £89.00. Harbour Tools raised its price to £94.50.";
console.log("  source: " + source);
for (const s of FactCheck.check(source, answer).sentences) {
  console.log("  " + MARK[s.verdict] + "  " + s.text);
  for (const reason of s.reasons) console.log("                 " + reason);
}

console.log("\nSECURITY HEADER REVIEW");
const headers = [
  "HTTP/1.1 200 OK",
  "Server: nginx/1.18.0 (Ubuntu)",
  "X-Powered-By: PHP/7.4.3",
  "Content-Type: text/html; charset=UTF-8",
  "Set-Cookie: PHPSESSID=8f2a1c; path=/",
  "Access-Control-Allow-Origin: *",
  "Access-Control-Allow-Credentials: true",
].join("\r\n");
const review = HeaderReview.review(headers);
console.log("  grade " + review.grade + " (score " + review.score + " of 100)");
for (const f of review.findings) console.log("  " + f.severity.padEnd(6) + "  " + f.title + (f.fix ? "\n          fix: " + f.fix : ""));

console.log("\nLOG TRIAGE");
const at = (sec) => "[15/Nov/2026:09:20:" + String(sec).padStart(2, "0") + " +0000]";
const line = (ip, sec, request, status, agent) => ip + " - - " + at(sec) + ' "' + request + '" ' + status + ' 120 "-" "' + (agent || "Mozilla/5.0") + '"';
const log = [
  line("203.0.113.7", 1, "POST /login HTTP/1.1", 401), line("203.0.113.7", 2, "POST /login HTTP/1.1", 401),
  line("203.0.113.7", 3, "POST /login HTTP/1.1", 401), line("203.0.113.7", 4, "POST /login HTTP/1.1", 401),
  line("203.0.113.7", 5, "POST /login HTTP/1.1", 401), line("203.0.113.7", 6, "POST /login HTTP/1.1", 302),
  line("198.51.100.9", 7, "GET /.env HTTP/1.1", 404, "Mozilla/5.00 (Nikto/2.5.0)"),
  line("198.51.100.9", 8, "GET /products?id=1%27%20OR%201=1-- HTTP/1.1", 500, "Mozilla/5.00 (Nikto/2.5.0)"),
  line("192.0.2.44", 9, "GET / HTTP/1.1", 200),
].join("\n");
const triage = LogTriage.triage(log);
for (const s of triage.sources) console.log("  " + s.ip.padEnd(13) + " " + s.severity.padEnd(6) + " " + s.labels.join("; "));
console.log("  " + triage.parsed + " lines read, " + triage.clean + " with nothing to report");

console.log("\nRECORDS CLEANUP");
const rows = [
  "name,phone,email,country",
  "Alice Example,07700 900123,alice@example.com,UK",
  "alice example,+44 7700 900123,alice@example.com,GB",
  "بشير,٠٥٠ ١٢٣ ٤٥٦٧,,AE",
  "Carlos Ruiz,55 1234 5678,carlos@example,MX",
  "Dana Example,12345,dana@example.com,UK,ZZ",
].join("\n");
const cleaned = RecordsCleanup.clean(rows);
const c = cleaned.counts;
console.log("  read " + c.read + ", kept " + c.kept + ", merged " + c.merged + ", fixed " + c.fixed + ", flagged " + c.flagged);
for (const r of cleaned.rows) {
  console.log("  line " + r.line + "  " + r.status.padEnd(7) + "  " + [r.name, r.phone, r.email, r.country].filter(Boolean).join("  "));
  for (const note of r.notes) console.log("                   " + note);
}
