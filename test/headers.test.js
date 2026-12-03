// Tests for the header review. Run: node --test assets/proofs/test/
"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");
const HeaderReview = require("../headers.js");

const WEAK = [
  "HTTP/1.1 200 OK",
  "Server: nginx/1.18.0 (Ubuntu)",
  "X-Powered-By: PHP/7.4.3",
  "Content-Type: text/html; charset=UTF-8",
  "Set-Cookie: PHPSESSID=8f2a1c; path=/",
  "Access-Control-Allow-Origin: *",
  "Access-Control-Allow-Credentials: true",
  "X-XSS-Protection: 1; mode=block",
].join("\r\n");

const STRONG = [
  "HTTP/2 200",
  "content-type: text/html; charset=utf-8",
  "content-security-policy: default-src 'self'; script-src 'self'; object-src 'none'; base-uri 'none'; frame-ancestors 'none'",
  "strict-transport-security: max-age=63072000; includeSubDomains; preload",
  "x-content-type-options: nosniff",
  "referrer-policy: strict-origin-when-cross-origin",
  "permissions-policy: camera=(), microphone=(), geolocation=()",
  "set-cookie: session=1f9c; Path=/; Secure; HttpOnly; SameSite=Lax",
].join("\n");

function ids(raw) {
  return HeaderReview.review(HeaderReview.parse(raw)).findings.map((f) => f.id);
}

function serious(result) {
  return result.findings.filter((f) => f.severity !== "info");
}

test("parse skips the status line, lowercases names and keeps repeated cookies", () => {
  const h = HeaderReview.parse("HTTP/1.1 200 OK\nSet-Cookie: a=1\nset-cookie: b=2\nX-Test:no-space\n\n");
  assert.deepEqual(h["set-cookie"], ["a=1", "b=2"]);
  assert.deepEqual(h["x-test"], ["no-space"]);
  assert.equal(h["http/1.1 200 ok"], undefined);
});

test("the weak example fails with the findings a reviewer would raise", () => {
  const result = HeaderReview.review(HeaderReview.parse(WEAK));
  assert.equal(result.grade, "F");
  for (const id of ["csp-missing", "hsts-missing", "frame", "nosniff", "server-version", "powered-by",
    "cookie-secure", "cookie-httponly", "cookie-samesite", "cors-credentials", "xss-protection"]) {
    assert.ok(result.findings.some((f) => f.id === id), "missing finding " + id);
  }
});

test("every finding says why it matters and how to fix it", () => {
  for (const f of HeaderReview.review(HeaderReview.parse(WEAK)).findings) {
    assert.ok(f.title && f.detail && f.fix, f.id);
    assert.ok(["high", "medium", "low", "info"].includes(f.severity), f.id);
  }
});

test("the strong example gets an A with nothing serious", () => {
  const result = HeaderReview.review(HeaderReview.parse(STRONG));
  assert.equal(result.grade, "A");
  assert.deepEqual(serious(result), []);
});

test("inline scripts in the CSP are flagged unless a nonce or hash is used", () => {
  const base = "Content-Security-Policy: default-src 'self'; script-src 'self' 'unsafe-inline'";
  assert.ok(ids(base).includes("csp-unsafe-inline"));
  assert.ok(!ids(base + " 'nonce-abc123'").includes("csp-unsafe-inline"));
});

test("eval and wildcard script sources are flagged", () => {
  assert.ok(ids("Content-Security-Policy: script-src 'self' 'unsafe-eval'").includes("csp-unsafe-eval"));
  assert.ok(ids("Content-Security-Policy: script-src https:").includes("csp-wildcard"));
  assert.ok(ids("Content-Security-Policy: default-src *").includes("csp-wildcard"));
});

test("a CSP without script rules is flagged", () => {
  assert.ok(ids("Content-Security-Policy: frame-ancestors 'none'").includes("csp-scripts-open"));
});

