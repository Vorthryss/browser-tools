/* Header review: reads HTTP response headers and raises what a security review would,
   each with why it matters and the fix. Runs in the browser and in Node. No network. */
(function (root, factory) {
  if (typeof module === "object" && module.exports) module.exports = factory();
  else root.HeaderReview = factory();
})(typeof self !== "undefined" ? self : this, function () {
  "use strict";

  var WEIGHT = { high: 40, medium: 20, low: 5, info: 0 };
  var ORDER = { high: 0, medium: 1, low: 2, info: 3 };
  var SIX_MONTHS = 15552000;

  function parse(raw) {
    var out = {};
    var last = null;
    String(raw || "").split(/\r?\n/).forEach(function (line) {
      if (!line.trim()) return;
      if (/^[ \t]/.test(line) && last) {
        var list = out[last];
        list[list.length - 1] += " " + line.trim();
        return;
      }
      if (/^HTTP\/\S+\s+\d{3}/i.test(line)) return;
      var i = line.indexOf(":");
      if (i <= 0) return;
      var name = line.slice(0, i).trim().toLowerCase();
      if (!/^[a-z0-9!#$%&'*+.^_`|~-]+$/.test(name)) return;
      (out[name] = out[name] || []).push(line.slice(i + 1).trim());
      last = name;
    });
    return out;
  }

  function first(h, name) { return h[name] ? h[name][0] : null; }
  function joined(h, name) { return h[name] ? h[name].join(", ") : null; }

  function parseCsp(value) {
    var policy = {};
    String(value).split(",")[0].split(";").forEach(function (part) {
      var tokens = part.trim().split(/\s+/).filter(Boolean);
      if (!tokens.length) return;
      var directive = tokens[0].toLowerCase();
      if (!(directive in policy)) policy[directive] = tokens.slice(1).map(function (t) { return t.toLowerCase(); });
    });
    return policy;
  }

  function review(h) {
    if (typeof h === "string") h = parse(h);   // raw text or parsed headers: both are reviewed the same way
    var findings = [], passed = [];
    if (!Object.keys(h || {}).length) return { grade: null, score: null, findings: findings, passed: passed };
    function add(id, severity, title, detail, fix) {
      findings.push({ id: id, severity: severity, title: title, detail: detail, fix: fix });
    }

    var cspValue = first(h, "content-security-policy");
    var csp = cspValue ? parseCsp(cspValue) : null;
    if (!csp) {
      add("csp-missing", "medium", "No Content-Security-Policy",
        "Without one, any script injected into the page runs with full access to it.",
        "Content-Security-Policy: default-src 'self'; object-src 'none'; base-uri 'none'; frame-ancestors 'none'");
    } else {
      passed.push("Content-Security-Policy is set");
      var script = csp["script-src"] || csp["default-src"] || null;
      if (!script) {
        add("csp-scripts-open", "medium", "The CSP does not limit scripts",
          "It has no script-src or default-src, so scripts from any site still run.",
          "Add script-src 'self' (or default-src 'self').");
      } else {
        var vouched = script.some(function (t) { return /^'(nonce-|sha(256|384|512)-)/.test(t) || t === "'strict-dynamic'"; });
        var weak = false;
        if (script.indexOf("'unsafe-inline'") >= 0 && !vouched) {
          weak = true;
          add("csp-unsafe-inline", "medium", "The CSP allows inline scripts",
            "'unsafe-inline' lets an injected <script> block run, which removes most of the protection a CSP gives against XSS.",
            "Move inline scripts into files, or allow each one by nonce or hash.");
        }
        if (script.indexOf("'unsafe-eval'") >= 0) {
          weak = true;
          add("csp-unsafe-eval", "medium", "The CSP allows eval",
            "'unsafe-eval' lets text run as code, a common way to turn an injection into code execution.",
            "Remove 'unsafe-eval' and the code that needs it.");
        }
        if (script.indexOf("'strict-dynamic'") < 0 && script.some(function (t) { return ["*", "http:", "https:", "data:", "blob:"].indexOf(t) >= 0; })) {
          weak = true;
          add("csp-wildcard", "medium", "The CSP lets scripts load from anywhere",
            "A wildcard or a bare scheme such as https: allows scripts from any site, including an attacker's.",
            "List the exact origins scripts may come from.");
        }
        if (!weak) passed.push("Scripts are limited to trusted sources");
      }
      var object = csp["object-src"] || csp["default-src"] || [];
      if (!(object.length === 1 && object[0] === "'none'")) {
        add("csp-object", "low", "Plugins are not blocked",
          "object-src is not 'none', so old plugin content can still load.", "Add object-src 'none'.");
      }
      if (!csp["base-uri"]) {
        add("csp-base-uri", "low", "base-uri is not set",
          "An injected <base> tag could point the page's relative script addresses at another site.",
          "Add base-uri 'none' (or 'self').");
      }
    }

    // When the CSP has frame-ancestors, browsers use it and ignore X-Frame-Options.
    var xfo = (first(h, "x-frame-options") || "").trim().toLowerCase();
    var ancestors = csp && csp["frame-ancestors"];
    if (ancestors) {
      var open = ancestors.some(function (t) { return t === "*" || /^[a-z][a-z0-9+.-]*:$/.test(t); });
      var ownOnly = ancestors.every(function (t) { return t === "'none'" || t === "'self'"; });
      if (open) {
        add("frame", "medium", "Any site can frame this page",
          "frame-ancestors allows every site (* or a bare scheme such as https:), so a hostile page can load this one in a hidden frame and steer the visitor's clicks (clickjacking).",
          "Content-Security-Policy: frame-ancestors 'none'");
      } else if (ownOnly) {
        passed.push("Other sites cannot frame the page");
      } else {
        add("frame-listed", "info", "Named sites can frame this page",
          "frame-ancestors allows " + ancestors.filter(function (t) { return t !== "'self'"; }).join(", ") + ". Fine if each one is trusted.",
          "Keep that list short, or use frame-ancestors 'none'.");
      }
    } else if (/^(deny|sameorigin)$/.test(xfo)) {
      passed.push("Other sites cannot frame the page");
    } else {
      add("frame", "medium", "Other sites can frame this page",
        (xfo.indexOf("allow-from") === 0 ? "Current browsers ignore X-Frame-Options ALLOW-FROM, so " : "Without frame-ancestors or X-Frame-Options, ") +
        "a hostile page can load this one in a hidden frame and steer the visitor's clicks (clickjacking).",
        "Content-Security-Policy: frame-ancestors 'none' (or X-Frame-Options: DENY)");
    }

    var hsts = first(h, "strict-transport-security");
    if (!hsts) {
      add("hsts-missing", "medium", "No Strict-Transport-Security",
        "Browsers may still try plain HTTP first, which someone on the network can intercept or downgrade.",
        "Strict-Transport-Security: max-age=31536000; includeSubDomains");
    } else {
      var age = /max-age\s*=\s*"?(\d+)/i.exec(hsts);
      if (!age || parseInt(age[1], 10) < SIX_MONTHS) {
        add("hsts-short", "low", "HSTS lasts less than six months",
          "A short max-age means browsers soon stop insisting on HTTPS after a visit.", "Use max-age=31536000 (one year).");
      } else {
        passed.push("HTTPS is enforced for six months or more");
      }
      if (!/includesubdomains/i.test(hsts)) {
        add("hsts-subdomains", "info", "HSTS does not cover subdomains",
          "Fine while some subdomains cannot use HTTPS; otherwise add includeSubDomains.",
          "Strict-Transport-Security: max-age=31536000; includeSubDomains");
      }
    }

    if (/\bnosniff\b/i.test(joined(h, "x-content-type-options") || "")) {
      passed.push("MIME sniffing is off");
    } else {
      add("nosniff", "low", "MIME sniffing is not turned off",
        "A browser may guess a file's type and run an uploaded text file as a script.", "X-Content-Type-Options: nosniff");
    }

    var referrer = joined(h, "referrer-policy");
    if (!referrer) {
      add("referrer-missing", "info", "No Referrer-Policy",
        "Modern browsers default to strict-origin-when-cross-origin; setting it stops older ones sending full addresses.",
        "Referrer-Policy: strict-origin-when-cross-origin");
    } else {
      var tokens = referrer.split(",").map(function (t) { return t.trim().toLowerCase(); }).filter(Boolean);
      var effective = tokens[tokens.length - 1];
      if (effective === "unsafe-url" || effective === "no-referrer-when-downgrade") {
        add("referrer-leaky", "low", "Full addresses leak to other sites",
          "This policy sends the whole URL, paths and query strings included, to every site the page links to or loads from.",
          "Referrer-Policy: strict-origin-when-cross-origin");
      } else {
        passed.push("Referrer policy is set");
      }
    }

    if (first(h, "permissions-policy")) {
      passed.push("Permissions policy is set");
    } else {
      add("permissions-missing", "info", "No Permissions-Policy",
        "Optional. It switches off browser features the site never uses, such as the camera or location.",
        "Permissions-Policy: camera=(), microphone=(), geolocation=()");
    }

    var server = first(h, "server");
    var powered = first(h, "x-powered-by");
    if (server && /\d/.test(server)) {
      add("server-version", "low", "The server reveals its version",
        "“" + server + "” tells an attacker which known vulnerabilities to try first.", "Remove the version from the Server header.");
    }
    if (powered) {
      add("powered-by", "low", "X-Powered-By reveals the technology",
        "“" + powered + "” helps an attacker choose exploits.", "Remove the X-Powered-By header.");
    }
    ["x-aspnet-version", "x-aspnetmvc-version"].forEach(function (name) {
      if (first(h, name)) {
        add("framework-version", "low", "The framework reveals its version",
          name + ": " + first(h, name) + " tells an attacker what to target.", "Remove the " + name + " header.");
      }
    });
    if (!findings.some(function (f) { return /version|powered/.test(f.id); })) passed.push("No software versions exposed");

    var cookies = h["set-cookie"] || [];
    cookies.forEach(function (cookie) {
      var parts = cookie.split(";").map(function (p) { return p.trim(); });
      var name = (parts[0].split("=")[0] || "cookie").trim();
      var attrs = parts.slice(1).map(function (p) { return p.toLowerCase(); });
      var has = function (a) { return attrs.some(function (p) { return p === a || p.indexOf(a + "=") === 0; }); };
      var sameSite = ((attrs.filter(function (p) { return p.indexOf("samesite=") === 0; })[0] || "").split("=")[1] || "").trim();
      var session = /sess|sid|auth|token|jwt|login/i.test(name);
      if (!has("secure")) {
        add("cookie-secure", "medium", "Cookie “" + name + "” is not marked Secure",
          "It can travel over plain HTTP, where anyone on the network can read it.", "Set-Cookie: " + name + "=…; Secure");
      }
      if (!has("httponly")) {
        add("cookie-httponly", session ? "medium" : "low", "Cookie “" + name + "” can be read by scripts",
          "Without HttpOnly, one XSS bug is enough to steal it" + (session ? ", and it looks like a session cookie." : "."),
          "Set-Cookie: " + name + "=…; HttpOnly");
      }
      if (!sameSite) {
        add("cookie-samesite", "low", "Cookie “" + name + "” has no SameSite",
          "Current browsers fall back to Lax; setting it protects older ones against cross-site request forgery.",
          "Set-Cookie: " + name + "=…; SameSite=Lax");
      } else if (sameSite === "none" && !has("secure")) {
        add("cookie-samesite-none", "medium", "Cookie “" + name + "” uses SameSite=None without Secure",
          "Browsers reject it, and if one did not, it would ride along on requests from other sites.",
          "Add Secure, or use SameSite=Lax.");
      }
    });
    if (cookies.length && !findings.some(function (f) { return f.id.indexOf("cookie") === 0; })) {
      passed.push("Cookies are Secure, HttpOnly and SameSite");
    }

    var origin = first(h, "access-control-allow-origin");
    var credentials = (first(h, "access-control-allow-credentials") || "").toLowerCase() === "true";
    if (origin === "*" && credentials) {
      add("cors-credentials", "medium", "CORS allows credentials with a wildcard origin",
        "Browsers refuse this pair, but it shows the CORS rules are wrong. If the server echoes the caller's origin instead, any site can read signed-in users' data.",
        "Allow only the exact origins that need access, and allow credentials only for them.");
    } else if (origin === "*") {
      add("cors-open", "info", "Any site can read these responses",
        "Fine for public pages and files; never for anything tied to a signed-in user.",
        "Keep Access-Control-Allow-Origin: * on public content only.");
    }

    var xss = first(h, "x-xss-protection");
    if (xss && /^\s*1/.test(xss)) {
      add("xss-protection", "info", "X-XSS-Protection is outdated",
        "Modern browsers ignore it, and the old filter it switches on could itself be abused.",
        "Remove it, or send X-XSS-Protection: 0");
    }

    findings.sort(function (a, b) { return ORDER[a.severity] - ORDER[b.severity]; });
    var score = Math.max(0, 100 - findings.reduce(function (sum, f) { return sum + WEIGHT[f.severity]; }, 0));
    var grade = score >= 90 ? "A" : score >= 80 ? "B" : score >= 65 ? "C" : score >= 50 ? "D" : "F";
    return { grade: grade, score: score, findings: findings, passed: passed };
  }

  return { parse: parse, review: review };
});
