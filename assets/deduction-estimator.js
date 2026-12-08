/* Self-employed health insurance deduction estimator, tax year 2026.
   Runs only in this browser tab: it reads the fields on this page, does the math and shows the result.
   It stores nothing, sends nothing and loads nothing.
   Rules: IRS Form 7206 (2026) and its instructions, and Schedule SE (Form 1040) (2026), opened on IRS.gov on 2026-12-08.
   Scope: one business on Schedule C, no S corporation, partnership, farm, optional method or Form 2555. */
(function () {
  "use strict";

  var RULES = {
    year: 2026,
    seFactor: 0.9235,     // Schedule SE line 4a: 92.35%
    seMinimum: 400,       // Schedule SE line 4c: under $400, no self-employment tax
    ssWageBase: 184500,   // Schedule SE line 7 for 2026
    ssRate: 0.124,        // Schedule SE line 10
    medicareRate: 0.029,  // Schedule SE line 11
    // Form 7206 line 2: most long-term care premium that counts per person, by age at the end of 2026
    ltcLimits: [
      { key: "40", label: "40 or younger", limit: 500 },
      { key: "50", label: "41 to 50", limit: 930 },
      { key: "60", label: "51 to 60", limit: 1860 },
      { key: "70", label: "61 to 70", limit: 4960 },
      { key: "71", label: "71 or older", limit: 6200 }
    ]
  };

  function ltcLimit(key) {
    for (var i = 0; i < RULES.ltcLimits.length; i++) if (RULES.ltcLimits[i].key === key) return RULES.ltcLimits[i].limit;
    return null;
  }

  // in: { premiums, ltc: [{ paid, age }], profit, w2ssWages, seHalf (null = figure it), retirement, rate (null = none) }
  function estimate(input) {
    var r = { notes: [] };
    r.line1 = input.premiums;
    r.ltc = [];
    r.line2 = 0;
    (input.ltc || []).forEach(function (p, i) {
      if (!p.paid) return;
      var cap = ltcLimit(p.age);
      var counted = Math.min(p.paid, cap);
      r.ltc.push({ person: i + 1, paid: p.paid, cap: cap, counted: counted, capped: p.paid > cap });
      r.line2 += counted;
    });
    r.line3 = r.line1 + r.line2;
    r.line4 = input.profit;

    // deductible part of self-employment tax (Schedule 1 line 15; one business, so Form 7206 line 6 is 100%)
    if (input.seHalf !== null) {
      r.seSource = "entered";
      r.line7 = input.seHalf;
    } else if (input.profit <= 0) {
      r.seSource = "none";
      r.line7 = 0;
    } else {
      var se6 = input.profit * RULES.seFactor;          // Schedule SE lines 4a, 4c, 6
      if (se6 < RULES.seMinimum) {
        r.seSource = "under400";
        r.line7 = 0;
      } else {
        var se9 = Math.max(0, RULES.ssWageBase - input.w2ssWages);                // line 9
        var se10 = Math.min(se6, se9) * RULES.ssRate;                              // line 10
        var se11 = se6 * RULES.medicareRate;                                       // line 11
        r.seSource = "figured";
        r.seEarnings = se6;
        r.seTax = se10 + se11;                                                     // line 12
        r.line7 = r.seTax * 0.5;                                                   // line 13
      }
    }
    r.line9 = input.retirement;
    r.line8 = r.line4 - r.line7;
    r.line10 = r.line8 - r.line9;
    r.line13 = r.line10;

    if (r.line3 <= 0) {
      r.limitedBy = "noPremiums";
      r.line14 = 0;
    } else if (input.profit <= 0) {
      r.limitedBy = "noProfit";
      r.line14 = 0;
    } else if (r.line13 <= 0) {
      r.limitedBy = "limitZero";
      r.line14 = 0;
    } else if (r.line13 < r.line3) {
      r.limitedBy = "earnings";
      r.line14 = r.line13;
    } else {
      r.limitedBy = "premiums";
      r.line14 = r.line3;
    }
    r.overLimit = Math.max(0, r.line3 - r.line14);
    r.rate = input.rate;
    r.taxEffect = input.rate !== null ? r.line14 * input.rate / 100 : null;
    return r;
  }

  // "$1,234" rounded to whole dollars
  function money(n) {
    var neg = n < 0;
    var s = String(Math.round(Math.abs(n))).replace(/\B(?=(\d{3})+(?!\d))/g, ",");
    return (neg ? "-$" : "$") + s;
  }

  // "1,234.50" or "$1234" -> 1234.5; "" -> 0 (or null when emptyIsNull); bad -> NaN
  function parseAmount(raw, allowNegative, emptyIsNull) {
    var s = String(raw || "").replace(/[\s,$]/g, "");
    if (s === "") return emptyIsNull ? null : 0;
    if (!/^-?\d*\.?\d+$/.test(s) && !/^-?\d+\.$/.test(s)) return NaN;
    var n = parseFloat(s);
    if (!allowNegative && n < 0) return NaN;
    if (Math.abs(n) > 1e10) return NaN;
    return n;
  }

  if (typeof module !== "undefined" && module.exports) {
    module.exports = { RULES: RULES, estimate: estimate, money: money, parseAmount: parseAmount };
    return;
  }

  var root = document.getElementById("dde");
  if (!root) return;
  var $ = function (id) { return document.getElementById(id); };
  var out = $("dde-result");

  function setError(id, msg) {
    var el = $(id), err = $(id + "-err");
    if (!el || !err) return;
    if (msg) {
      el.setAttribute("aria-invalid", "true");
      err.textContent = msg;
      err.hidden = false;
    } else {
      el.removeAttribute("aria-invalid");
      err.textContent = "";
      err.hidden = true;
    }
  }

  function readField(id, opts) {
    var n = parseAmount($(id).value, opts.negative, opts.emptyIsNull);
    if (n !== null && isNaN(n)) { setError(id, opts.msg || "Enter a dollar amount, like 6000."); return { bad: true }; }
    if (opts.max !== undefined && n !== null && n > opts.max) { setError(id, opts.maxMsg); return { bad: true }; }
    setError(id, "");
    return { value: n };
  }

  function read() {
    var bad = false;
    function take(id, opts) { var f = readField(id, opts || {}); if (f.bad) bad = true; return f.value; }
    var input = {
      premiums: take("dde-premiums"),
      ltc: [
        { paid: take("dde-ltc1"), age: $("dde-ltc1-age").value },
        { paid: take("dde-ltc2"), age: $("dde-ltc2-age").value }
      ],
      profit: take("dde-profit", { negative: true, msg: "Enter your net profit, like 60000. Use a minus sign for a loss." }),
      w2ssWages: take("dde-w2"),
      retirement: take("dde-retire"),
      seHalf: take("dde-sehalf", { emptyIsNull: true }),
      rate: take("dde-rate", { emptyIsNull: true, max: 100, msg: "Enter a percent, like 12 or 22.", maxMsg: "Enter a percent from 0 to 100." })
    };
    return bad ? null : input;
  }

  function el(tag, text, cls) {
    var e = document.createElement(tag);
    if (text !== undefined && text !== null) e.textContent = text;
    if (cls) e.className = cls;
    return e;
  }

  // IRS Topic 502 (checked 2026-12-08): medical expenses on Schedule A count only above 7.5% of AGI.
  var SCHED_A = " If you itemize, the IRS says premiums you can't deduct on Schedule 1, line 17, can be counted with your other medical and dental expenses on Schedule A (Form 1040). There, only the part of your total medical and dental expenses (not paid by insurance or otherwise) above 7.5% of your adjusted gross income is deductible.";

  var LIMIT_TEXT = {
    premiums: function (r) {
      return "Your premiums. Your net earnings limit (Form 7206, line 13) is " + money(r.line13) +
        ", which is more than the " + money(r.line3) + " of premiums you entered, so all of them count.";
    },
    earnings: function (r) {
      return "The net earnings limit (Form 7206, line 13). The deduction can't be more than your net profit minus the deductible part of self-employment tax and any retirement plan contributions: " +
        money(r.line13) + ". The other " + money(r.overLimit) + " of premiums can't go on Schedule 1, line 17." + SCHED_A;
    },
    limitZero: function () {
      return "The net earnings limit (Form 7206, line 13). After subtracting the deductible part of self-employment tax and retirement plan contributions from your net profit, nothing is left, so the estimate is $0." + SCHED_A;
    },
    noProfit: function () {
      return "No net profit. The deduction needs a net profit from the business the plan is set up under (Form 7206 instructions), so the estimate is $0." + SCHED_A;
    },
    noPremiums: function () {
      return "No premiums entered. Add what you paid for health insurance in " + RULES.year + " to see an estimate.";
    }
  };

  function render(r) {
    out.textContent = "";
    var head = el("div", null, "dde-big");
    head.appendChild(el("p", "Estimated deduction for " + RULES.year, "dde-big-label"));
    head.appendChild(el("p", money(r.line14), "dde-big-num"));
    head.appendChild(el("p", "Schedule 1 (Form 1040), line 17", "dde-big-sub"));
    out.appendChild(head);

    var why = el("p", null, "dde-why");
    why.appendChild(el("strong", "What limited it: "));
    why.appendChild(document.createTextNode(LIMIT_TEXT[r.limitedBy](r)));
    out.appendChild(why);

    var notes = [];
    r.ltc.forEach(function (p) {
      if (p.capped) notes.push("Long-term care for person " + p.person + ": " + money(p.paid) + " paid, but only " + money(p.cap) + " counts at that age (Form 7206, line 2).");
    });
    if (r.seSource === "under400") notes.push("Your net profit times 92.35% is under $400, so there is no self-employment tax to subtract (Schedule SE, line 4c).");
    if (r.seSource === "entered") notes.push("Uses the deductible part of self-employment tax you entered (Schedule 1, line 15).");
    if (r.taxEffect !== null && r.line14 > 0) {
      notes.push("At the " + r.rate + "% rate you entered, a " + money(r.line14) + " deduction is about " + money(r.taxEffect) +
        " less federal income tax. This is rough: your real number depends on your whole return. The deduction doesn't lower self-employment tax.");
    }
    if (notes.length) {
      var ul = el("ul", null, "dde-notes");
      notes.forEach(function (n) { ul.appendChild(el("li", n)); });
      out.appendChild(ul);
    }

    var wrap = el("div", null, "dde-lines");
    var table = el("table");
    var cap = el("caption", "How the estimate adds up (Form 7206 lines, rounded to whole dollars)");
    table.appendChild(cap);
    var tb = el("tbody");
    var seLabel = r.seSource === "entered" ? "Deductible part of self-employment tax (you entered)" : "Deductible part of self-employment tax (estimated)";
    [
      ["Line 1", "Health insurance premiums", r.line1],
      ["Line 2", "Long-term care premiums that count", r.line2],
      ["Line 3", "Total premiums", r.line3],
      ["Line 4", "Net profit from the business", r.line4],
      ["Line 7", seLabel, r.line7],
      ["Line 9", "SEP, SIMPLE and qualified plan contributions", r.line9],
      ["Line 13", "Net earnings limit", r.line13],
      ["Line 14", "Estimated deduction (smaller of line 3 or line 13, not below $0)", r.line14]
    ].forEach(function (row) {
      var tr = el("tr");
      tr.appendChild(el("th", row[0])).setAttribute("scope", "row");
      tr.appendChild(el("td", row[1]));
      tr.appendChild(el("td", money(row[2]), "dde-num"));
      tb.appendChild(tr);
    });
    table.appendChild(tb);
    wrap.appendChild(table);
    out.appendChild(wrap);

    out.appendChild(el("p", "This is an estimate, not tax advice. Check it with a tax preparer, or with Form 7206 and its instructions, before you file.", "dde-fine"));
    out.hidden = false;
  }

  function run(scroll) {
    var input = read();
    if (!input) {
      out.hidden = true;
      var first = root.querySelector('[aria-invalid="true"]');
      if (first && scroll) first.focus();
      return;
    }
    render(estimate(input));
    if (scroll) {
      out.focus({ preventScroll: true });
      if (out.scrollIntoView) out.scrollIntoView({ behavior: "smooth", block: "start" });
    }
  }

  $("dde-go").addEventListener("click", function () { run(true); });
  root.addEventListener("keydown", function (e) {
    if (e.key === "Enter" && e.target && e.target.tagName === "INPUT") { e.preventDefault(); run(true); }
  });
  root.addEventListener("input", function () { if (!out.hidden) run(false); });
  root.addEventListener("change", function (e) { if (!out.hidden && e.target && e.target.tagName === "SELECT") run(false); });
  $("dde-clear").addEventListener("click", function () {
    root.querySelectorAll("input").forEach(function (i) { i.value = ""; setError(i.id, ""); });
    root.querySelectorAll("select").forEach(function (s) { s.selectedIndex = 0; });
    out.hidden = true;
    out.textContent = "";
    $("dde-premiums").focus();
  });
})();