test("HSTS under six months is short; without includeSubDomains is only a note", () => {
  const short = HeaderReview.review(HeaderReview.parse("Strict-Transport-Security: max-age=86400"));
  assert.ok(short.findings.some((f) => f.id === "hsts-short" && f.severity === "low"));
  const year = HeaderReview.review(HeaderReview.parse("Strict-Transport-Security: max-age=31536000"));
  assert.ok(!year.findings.some((f) => f.id === "hsts-short"));
  assert.ok(year.findings.some((f) => f.id === "hsts-subdomains" && f.severity === "info"));
});

test("framing is blocked by frame-ancestors or X-Frame-Options", () => {
  assert.ok(!ids("Content-Security-Policy: frame-ancestors 'none'").includes("frame"));
  assert.ok(!ids("X-Frame-Options: DENY").includes("frame"));
  assert.ok(ids("X-Frame-Options: ALLOWALL").includes("frame"));
});

test("a script-readable session cookie is more serious than an ordinary one", () => {
  const severity = (raw) => HeaderReview.review(HeaderReview.parse(raw)).findings.find((f) => f.id === "cookie-httponly").severity;
  assert.equal(severity("Set-Cookie: PHPSESSID=8f2a1c; Secure; SameSite=Lax"), "medium");
  assert.equal(severity("Set-Cookie: theme=dark; Secure; SameSite=Lax"), "low");
});

test("SameSite=None without Secure is flagged", () => {
  assert.ok(ids("Set-Cookie: id=1; HttpOnly; SameSite=None").includes("cookie-samesite-none"));
});

test("a wildcard CORS origin alone is only a note", () => {
  const result = HeaderReview.review(HeaderReview.parse("Access-Control-Allow-Origin: *"));
  const cors = result.findings.filter((f) => f.id.startsWith("cors"));
  assert.deepEqual(cors.map((f) => [f.id, f.severity]), [["cors-open", "info"]]);
});

test("repeated values such as nosniff, nosniff still count", () => {
  assert.ok(!ids("X-Content-Type-Options: nosniff, nosniff").includes("nosniff"));
});

test("a referrer policy that leaks full addresses is flagged", () => {
  assert.ok(ids("Referrer-Policy: unsafe-url").includes("referrer-leaky"));
  assert.ok(!ids("Referrer-Policy: no-referrer").includes("referrer-leaky"));
});

test("an empty paste gives no grade", () => {
  assert.equal(HeaderReview.review(HeaderReview.parse("")).grade, null);
});

// Cases from an outside review of 15 Nov 2026, plus siblings.
test("frame-ancestors * or a bare scheme does not block framing", () => {
  assert.ok(ids("Content-Security-Policy: frame-ancestors *").includes("frame"));
  assert.ok(ids("Content-Security-Policy: frame-ancestors https:").includes("frame"));
});

test("named frame ancestors are a note, and they override X-Frame-Options", () => {
  const listed = HeaderReview.review(HeaderReview.parse("Content-Security-Policy: frame-ancestors https://partner.example\nX-Frame-Options: DENY"));
  assert.ok(!listed.findings.some((f) => f.id === "frame"));
  assert.ok(listed.findings.some((f) => f.id === "frame-listed" && f.severity === "info"));
});

test("'self' or 'none' ancestors, or X-Frame-Options DENY alone, block framing", () => {
  assert.ok(!ids("Content-Security-Policy: frame-ancestors 'self'").includes("frame"));
  assert.ok(!ids("Content-Security-Policy: frame-ancestors 'none'").includes("frame"));
  assert.ok(!ids("X-Frame-Options:  DENY ").includes("frame"));
  assert.ok(ids("X-Frame-Options: ALLOW-FROM https://partner.example").includes("frame"));
});

test("review reads raw header text the same as parsed headers, so a raw paste is never graded as empty", () => {
  const fromText = HeaderReview.review(WEAK);
  const fromParsed = HeaderReview.review(HeaderReview.parse(WEAK));
  assert.deepEqual(fromText, fromParsed);
  assert.ok(fromText.findings.some((f) => f.id === "cookie-secure"));
});
