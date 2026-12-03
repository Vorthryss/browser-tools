/* Log triage: reads web server access logs (combined format) and groups attacks by source:
   scanners, injection, traversal, password guessing, probes for secrets. Runs in the browser
   and in Node. No network. */
(function (root, factory) {
  if (typeof module === "object" && module.exports) module.exports = factory();
  else root.LogTriage = factory();
})(typeof self !== "undefined" ? self : this, function () {
  "use strict";

  var LINE = /^(\S+) \S+ \S+ \[([^\]]+)\] "([A-Z]+) (\S+)(?: (HTTP\/[\d.]+))?" (\d{3}) (\d+|-)(?: "((?:[^"\\]|\\.)*)" "((?:[^"\\]|\\.)*)")?/;
  var SEV = { high: 3, medium: 2, low: 1, info: 0 };

  var SQLI = /union[\s\/*+]+(all[\s\/*+]+)?select|'\s*or\s*'?\d+'?\s*=\s*'?\d+|\bor\s+\d+\s*=\s*\d+|\b(sleep|benchmark|pg_sleep)\s*\(|information_schema|waitfor\s+delay|'\s*--|;\s*--/i;
  var TRAVERSAL = /\.\.[\/\\]|\/etc\/(passwd|shadow|hosts)\b|\/proc\/self\/|\bwin\.ini\b|\bboot\.ini\b/i;
  var XSS = /<\s*script|javascript:|\bon(error|load|mouseover|focus)\s*=|alert\s*\(|document\.cookie/i;
  var PROBE = /\/\.(env|git|svn|hg|aws|ssh|htpasswd|ds_store)\b|\/wp-(login|admin)|\/xmlrpc\.php|\/phpmyadmin|\/server-status|\/actuator\b|\/config\.(php|json|ya?ml)\b|\.(bak|old|sql|swp)\b|\/cgi-bin\//i;
  var LOG4SHELL = /\$\{(jndi|\$\{|lower:|upper:|env:|::-j)/i;
  var SHELLSHOCK = /\(\)\s*\{\s*:?\s*;\s*\}\s*;/;
  var SCANNER = /\b(sqlmap|nikto|nmap|masscan|zgrab|nuclei|gobuster|dirbuster|wpscan|acunetix|nessus|openvas|wfuzz|ffuf|feroxbuster|hydra)\b/i;
  var AUTOMATION = /^(curl|wget|python-requests|python-urllib|go-http-client|java|okhttp|libwww-perl|httpie|axios|node-fetch)\b/i;
  var LOGIN = /\/(login|signin|sign-in|wp-login\.php|auth|session|admin\/login|user\/login)\/?$/i;

  function parseLine(line) {
    var raw = String(line || "").trim();
    var m = LINE.exec(raw);
    if (!m) return null;
    return {
      ip: m[1], time: m[2], method: m[3], path: m[4], proto: m[5] || "",
      status: parseInt(m[6], 10), bytes: m[7] === "-" ? 0 : parseInt(m[7], 10),
      referer: m[8] || "", ua: m[9] || "", raw: raw,
    };
  }

  // Attackers encode payloads, sometimes twice. Decode until the text stops changing.
  function decode(text) {
    var out = String(text);
    for (var i = 0; i < 3; i++) {
      var next;
      try { next = decodeURIComponent(out.replace(/\+/g, " ")); } catch (e) { break; }
      if (next === out) break;
      out = next;
    }
    return out;
  }

  function ok(status) { return status >= 200 && status < 300; }

  function triage(text) {
    var bySource = new Map();
    var parsed = 0, skipped = 0;

    String(text || "").split(/\r?\n/).forEach(function (raw) {
      if (!raw.trim()) return;
      var e = parseLine(raw);
      if (!e) { skipped++; return; }
      parsed++;
      var s = bySource.get(e.ip);
      if (!s) {
        s = { ip: e.ip, requests: 0, statuses: {}, notFound: 0, failedLogins: 0, loginAfterFail: false,
          hits: [], logins: [], lines: [], scanners: new Set(), automation: false, first: e.time, last: e.time };
        bySource.set(e.ip, s);
      }
      s.requests++;
      s.last = e.time;
      s.statuses[e.status] = (s.statuses[e.status] || 0) + 1;
      if (s.lines.length < 3) s.lines.push(e.raw);
      if (e.status === 404) s.notFound++;

      var target = decode(e.path);
      var tags = [];
      if (LOG4SHELL.test(target) || LOG4SHELL.test(e.ua) || LOG4SHELL.test(e.referer)) tags.push(["high", "Log4Shell attempt (remote code execution)"]);
      if (SHELLSHOCK.test(e.ua) || SHELLSHOCK.test(e.referer)) tags.push(["high", "Shellshock attempt (remote code execution)"]);
      if (SQLI.test(target)) {
        tags.push(e.status >= 500 ? ["high", "SQL injection attempt answered with a server error (check it first)"] : ["medium", "SQL injection attempts"]);
      }
      if (TRAVERSAL.test(target)) {
        tags.push(ok(e.status) ? ["high", "Path traversal that got a 200 (check what was sent back)"] : ["medium", "Path traversal attempts"]);
      }
      if (XSS.test(target)) tags.push(["low", "Cross-site scripting probes"]);
      if (PROBE.test(target)) tags.push(ok(e.status) ? ["high", "A request for a secret file got a 200 (check what was sent back)"] : ["low", "Probes for sensitive files"]);

      var scanner = SCANNER.exec(e.ua);
      if (scanner) s.scanners.add(scanner[1]);
      if (AUTOMATION.test(e.ua)) s.automation = true;

      if (e.method === "POST" && LOGIN.test(target.split("?")[0])) {
        if (s.logins.length < 3) s.logins.push(e.raw);
        if (e.status === 401 || e.status === 403) s.failedLogins++;
        else if (e.status >= 200 && e.status < 400 && s.failedLogins >= 3) { s.loginAfterFail = e.status; s.logins.push(e.raw); }
      }
      if (tags.length) {
        s.hits.push({ tags: tags, raw: e.raw, rank: Math.max.apply(null, tags.map(function (t) { return SEV[t[0]]; })) });
      }
    });

    var sources = [], clean = 0;
    bySource.forEach(function (s) {
      var labels = new Map();
      function label(severity, text) {
        if (!labels.has(text) || SEV[severity] > SEV[labels.get(text)]) labels.set(text, severity);
      }
      s.hits.forEach(function (h) { h.tags.forEach(function (t) { label(t[0], t[1]); }); });
      if (s.failedLogins >= 5 && s.loginAfterFail) label("high", "Password guessing, then a login that may have worked (" + s.failedLogins + " failures, then a " + s.loginAfterFail + ": check it)");
      else if (s.failedLogins >= 5) label("medium", "Password guessing (" + s.failedLogins + " failed sign-ins)");
      s.scanners.forEach(function (n) { label("medium", "Known scanner: " + n); });
      if (s.notFound >= 10) label("low", "Path scanning (" + s.notFound + " missing pages)");
      if (!labels.size && s.automation) label("info", "Automated client, nothing suspicious");
      if (!labels.size) { clean++; return; }

      var list = Array.from(labels, function (pair) { return { text: pair[0], severity: pair[1] }; })
        .sort(function (a, b) { return SEV[b.severity] - SEV[a.severity]; });
      var evidence = s.hits.slice().sort(function (a, b) { return b.rank - a.rank; }).map(function (h) { return h.raw; });
      s.logins.slice().reverse().forEach(function (l) { if (evidence.indexOf(l) < 0) evidence.push(l); });
      if (!evidence.length) evidence = s.lines.slice();
      sources.push({
        ip: s.ip, severity: list[0].severity, labels: list.map(function (l) { return l.text; }),
        requests: s.requests, statuses: s.statuses, evidence: evidence.slice(0, 3), first: s.first, last: s.last,
      });
    });

    sources.sort(function (a, b) { return SEV[b.severity] - SEV[a.severity] || b.requests - a.requests; });
    return { parsed: parsed, skipped: skipped, clean: clean, sources: sources };
  }

  return { parseLine: parseLine, triage: triage };
});
