/* Numeric and quote consistency check. This does not verify whole claims or source truth.
   A figure stands only where one part of a source sentence holds it together with the names the
   answer ties it to, with the same named financial measure, no "not" on one side only and no
   opposite direction (rose against fell).
   A statement with no name is held to its one-word subject instead ("Sales rose 5%").
   A match means only the listed fields line up under the checks below. Every whole claim
   still needs human review; an unchecked predicate can reverse its meaning.
   Runs in the browser and in Node. No network, no dependencies. */
(function (root, factory) {
  if (typeof module === "object" && module.exports) module.exports = factory();
  else root.FactCheck = factory();
})(typeof self !== "undefined" ? self : this, function () {
  "use strict";

  var STOP = new Set(("The A An It Its This That These Those They Their There Here We Our I You Your He She His Her " +
    "In On At For From To By With And But Or If When Where Which Who What Why How All Both Each Every No Not Yes " +
    "Some Most One Also So Then As Is Are Was Were Has Have Had Says Said " +
    "Today Yesterday Tomorrow Now Still Yet However Overall Thus Therefore Meanwhile Instead Since Because " +
    "Although Though While After Before During Until Once Only Just Even About Over Under Per").split(" "));
  // After a first word, these show it was not the subject: "Today it costs", "Currently the price is".
  var FOLLOW = new Set("the a an this that these those its their our my your his her it they we he she you there some any each every no all both".split(" "));
  var UNKNOWN = /\b(unknown|not known|could not|couldn[’']t|did not load|didn[’']t load|no price|not available|unavailable|not listed|not found)\b/i;
  var VALUE = /(?<![\w.,£$€¥])([£$€¥])?(\d{1,3}(?:,\d{3})+|\d+)(?:\.(\d+))?(?:(%)|\s?(k|m|mn|bn|b|tn|thousand|million|billion|trillion)\b)?/gi;
  var SCALE = { k: 1e3, thousand: 1e3, m: 1e6, mn: 1e6, million: 1e6, b: 1e9, bn: 1e9, billion: 1e9, tn: 1e12, trillion: 1e12 };
  var QUOTE = /[“"]([^”"]{3,}?)[”"]/g;
  var NAME = /\p{Lu}[\p{L}\p{N}&'’-]*(?:[ \t]+\p{Lu}[\p{L}\p{N}&'’-]*)*/gu;
  var ACRONYM = /^[\p{Lu}\p{N}&]{2,5}$/u;
  // Words that turn a statement around, compared between the answer and the source part it rests on.
  var NEGATION = /\b(not|no|never|none|neither|nor|without|cannot)\b|n[’']t\b/i;
  var UP = /\b(rose|rise|rises|risen|rising|increased|increase|increases|grew|grow|grows|growth|higher|gained|climbed|jumped|raised|raise|raises)\b/i;
  var DOWN = /\b(fell|fall|falls|fallen|falling|decreased|decrease|decreases|dropped|drop|drops|declined|decline|declines|lower|lowered|lost|shrank|reduced|reduce|reduces)\b/i;
  var SPLIT = /(?:,|;|\s(?:and|but|while|whereas))\s+/gi;
  // Labels are compared beside each individual amount, not anywhere in the sentence.
  // Keep synonyms together; never equate revenue with profit or profit with loss.
  var MEASURE = /\b(?:gross profit|net profit|operating profit|cash flow|profits?|loss(?:es)?|revenue|turnover|sales|expenses?|expenditure|assets?|liabilit(?:y|ies)|debts?)\b/gi;

  function measureKey(word) {
    word = word.toLowerCase();
    if (/^(revenue|turnover|sales)$/.test(word)) return "revenue";
    if (/^(expenses?|expenditure)$/.test(word)) return "expenses";
    if (/^loss/.test(word)) return "loss";
    if (/^liabilit/.test(word)) return "liabilities";
    return word.replace(/s$/, "");
  }

  function measure(text, value, all) {
    var position = all.indexOf(value);
    var before = text.slice(position > 0 ? all[position - 1].end : 0, value.start)
      .split(/[,;]|\b(?:and|but|while|whereas)\b/i).pop();
    var after = text.slice(value.end, position + 1 < all.length ? all[position + 1].start : text.length)
      .split(/[,;]|\b(?:and|but|while|whereas)\b/i)[0];
    var left = Array.from(before.matchAll(MEASURE)).pop();
    var right = Array.from(after.matchAll(MEASURE))[0];
    var picked = left && (!right || before.length - left.index - left[0].length <= right.index) ? left : right;
    return picked ? { key: measureKey(picked[0]), word: picked[0] } : null;
  }

  function sentences(text) {
    var out = [];
    String(text || "").split(/\n+/).forEach(function (para) {
      para.split(/(?<=[.!?])\s+(?=[\p{Lu}\p{N}“"'(£$€])/u).forEach(function (s) {
        s = s.trim();
        if (s) out.push(s);
      });
    });
    return out;
  }

  function values(text) {
    var out = [];
    for (var m of String(text || "").matchAll(VALUE)) {
      out.push({
        raw: m[0],
        num: parseFloat(m[2].replace(/,/g, "") + (m[3] ? "." + m[3] : "")) * (m[5] ? SCALE[m[5].toLowerCase()] : 1),
        unit: m[1] || (m[4] ? "%" : ""),
        start: m.index,
        end: m.index + m[0].length,
      });
    }
    return out;
  }

  function sameValue(a, b) {
    var close = Math.abs(a.num - b.num) <= 1e-9 * Math.max(1, Math.abs(a.num), Math.abs(b.num));
    return close && a.unit === b.unit;
  }

  // Capitalised words that name something. A lone capitalised first word ("Prices") is only a
  // name if the same word is capitalised in the middle of a sentence somewhere else.
  function names(sentence, known) {
    var text = String(sentence || "");
    var first = text.search(/\p{L}/u);
    var out = [];
    for (var m of text.matchAll(NAME)) {
      var words = m[0].split(/[ \t]+/);
      var stripped = 0;
      while (words.length && STOP.has(words[0])) { words.shift(); stripped++; }
      if (!words.length) continue;
      var name = words.join(" ");
      if (words.length === 1 && ACRONYM.test(name)) continue;
      if (m.index === first && stripped === 0 && words.length === 1 && !(known && known.has(name.toLowerCase()))) continue;
      if (out.indexOf(name) < 0) out.push(name);
    }
    return out;
  }

  // Words known to be names: capitalised in the middle of a sentence, or the first word of a longer
  // name ("Harbour" where the text also says "Harbour Tools").
  function knownNames(texts) {
    var known = new Set();
    texts.forEach(function (text) {
      sentences(text).forEach(function (s) {
        var first = s.search(/\p{L}/u);
        for (var m of s.matchAll(NAME)) {
          if (m.index !== first) known.add(m[0].toLowerCase());
          var words = m[0].split(/[ \t]+/);
          while (words.length && STOP.has(words[0])) words.shift();
          if (words.length > 1 && !ACRONYM.test(words[0])) known.add(words[0].toLowerCase());
        }
      });
    });
    return known;
  }

  // The one-word subject of a statement that names nothing: "Sales rose 5%" is about sales.
  // Not a subject: an adverb ("Currently"), or a first word followed by "the", "it" and the like.
  function subject(sentence) {
    var m = /^[^\p{L}\p{N}]*(\p{Lu}[\p{L}'’-]*)\s+(\p{Ll}[\p{L}'’-]*)/u.exec(String(sentence || ""));
    if (!m || STOP.has(m[1]) || /ly$/.test(m[1]) || FOLLOW.has(m[2])) return null;
    return m[1];
  }

  function quotes(text) {
    var out = [];
    for (var m of String(text || "").matchAll(QUOTE)) out.push(m[1].trim());
    return out;
  }

  function norm(text) {
    return String(text).toLowerCase().replace(/[’‘]/g, "'").replace(/\s+/g, " ").trim();
  }

  // Cut a sentence where a new subject or figure starts after a figure: "A costs £89 and B costs £49"
  // becomes two parts, while "A and B both cost £89" and "A costs £94.50, with delivery in 3 days" stay whole.
  function parts(sentence) {
    var out = [], start = 0, m;
    SPLIT.lastIndex = 0;
    while ((m = SPLIT.exec(sentence))) {
      var left = sentence.slice(start, m.index);
      var right = sentence.slice(m.index + m[0].length).replace(/^the\s+/i, "");
      var word = (right.match(/^[\p{L}\p{N}&'’-]+/u) || [""])[0];
      var startsNew = /^[£$€¥]?\d/.test(right) || (/^\p{Lu}/u.test(word) && !STOP.has(word));
      if (values(left).length && startsNew) { out.push(left); start = m.index + m[0].length; }
    }
    out.push(sentence.slice(start));
    return out.map(function (t) { return t.trim(); }).filter(Boolean);
  }

  function direction(text) {
    var up = text.match(UP), down = text.match(DOWN);
    if (up && !down) return { way: "up", word: up[0] };
    if (down && !up) return { way: "down", word: down[0] };
    return null;
  }

  function joinNames(list) {
    return list.length < 2 ? list.join("") : list.slice(0, -1).join(", ") + " and " + list[list.length - 1];
  }

  function check(source, answer) {
    var known = knownNames([source, answer]);
    var src = [];
    sentences(source).forEach(function (sentence) {
      parts(sentence).forEach(function (t) {
        src.push({ text: t, lower: t.toLowerCase(), values: values(t), negated: NEGATION.test(t), dir: direction(t) });
      });
    });
    var srcLower = norm(source);
    var counts = { fields_matched: 0, refused: 0, review: 0, unknown: 0, unchecked: 0 };

    var results = sentences(answer).map(function (text) {
      var vals = values(text), qs = quotes(text), ns = names(text, known);
      var negated = NEGATION.test(text), dir = direction(text);
      var reasons = [], checkedFields = [], refused = false, review = false;
      // With no name to hold the figure to, hold it to the subject; singular and plural both match.
      var about = ns.length ? null : subject(text);
      var stem = about && about.toLowerCase().replace(/(?<=\p{L}{3})s$/u, "");

      var missing = ns.filter(function (n) { return srcLower.indexOf(n.toLowerCase()) < 0; });
      if (missing.length) {
        refused = true;
        reasons.push(joinNames(missing) + (missing.length > 1 ? " do" : " does") + " not appear in the source.");
      }

      vals.forEach(function (v) {
        var holders = src.filter(function (p) { return p.values.some(function (x) { return sameValue(x, v); }); });
        if (!holders.length) { refused = true; reasons.push("The figure " + v.raw + " is not in the source."); return; }
        var bound = !ns.length ? holders : holders.filter(function (p) {
          return ns.every(function (n) { return p.lower.indexOf(n.toLowerCase()) >= 0; });
        });
        if (!bound.length) {
          refused = true;
          reasons.push("The source gives " + v.raw + " in “" + holders[0].text.replace(/[.!?]$/, "") + "”, not for " + joinNames(ns) + ".");
          return;
        }
        if (about) {
          bound = bound.filter(function (p) { return p.lower.indexOf(stem) >= 0; });
          if (!bound.length) {
            review = true;
            reasons.push("The source gives " + v.raw + " in “" + holders[0].text.replace(/[.!?]$/, "") + "”, which does not mention " + about + ". Check it is about the same thing.");
            return;
          }
        }
        var metric = measure(text, v, vals);
        if (metric) {
          var labelled = bound.map(function (p) {
            return { part: p, measures: p.values.filter(function (x) { return sameValue(x, v); })
              .map(function (x) { return measure(p.text, x, p.values); }).filter(Boolean) };
          });
          var sameMeasure = labelled.filter(function (p) {
            return p.measures.some(function (m) { return m.key === metric.key; });
          });
          if (!sameMeasure.length) {
            var other = labelled.reduce(function (all, p) { return all.concat(p.measures); }, []);
            if (other.length && labelled.every(function (p) { return p.measures.length; })) {
              refused = true;
              reasons.push("The source labels " + v.raw + " as “" + other[0].word + "”, not “" + metric.word + "”.");
            } else {
              review = true;
              reasons.push("The figure " + v.raw + " appears, but the source does not label it “" + metric.word + "”. Check what it measures.");
            }
            return;
          }
          bound = sameMeasure.map(function (p) { return p.part; });
        }
        var agree = bound.filter(function (p) {
          return p.negated === negated && (!dir || (p.dir && p.dir.way === dir.way));
        });
        if (agree.length) {
          checkedFields.push({ kind: "figure", text: v.raw, value: v.num, unit: v.unit,
            start: v.start, end: v.end, source_contexts: agree.map(function (p) { return p.text; }) });
          reasons.push("The figure " + v.raw + " is in the source" + (ns.length ? " with " + joinNames(ns) : about ? " with “" + about.toLowerCase() + "”" : "") + ".");
          return;
        }
        var opposite = dir && bound.filter(function (p) { return p.dir && p.dir.way !== dir.way; })[0];
        if (opposite) {
          refused = true;
          reasons.push("The source says “" + opposite.dir.word + "” where the answer says “" + dir.word + "”.");
        } else if (bound.some(function (p) { return p.negated !== negated; })) {
          review = true;
          reasons.push("The figure " + v.raw + " is in the source, but only one side says “not” or “no”. Check the meaning.");
        } else {
          review = true;
          reasons.push("The answer says the figure went " + dir.way + " (“" + dir.word + "”); the source does not say so.");
        }
      });

      qs.forEach(function (q) {
        if (srcLower.indexOf(norm(q)) >= 0) {
          checkedFields.push({ kind: "quote", text: q,
            comparison: "case, spacing and apostrophe normalization" });
          reasons.push("The quote text matches after case, spacing and apostrophe normalization.");
        }
        else { refused = true; reasons.push("The quote “" + q + "” is not in the source."); }
      });

      var verdict;
      if (refused) verdict = "refused";
      else if (review) verdict = "review";
      else if (checkedFields.length) verdict = "fields_matched";
      else if (UNKNOWN.test(text)) {
        var given = ns.length && src.filter(function (p) {
          return p.values.length && ns.some(function (n) { return p.lower.indexOf(n.toLowerCase()) >= 0; });
        })[0];
        if (given) {
          verdict = "review";
          reasons = ["The source gives " + given.values[0].raw + " with " + joinNames(ns) + ". Check whether it is really unknown."];
        } else {
          verdict = "unknown";
          reasons = ["No matching figure was identified for this unknown statement. Check whether it is genuinely unknown."];
        }
      }
      else { verdict = "unchecked"; reasons = ["No figures or quotes to check."]; }
      counts[verdict]++;
      return { text: text, verdict: verdict, reasons: reasons, checked_fields: checkedFields,
        claim_status: "needs_review",
        unchecked: "The full meaning of this statement and the reliability of the source have not been verified." };
    });

    return { schema_version: 2, scope: "numeric_and_quote_consistency", sentences: results, counts: counts };
  }

  return { check: check, sentences: sentences, values: values, names: names, parts: parts, subject: subject };
});
