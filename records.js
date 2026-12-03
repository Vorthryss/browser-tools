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
  var HEADINGS = /^(name|full name|contact|phone|telephone|tel|mobile|number|email|e-mail|country|الاسم|الهاتف|البريد|الدولة)$/i;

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

  // Split one line on its separator (tab, |, ; or ,), keeping separators that sit inside "quotes".
  function split(line) {
    var sep = line.indexOf("\t") >= 0 ? "\t" : line.indexOf("|") >= 0 ? "|" : line.indexOf(";") >= 0 ? ";" : ",";
    var cells = [], cell = "", quoted = false;
    for (var i = 0; i < line.length; i++) {
      var ch = line.charAt(i);
      if (ch === '"') {
        if (quoted && line.charAt(i + 1) === '"') { cell += '"'; i++; } else quoted = !quoted;
      } else if (ch === sep && !quoted) { cells.push(cell); cell = ""; }
      else cell += ch;
    }
    cells.push(cell);
    return cells.map(function (c) { return c.trim(); });
  }

  function looksLikePhone(cell) {
    var text = digits(cell);
    return /^[+()\d\s.\/-]+$/.test(text) && text.replace(/\D/g, "").length >= 6;
  }

  function clean(text) {
    var rows = [], byPhone = new Map(), byEmail = new Map();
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

    String(text || "").split(/\r?\n/).forEach(function (line, index) {
      if (!line.trim()) return;
      var cells = split(line).filter(Boolean);
      if (cells.length && cells.every(function (c) { return HEADINGS.test(c); })) return;
      counts.read++;

      var raw = { name: "", phone: "", email: "", country: "" }, unplaced = [];
      cells.forEach(function (cell) {
        var numeric = /\d/.test(cell) && /^[+()\d\s.\/-]+$/.test(digits(cell));
        if (cell.indexOf("@") >= 0 && !raw.email) raw.email = cell;
        else if (country(cell) && !raw.country) raw.country = cell;
        else if (looksLikePhone(cell) && !raw.phone) raw.phone = cell;
        else if (!raw.name && !numeric) raw.name = cell;
        // Too short to look like a phone, but only digits: it is still the phone, and the check below flags it.
        else if (numeric && !raw.phone) raw.phone = cell;
        // Anything else is kept in the notes and flagged, never dropped.
        else unplaced.push(cell);
      });

      var rec = { line: index + 1, name: name(raw.name), phone: raw.phone, email: "", country: country(raw.country) || "", notes: [], status: "ok" };
      var problem = false;
      var changed = rec.name !== raw.name;
      var mail = email(raw.email);
      rec.email = mail.value;
      if (mail.note) { problem = true; rec.notes.push(mail.note); } else if (mail.value !== raw.email) changed = true;

      var valid = null;
      if (raw.phone) {
        var p = phone(raw.phone, rec.country);
        if (p.e164) {
          valid = p.e164;
          if (p.e164 !== raw.phone) changed = true;
          rec.phone = p.e164;
          if (!rec.country && p.country) { rec.country = p.country; rec.notes.push("Country read from the number."); }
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
    return { rows: rows, counts: counts };
  }

  // A cell that starts with = + - or @ can run as a formula in a spreadsheet; a leading ' stops that.
  function safe(cell) {
    var text = String(cell || "");
    if (/^[=+\-@\t\r]/.test(text)) text = "'" + text;
    return /[",\n]/.test(text) ? '"' + text.replace(/"/g, '""') + '"' : text;
  }

  function toCsv(rows) {
    return "name,phone,email,country\n" + rows.map(function (r) {
      return [safe(r.name), /^\+\d+$/.test(r.phone) ? r.phone : safe(r.phone), safe(r.email), r.country].join(",");
    }).join("\n") + (rows.length ? "\n" : "");
  }

  function countries() {
    return Object.keys(RULES).map(function (iso) { return { iso: iso, code: "+" + RULES[iso].code, name: RULES[iso].name.replace(/^the /, "") }; });
  }

  return { clean: clean, phone: phone, name: name, email: email, country: country, toCsv: toCsv, countries: countries };
});
