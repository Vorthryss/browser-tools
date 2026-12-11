/* Records cleanup: turns messy contact rows into clean, de-duplicated records.
   Phone numbers go to international (E.164) form using per-country rules; Arabic-Indic digits are
   read as digits; a value it cannot place is kept as written and flagged, never guessed.
   Runs in the browser and in Node. No network, no dependencies. */
(function (root, factory) {
  if (typeof module === "object" && module.exports) module.exports = factory();
  else root.RecordsCleanup = factory();
})(typeof self !== "undefined" ? self : this, function () {
  "use strict";

  // code: country calling code. trunk: the prefix used inside the country and dropped abroad.
  // len: valid lengths of the national number once the trunk prefix is gone.
  var RULES = {
    GB: { code: "44", trunk: "0", len: [9, 10], name: "the United Kingdom" },
    IE: { code: "353", trunk: "0", len: [7, 8, 9], name: "Ireland" },
    US: { code: "1", trunk: "1", len: [10], name: "the United States" },
    CA: { code: "1", trunk: "1", len: [10], name: "Canada" },
    FR: { code: "33", trunk: "0", len: [9], name: "France" },
    DE: { code: "49", trunk: "0", len: [6, 7, 8, 9, 10, 11], name: "Germany" },
    ES: { code: "34", trunk: "", len: [9], name: "Spain" },
    PT: { code: "351", trunk: "", len: [9], name: "Portugal" },
    NL: { code: "31", trunk: "0", len: [9], name: "the Netherlands" },
    PL: { code: "48", trunk: "", len: [9], name: "Poland" },
    BR: { code: "55", trunk: "0", len: [10, 11], name: "Brazil" },
    MX: { code: "52", trunk: "", len: [10], name: "Mexico" },
    AE: { code: "971", trunk: "0", len: [8, 9], name: "the United Arab Emirates" },
    SA: { code: "966", trunk: "0", len: [9], name: "Saudi Arabia" },
    EG: { code: "20", trunk: "0", len: [8, 9, 10], name: "Egypt" },
    IN: { code: "91", trunk: "0", len: [10], name: "India" },
    PK: { code: "92", trunk: "0", len: [9, 10], name: "Pakistan" },
    AU: { code: "61", trunk: "0", len: [9], name: "Australia" },
    JP: { code: "81", trunk: "0", len: [9, 10], name: "Japan" },
  };

  var NAMES = {
    GB: ["gb", "uk", "u.k.", "united kingdom", "great britain", "britain", "england", "scotland", "wales", "المملكة المتحدة", "بريطانيا"],
    IE: ["ie", "ireland"],
    US: ["us", "usa", "u.s.", "u.s.a.", "united states", "united states of america", "america", "الولايات المتحدة", "أمريكا"],
    CA: ["ca", "canada", "كندا"],
    FR: ["fr", "france", "فرنسا"],
    DE: ["de", "germany", "deutschland", "ألمانيا"],
    ES: ["es", "spain", "españa", "إسبانيا"],
    PT: ["pt", "portugal", "البرتغال"],
    NL: ["nl", "netherlands", "the netherlands", "holland", "هولندا"],
    PL: ["pl", "poland", "polska", "بولندا"],
    BR: ["br", "brazil", "brasil", "البرازيل"],
    MX: ["mx", "mexico", "méxico", "المكسيك"],
    AE: ["ae", "uae", "u.a.e.", "united arab emirates", "emirates", "الإمارات", "الامارات", "الإمارات العربية المتحدة"],
    SA: ["sa", "ksa", "saudi arabia", "saudi", "السعودية", "المملكة العربية السعودية"],
    EG: ["eg", "egypt", "مصر"],
    IN: ["in", "india", "الهند"],
    PK: ["pk", "pakistan", "باكستان"],
    AU: ["au", "australia", "أستراليا"],
    JP: ["jp", "japan", "اليابان"],
  };
  var BY_NAME = {};
  Object.keys(NAMES).forEach(function (iso) { NAMES[iso].forEach(function (n) { BY_NAME[n] = iso; }); });
  var CODES = Object.keys(RULES).map(function (iso) { return RULES[iso].code; })
    .filter(function (c, i, all) { return all.indexOf(c) === i; })
    .sort(function (a, b) { return b.length - a.length; });

  // Arabic-Indic (٠-٩) and Persian (۰-۹) digits to 0-9.
  function digits(text) {
    return String(text || "")
      .replace(/[٠-٩]/g, function (d) { return String(d.charCodeAt(0) - 0x0660); })
      .replace(/[۰-۹]/g, function (d) { return String(d.charCodeAt(0) - 0x06F0); });
  }

  function country(cell) {
    var key = String(cell || "").trim().toLowerCase().replace(/\s+/g, " ");
    return Object.prototype.hasOwnProperty.call(BY_NAME, key) ? BY_NAME[key] : null;
  }

  function lengths(rule) {
    return rule.len.length > 1 ? rule.len[0] + " to " + rule.len[rule.len.length - 1] + " digits" : rule.len[0] + " digits";
  }

  function phone(raw, iso) {
    var text = digits(raw).trim();
    if (!/^\+?[\d\s().\/-]+$/.test(text) || !/\d/.test(text)) {
      return { e164: null, country: iso || null, note: "The number contains unsupported characters or an extension, so it is left as written for review." };
    }
    var d = text.replace(/\(0\)/g, "").replace(/\D/g, "");
    var international = /^\+/.test(text);
    if (!international && d.indexOf("00") === 0) { international = true; d = d.slice(2); }
    var rule, national;

    if (international) {
      var code = CODES.filter(function (c) { return d.indexOf(c) === 0; })[0];
      if (!code) return { e164: null, country: null, note: "The country code is not in my rules, so the number is left as written." };
      var found = Object.keys(RULES).filter(function (k) { return RULES[k].code === code; });
      var match = found.indexOf(iso) >= 0 ? iso : (found.length === 1 ? found[0] : null);
      rule = RULES[match || found[0]];
      national = d.slice(code.length);
      if (rule.trunk === "0" && national.charAt(0) === "0") national = national.slice(1);
      if (rule.len.indexOf(national.length) < 0) {
        return { e164: null, country: match, note: national.length + " digits is not a valid length for " + rule.name + " (needs " + lengths(rule) + ")." };
      }
      return { e164: "+" + code + national, country: match, note: null };
    }

    if (!iso) return { e164: null, country: null, note: "No country and no + code, so the number is left as written. Add a country to convert it." };
    rule = RULES[iso];
    if (!rule) return { e164: null, country: iso, note: "No rules for this country yet, so the number is left as written." };
    national = d;
    if (rule.len.indexOf(national.length) < 0) {
      if (rule.trunk && national.indexOf(rule.trunk) === 0 && rule.len.indexOf(national.length - rule.trunk.length) >= 0) {
        national = national.slice(rule.trunk.length);
      } else if (national.indexOf(rule.code) === 0 && rule.len.indexOf(national.length - rule.code.length) >= 0) {
        national = national.slice(rule.code.length);
      }
    } else if (rule.trunk === "0" && national.charAt(0) === "0" && rule.len.indexOf(national.length - 1) >= 0) {
      national = national.slice(1);
    }
    if (rule.len.indexOf(national.length) < 0) {
      return { e164: null, country: iso, note: national.length + " digits is not a valid length for " + rule.name + " (needs " + lengths(rule) + ")." };
    }
    return { e164: "+" + rule.code + national, country: iso, note: null };
  }

  function name(raw) {
    var text = String(raw || "").replace(/^["“”\s]+|["“”\s]+$/g, "").replace(/\s+/g, " ");
    if (!/[A-Za-z]/.test(text) || (text !== text.toUpperCase() && text !== text.toLowerCase())) return text;
    return text.toLowerCase()
      .replace(/(^|[\s-])(\p{L})/gu, function (m, before, letter) { return before + letter.toUpperCase(); })
      .replace(/\b(\p{L})(['’])(\p{L})/gu, function (m, a, mark, b) { return a.toUpperCase() + mark + b.toUpperCase(); });
  }

  function email(raw) {
    var value = String(raw || "").trim().replace(/^mailto:/i, "").toLowerCase();
    if (!value) return { value: "", note: null };
    if (!/^[^\s@]+@[^\s@]+\.[^\s@.]{2,}$/.test(value)) return { value: value, note: "“" + value + "” is not a full address." };
    return { value: value, note: null };
  }

  // Find separators outside quoted fields. Delimiters inside a name or note are data.
  function separator(line, preferred) {
    var hits = { "\t": 0, "|": 0, ";": 0, ",": 0 }, quoted = false;
    for (var i = 0; i < line.length; i++) {
      var ch = line.charAt(i);
      if (ch === '"') {
        if (quoted && line.charAt(i + 1) === '"') i++;
        else quoted = !quoted;
      } else if (!quoted && Object.prototype.hasOwnProperty.call(hits, ch)) hits[ch]++;
    }
    if (preferred && hits[preferred]) return preferred;
    return ["\t", "|", ";", ","].sort(function (a, b) { return hits[b] - hits[a]; })[0];
  }

  // Keep a quoted multiline record together, including its original text and starting line.
  function records(text) {
    var output = [], start = 0, line = 1, firstLine = 1, quoted = false, fieldStart = true;
    for (var i = 0; i < text.length; i++) {
      var ch = text.charAt(i);
      if (ch === '"') {
        if (quoted && text.charAt(i + 1) === '"') i++;
        else if (quoted) { quoted = false; fieldStart = false; }
        else if (fieldStart) quoted = true;
      }
      if (!quoted && ch !== '"') {
        if (/[\t|;,]/.test(ch)) fieldStart = true;
        else if (!/\s/.test(ch)) fieldStart = false;
      }
      if (ch === "\n" || ch === "\r") {
        var width = ch === "\r" && text.charAt(i + 1) === "\n" ? 2 : 1;
        if (!quoted) {
          output.push({ line: firstLine, text: text.slice(start, i), malformed: false });
          start = i + width;
          firstLine = line + 1;
          fieldStart = true;
        }
        line++;
        if (width === 2) i++;
      }
    }
    if (start < text.length) output.push({ line: firstLine, text: text.slice(start), malformed: quoted });
    return output;
  }

  function split(line, sep) {
    var cells = [], cell = "", quoted = false, closed = false, malformed = false;
    for (var i = 0; i < line.length; i++) {
      var ch = line.charAt(i);
      if (quoted) {
        if (ch === '"' && line.charAt(i + 1) === '"') { cell += '"'; i++; }
        else if (ch === '"') { quoted = false; closed = true; }
        else cell += ch;
      } else if (ch === sep) { cells.push(cell); cell = ""; closed = false; }
      else if (ch === '"') {
        if (!cell.trim() && !closed) quoted = true;
        else { malformed = true; cell += ch; }
      } else {
        if (closed && !/\s/.test(ch)) malformed = true;
        cell += ch;
      }
    }
    cells.push(cell);
    return { cells: cells.map(function (c) { return c.trim(); }), malformed: malformed || quoted };
  }

  function heading(cell) {
    if (/^(name|full name|contact|الاسم)$/i.test(cell)) return "name";
    if (/^(phone|telephone|tel|mobile|number|الهاتف)$/i.test(cell)) return "phone";
    if (/^(email|e-mail|البريد)$/i.test(cell)) return "email";
    if (/^(country|الدولة)$/i.test(cell)) return "country";
    return null;
  }

  function looksLikePhone(cell) {
    var text = digits(cell);
    return /^[+()\d\s.\/-]+$/.test(text) && text.replace(/\D/g, "").length >= 6;
  }

  function clean(text) {
    var rows = [], byPhone = new Map(), byEmail = new Map(), header = null;
    var counts = { read: 0, kept: 0, merged: 0, fixed: 0, flagged: 0 };

    function nameKey(value) {
      var parts = value.normalize("NFKC").toLowerCase().split(",").map(function (p) { return p.trim(); });
      return (parts.length === 2 ? parts[1] + " " + parts[0] : parts.join(" ")).replace(/\s+/g, " ").trim();
    }
    function differences(a, b) {
      return ["name", "phone", "email", "country"].filter(function (field) {
        if (!a[field] || !b[field]) return false;
        return field === "name" ? nameKey(a[field]) !== nameKey(b[field]) : a[field] !== b[field];
      });
    }
    function remember(map, key, rec) {
      if (!key) return;
      if (!map.has(key)) map.set(key, new Set());
      map.get(key).add(rec);
    }
    function flag(rec, note) {
      rec.status = "flagged";
      if (rec.notes.indexOf(note) < 0) rec.notes.push(note);
    }

    records(String(text || "")).forEach(function (source) {
      var line = source.text;
      if (!line.trim()) return;
      var sep = separator(line, header && header.separator);
      var parsed = split(line, sep);
      var cells = parsed.cells;
      source.malformed = source.malformed || parsed.malformed;
      var fields = cells.map(heading);
      if (!header && counts.read === 0 && !source.malformed && fields.filter(Boolean).length >= 2 && new Set(fields.filter(Boolean)).size >= 2) {
        header = { fields: fields, text: line, separator: sep };
        return;
      }
      counts.read++;

      var raw = { name: "", phone: "", email: "", country: "" }, unplaced = [];
      cells.forEach(function (cell, cellIndex) {
        if (!cell) return;
        if (header) {
          var field = header.fields[cellIndex];
          if (field && !raw[field]) raw[field] = cell;
          else unplaced.push(cell);
          return;
        }
        var numeric = /\d/.test(digits(cell)) && /^[+()\d\s.\/-]+$/.test(digits(cell));
        if (cell.indexOf("@") >= 0 && !raw.email) raw.email = cell;
        else if (country(cell) && !raw.country) raw.country = cell;
        else if (looksLikePhone(cell) && !raw.phone) raw.phone = cell;
        else if (!raw.name && !numeric) raw.name = cell;
        // Too short to look like a phone, but only digits: it is still the phone, and the check below flags it.
        else if (numeric && !raw.phone) raw.phone = cell;
        // Anything else is kept in the notes and flagged, never dropped.
        else unplaced.push(cell);
      });

      var provenance = { line: source.line, text: source.text };
      if (header) provenance.header = header.text;
      var rec = { line: source.line, name: name(raw.name), phone: raw.phone, email: "", country: country(raw.country) || raw.country, notes: [], status: "ok", sources: [provenance] };
      var problem = false;
      var changed = rec.name !== raw.name || rec.country !== raw.country;
      if (source.malformed) { problem = true; rec.notes.push("Quotes are unclosed or appear in an invalid position. The original text is retained for review; do not use the parsed fields without checking it."); }
      if (raw.country && !country(raw.country)) { problem = true; rec.notes.push("Country “" + raw.country + "” is not in the supported country list; it is kept as written."); }
      var mail = email(raw.email);
      rec.email = mail.value;
      if (mail.note) { problem = true; rec.notes.push(mail.note); } else if (mail.value !== raw.email) changed = true;

      var valid = null;
      if (raw.phone) {
        var p = phone(raw.phone, country(raw.country) || "");
        if (p.e164) {
          valid = p.e164;
          if (p.e164 !== raw.phone) changed = true;
          rec.phone = p.e164;
          if (!rec.country && p.country) { rec.country = p.country; rec.notes.push("Country read from the number."); }
          else if (country(raw.country) && p.country && p.country !== rec.country) {
            problem = true;
            rec.notes.push("The international phone code indicates " + p.country + " but the supplied country is " + rec.country + ". Both values are retained for review.");
          }
        } else { problem = true; rec.notes.push(p.note); }
      }
      if (unplaced.length) {
        problem = true;
        rec.notes.push("Not placed, kept here as written: " + unplaced.map(function (c) { return "“" + c + "”"; }).join(", ") + ".");
      }
      rec.status = problem ? "flagged" : changed ? "fixed" : "ok";

      var candidates = new Set();
      if (valid && byPhone.has(valid)) byPhone.get(valid).forEach(function (r) { candidates.add(r); });
      if (!mail.note && mail.value && byEmail.has(mail.value)) byEmail.get(mail.value).forEach(function (r) { candidates.add(r); });
      var compatible = Array.from(candidates).filter(function (r) { return !differences(r, rec).length; });
      // Sharing a contact detail is not proof of identity. Preserve every differing value in the
      // exported rows, and keep indexes for all people who share an office phone or mailbox.
      candidates.forEach(function (r) {
        var fields = differences(r, rec);
        if (fields.length || compatible.length > 1) {
          var why = fields.length ? fields.join(", ") + (fields.length === 1 ? " differs" : " differ") : "more than one record could match";
          flag(r, "Shares a phone or email with line " + rec.line + "; " + why + ". Both rows kept.");
          flag(rec, "Shares a phone or email with line " + r.line + "; " + why + ". Both rows kept.");
        }
      });
      var twin = compatible.length === 1 ? compatible[0] : null;
      if (twin) {
        counts.merged++;
        if (!twin.name && rec.name) twin.name = rec.name;
        if (!twin.email && rec.email) twin.email = rec.email;
        if (!twin.country && rec.country) twin.country = rec.country;
        if (!twin.phone && rec.phone) twin.phone = rec.phone;
        if (rec.status === "flagged") twin.status = "flagged";
        rec.notes.forEach(function (note) { if (twin.notes.indexOf(note) < 0) twin.notes.push(note); });
        twin.sources = twin.sources.concat(rec.sources);
        twin.notes.push("Merged with line " + rec.line + ".");
        if (twin.status === "ok") twin.status = "fixed";
        remember(byPhone, valid, twin);
        if (!mail.note) remember(byEmail, mail.value, twin);
        return;
      }
      remember(byPhone, valid, rec);
      if (!mail.note) remember(byEmail, mail.value, rec);
      rows.push(rec);
    });

    counts.kept = rows.length;
    rows.forEach(function (r) { if (r.status === "flagged") counts.flagged++; else if (r.status === "fixed") counts.fixed++; });
    return { schema_version: 2, scope: "contact_cleanup_with_provenance", rows: rows, counts: counts };
  }

  // Export text rather than formulas, including + phone numbers and leading whitespace/control bytes.
  // Spreadsheet importers differ: the exact original values remain in source_records as JSON.
  function safe(cell) {
    var text = cell == null ? "" : String(cell);
    if (/^[\u0000-\u0020]*[=+\-@]/.test(text) || /^[\t\r\n]/.test(text)) text = "'" + text;
    return /[",\r\n]/.test(text) ? '"' + text.replace(/"/g, '""') + '"' : text;
  }

  function toCsv(rows) {
    return "name,phone,email,country,status,notes,source_lines,source_records\n" + rows.map(function (r) {
      var sources = r.sources || [];
      return [r.name, r.phone, r.email, r.country, r.status, (r.notes || []).join("\n"), sources.map(function (s) { return s.line; }).join(";"), JSON.stringify(sources)].map(safe).join(",");
    }).join("\n") + (rows.length ? "\n" : "");
  }

  function countries() {
    return Object.keys(RULES).map(function (iso) { return { iso: iso, code: "+" + RULES[iso].code, name: RULES[iso].name.replace(/^the /, "") }; });
  }

  return { clean: clean, phone: phone, name: name, email: email, country: country, toCsv: toCsv, countries: countries };
});
