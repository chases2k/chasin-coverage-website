/* Quote popup (Chase, 2026-12-02): a short "free quote" box that opens after about 8 seconds on a page, or once the
   visitor is 40% of the way down it. script.js loads this file, so it runs on the home, town and blog pages and never
   on privacy, terms or /hi/ (they don't load script.js; the path check below is a second guard).
   - The 40% only counts after 3 seconds on the page, so landing mid-page doesn't open it.
   - Once per browser every 7 days. Never again after any form send (script.js's sendLead marks it) or a tap on a
     booking link. Waits while the visitor is typing in a form or has the menu, chat or booking box open.
   - Phone and tablet (up to 900px wide): a small bar at the bottom first, with no backdrop and no scroll lock
     (Google: banners that use a small part of the screen are fine, boxes that cover the page are not). Its button
     opens the form in a lower panel. Desktop: a centered box; Esc, the X or a click outside closes it.
   - Contact and quote share the HQ receipt path. Home experiment controls are absent on other pages.
   All markup and styles are added only when the box opens. */
(() => {
  try {
    if (window.__ccQuotePopup) return;
    window.__ccQuotePopup = true;
    if (/^\/(privacy|terms)(\.html)?\/?$|^\/hi(\/|$)/i.test(location.pathname)) return;

    const SHOW_AFTER_MS = 8000;
    const SHOW_AT_SCROLL = 0.4;
    const SCROLL_COUNTS_AFTER_MS = 3000; // landing mid-page (a link from Google, the back button) is not reading 40% of it
    const AGAIN_AFTER_MS = 7 * 24 * 60 * 60 * 1000;
    const CONSENT_TEXT =
      "Yes, Chase Tabor of Chasin' Coverage may call or text me at this number about my quote request, including texts sent by his automated assistant. I don't have to agree to this to buy anything. Message and data rates may apply. How often depends on our conversation. Reply STOP to stop texts or HELP for help.";
    const SEEN = "cc_qp_seen"; // when the box last opened by itself (ms)
    const DONE = "cc_qp_done"; // "1" after a form send or a booking tap: never again

    const store = window.localStorage; // blocked storage throws here: then the box never shows
    const markDone = () => {
      try { store.setItem(DONE, "1"); } catch (_) { /* ignore */ }
    };
    const ev = (name) => {
      try { if (typeof window.gtag === "function") window.gtag("event", name); } catch (_) { /* ignore */ }
    };

    let state = "wait"; // wait -> shown -> closed
    let timer = 0;
    let root = null;
    let sent = false;
    let lastFocus = null;

    // Booking taps: the page's #book links and the Calendly links (the same ones tap-events.js counts)
    document.addEventListener("click", (e) => {
      const t = e.target && e.target.nodeType === 1 ? e.target : e.target && e.target.parentElement;
      const a = t && t.closest ? t.closest("a[href]") : null;
      if (!a || (root && root.contains(a))) return;
      const h = (a.getAttribute("href") || "").trim().toLowerCase();
      if (h === "#book" || h.startsWith("https://calendly.com/chasincoverage")) {
        markDone();
        if (state === "wait") stop();
        else if (state === "shown") close(false);
      }
    }, true);

    const lead = window.ccLead;
    const home = window.ccHome;
    if (!lead) return; // A cached legacy loader must never handle a new quote form.
    function suppressed() {
      return store.getItem(DONE) === "1" ||
        Date.now() - (Number(store.getItem(SEEN)) || 0) < AGAIN_AFTER_MS;
    }
    function exit() {
      if (state === "wait" || state === "checking") stop();
      else if (state === "shown") close(false);
    }
    document.addEventListener("cc-booking", exit);
    document.addEventListener("cc-route-exit", exit);
    document.addEventListener("cc-original", () => {
      if (state !== "shown" || !root) return;
      // Retire C even on an open tab. The quote form itself is identical in both arms.
      const choices = root.querySelector(".qp-routes");
      if (choices) {
        choices.remove();
        showForm(root.querySelector(".qp-card"));
      }
      root.querySelector(".qp-back")?.remove();
    });

    const busy = () => {
      if (document.hidden) return true;
      const cl = document.documentElement.classList, bl = document.body.classList;
      if (cl.contains("cc-book-open") || bl.contains("nav-open")) return true;
      const chat = document.getElementById("chat-panel");
      if (chat && !chat.hidden) return true;
      const a = document.activeElement;
      if (a && (a.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(a.tagName))) return true;
      const form = document.getElementById("contact-form");
      if (form && Array.from(form.querySelectorAll("input:not([type=hidden]), textarea")).some((i) => i.name !== "_gotcha" && i.value.trim())) return true;
      return false;
    };
    const started = Date.now();
    const onScroll = () => {
      if (Date.now() - started < SCROLL_COUNTS_AFTER_MS) return;
      const max = document.documentElement.scrollHeight - window.innerHeight;
      if (max > 0 && window.scrollY / max >= SHOW_AT_SCROLL) open();
    };
    const stop = () => {
      clearTimeout(timer);
      window.removeEventListener("scroll", onScroll);
      state = "closed";
    };
    const later = () => {
      state = "wait";
      clearTimeout(timer);
      timer = setTimeout(open, 4000);
    };
    function display() {
      stop();
      state = "shown";
      try { store.setItem(SEEN, String(Date.now())); } catch (_) {}
      try {
        build();
        home?.visible(true);
        ev("quote_popup_shown");
        lead.trace(root.classList.contains("qp-bar") ? "bar" :
          root.querySelector(".qp-routes") ? "choices" : "form");
      } catch (_) {
        lead.trace("render_error");
        close(false);
      }
    }
    const open = async () => {
      if (state !== "wait") return;
      if (busy()) return later();
      state = "checking";
      const check = () => state === "checking" && !suppressed() && !busy();
      async function attempt() {
        if (state !== "checking" || suppressed()) return stop();
        if (busy()) return later();
        if (home) await home.assign(check);
        if (state !== "checking") return;
        if (suppressed()) return stop();
        if (busy()) return later();
        display();
      }
      try {
        if (home) await home.run(attempt);
        else await attempt();
      } catch (_) {
        lead.trace("unassignable");
        if (state === "checking" && !busy()) display();
      }
    };

    const css = `
.qp{--qp-navy:#0b1f3a;--qp-blue:#1a6fd4;position:fixed;z-index:1000;font-family:"DM Sans",system-ui,sans-serif;color:#0f1c2e;line-height:1.4}
.qp *{box-sizing:border-box}
.qp-card{position:relative;background:#fff;overflow:auto;overscroll-behavior:contain}
.qp-head{padding:20px 64px 16px 22px;color:#fff;background:linear-gradient(90deg,#072a5c 0%,#0a3d8f 45%,#0c4a9e 100%)}
.qp-title{margin:0;font:800 22px/1.15 Outfit,"DM Sans",system-ui,sans-serif;letter-spacing:-.01em}
.qp-sub{margin:6px 0 0;font-size:15px;color:rgba(255,255,255,.86)}
.qp-x{position:absolute;top:8px;right:8px;width:44px;height:44px;padding:0;border:0;border-radius:50%;background:rgba(255,255,255,.14);color:#fff;font:400 26px/44px system-ui,sans-serif;cursor:pointer}
.qp-x:hover{background:rgba(255,255,255,.26)}
.qp-x:focus-visible,.qp-go:focus-visible,.qp-send:focus-visible{outline:3px solid #8ec5ff;outline-offset:2px}
.qp-form{display:grid;gap:12px;padding:18px 22px 20px}
.qp-row{display:grid;grid-template-columns:1fr 1fr;gap:12px}
.qp-f{display:grid;gap:5px;font-size:14px;font-weight:700;color:var(--qp-navy)}
.qp-f b{color:#c0392b;font-weight:700}
.qp-f input{width:100%;min-height:46px;padding:10px 12px;border:1.5px solid rgba(10,61,143,.22);border-radius:12px;background:#f7faff;font:400 16px "DM Sans",system-ui,sans-serif;color:#0f1c2e}
.qp-f input:focus{outline:none;border-color:var(--qp-blue);background:#fff;box-shadow:0 0 0 4px rgba(26,111,212,.16)}
.qp-ok{display:grid;grid-template-columns:22px 1fr;gap:10px;align-items:start;font-size:12.5px;color:#5a6d85;cursor:pointer}
.qp-ok input{width:20px;height:20px;margin:1px 0 0;accent-color:var(--qp-blue);cursor:pointer}
.qp-ok a{color:var(--qp-blue)}
.qp-send,.qp-go{display:flex;align-items:center;justify-content:center;width:100%;min-height:50px;padding:0 18px;border:0;border-radius:999px;color:#fff;background:#1256b8 linear-gradient(160deg,#3b8aef 0%,#1d6fd6 45%,#0b4fad 100%);box-shadow:0 6px 18px rgba(10,61,143,.3);font:800 16px "DM Sans",system-ui,sans-serif;cursor:pointer}
.qp-send:hover,.qp-go:hover{filter:brightness(1.05)}
.qp-send[disabled]{opacity:.7;cursor:wait}
.qp-note{margin:-4px 0 0;font-size:14px;color:#5a6d85}
.qp-note.err{color:#c0392b}
.qp-done{padding:22px;font-size:16px}
.qp-done p{margin:0 0 16px}
.qp-hp,.qp-sr{position:absolute!important;left:-9999px!important;width:1px;height:1px;overflow:hidden}
.qp-card:focus{outline:none}
.qp-box{inset:0;display:grid;place-items:center;padding:16px;background:rgba(10,20,40,.55)}
.qp-box .qp-card{width:min(440px,100%);max-height:calc(100vh - 32px);border-radius:18px;box-shadow:0 24px 60px rgba(5,15,35,.4)}
.qp-bar{left:0;right:0;bottom:0}
.qp-bar .qp-card{max-height:88vh;border-radius:18px 18px 0 0;box-shadow:0 -10px 30px rgba(15,40,80,.22);padding-bottom:env(safe-area-inset-bottom,0px)}
.qp-bar .qp-head{padding:14px 60px 12px 16px}
.qp-bar .qp-title{font-size:19px}
.qp-bar .qp-sub{margin-top:3px;font-size:14px}
.qp-bar .qp-x{top:6px;right:6px}
.qp-bar .qp-cta{padding:10px 16px 12px}
.qp-bar .qp-cta .qp-go{min-height:46px}
.qp-bar .qp-form{gap:10px;padding:12px 16px 14px}
.qp-bar .qp-ok{font-size:12px}
body.qp-on .sticky-cta,body.qp-on .chat-widget{visibility:hidden}
.qp-form[hidden]{display:none}
.qp-note,.qp-done{overflow-wrap:anywhere}
.qp-routes{display:grid;gap:12px;padding:20px 20px 10px}
.qp-route{width:100%;display:flex;align-items:center;gap:14px;border-radius:14px;min-height:78px;padding:14px;background:white;border:1px solid #b9cfe8;text-align:left;color:#0b1f3a;text-decoration:none;font:600 16px/1.32 "DM Sans",system-ui,sans-serif;cursor:pointer}
.qp-route svg{width:42px;height:42px;flex:none;border-radius:13px;background:#e7f1ff;color:#1058b5;fill:none;stroke:currentColor;stroke-width:1.8;stroke-linecap:round;stroke-linejoin:round;padding:10px}
.qp-route small{display:block;font-size:14px;color:#4a607a;font-weight:500;margin-top:4px}
.qp-route span:last-child{margin-left:auto;font-size:21px}
.qp-route:hover{background:#eff6ff;border-color:#1058b5}
.qp-route:first-child{background:linear-gradient(150deg,#1a6fd4,#0b4fad);color:white}
.qp-route:first-child small{color:white}
.qp-route:first-child svg{background:#ffffff22;color:white}
.qp-route:first-child:hover{background:#0a3d8f}
.qp-decline,.qp-back{min-height:44px;color:#104d9a;font:600 15px system-ui,sans-serif;border:0;cursor:pointer;background:transparent}
.qp-back{margin-left:14px}
.qp-routes :focus-visible,.qp-back:focus-visible,.qp-ok :focus-visible{outline:3px solid #0a3d8f;outline-offset:3px}
.qp-bar .qp-routes{padding:14px 14px 6px;gap:10px}
.qp-bar .qp-route{min-height:72px;padding:10px;gap:11px}
@media(max-width:360px),(max-height:650px){.qp-bar .qp-sub{display:none}.qp-bar .qp-head{padding-top:10px;padding-bottom:8px}}
@media(max-height:510px){.qp-bar .qp-card:has(.qp-cta){display:grid;grid-template-columns:1fr auto;background:#0a3d8f;align-items:center}.qp-bar .qp-cta{padding:5px 50px 5px 0}.qp-bar .qp-title{font-size:16px}.qp-bar .qp-head{padding:8px}.qp-bar .qp-cta .qp-go{font-size:14px;padding:0 10px}}
@media (max-width:340px){.qp-row{grid-template-columns:1fr}}
@media (prefers-reduced-motion:no-preference){.qp-box{animation:qp-fade .2s ease-out}.qp-box .qp-card{animation:qp-pop .25s cubic-bezier(.22,1,.36,1)}.qp-bar .qp-card{animation:qp-up .3s cubic-bezier(.22,1,.36,1)}}
@keyframes qp-fade{from{opacity:0}}
@keyframes qp-pop{from{opacity:0;transform:translateY(12px) scale(.97)}}
@keyframes qp-up{from{transform:translateY(100%)}}`;

    const el = (tag, attrs, ...kids) => {
      const n = document.createElement(tag);
      for (const [k, v] of Object.entries(attrs || {})) {
        if (k === "text") n.textContent = v;
        else n.setAttribute(k, v);
      }
      for (const c of kids) if (c) n.append(c);
      return n;
    };

    const onKey = (e) => {
      if (e.key === "Escape") { e.preventDefault(); close(true); return; }
      if (e.key !== "Tab" || !root || !root.classList.contains("qp-box")) return;
      // the desktop box is modal: Tab stays inside it
      const f = Array.from(root.querySelectorAll("button, input, a[href]")).filter((x) => !x.disabled && x.offsetParent !== null);
      if (!f.length) return;
      const first = f[0], last = f[f.length - 1];
      if (e.shiftKey && (document.activeElement === first || !root.contains(document.activeElement))) { e.preventDefault(); last.focus(); }
      else if (!e.shiftKey && document.activeElement === last) { e.preventDefault(); first.focus(); }
    };

    function close(byVisitor) {
      if (!root) return;
      if (byVisitor && !sent) { ev("quote_popup_closed"); lead.trace("decline"); }
      home?.visible(false);
      document.removeEventListener("keydown", onKey);
      root.remove();
      root = null;
      document.dispatchEvent(new Event("cc-prompt-closed"));
      if (home && !sent) addRecovery();
      document.body.classList.remove("qp-on");
      state = "closed";
      if (lastFocus && document.contains(lastFocus) && typeof lastFocus.focus === "function") {
        try { lastFocus.focus({ preventScroll: true }); } catch (_) { /* ignore */ }
      }
    }

    function form(card) {
      const f = el("form", { class: "qp-form", novalidate: "" });
      const field = (label, name, type, auto, req) => {
        const id = "qp-" + name;
        const input = el("input", { id, name, type, autocomplete: auto, ...(req ? { required: "", "aria-required": "true" } : {}), ...(type === "tel" ? { inputmode: "tel" } : {}) });
        const text = el("span", {}, label);
        if (req) text.append(" ", el("b", { "aria-hidden": "true", text: "*" }), el("span", { class: "qp-sr", text: "(required)" }));
        return el("label", { class: "qp-f", for: id }, text, input);
      };
      const hp = el("input", { type: "text", name: "_gotcha", tabindex: "-1", autocomplete: "off", "aria-hidden": "true" });
      const hpWrap = el("div", { class: "qp-hp", "aria-hidden": "true" }, hp);
      const box = el("input", { type: "checkbox", name: "text_ok", id: "qp-ok", autocomplete: "off" });
      const okLab = el("label", { class: "qp-ok", for: "qp-ok" }, box,
        el("span", {}, CONSENT_TEXT + " ", el("a", { href: "/privacy.html", target: "_blank", rel: "noopener", text: "Privacy Policy" })));
      const send = el("button", { type: "submit", class: "qp-send", text: "Get my free quote" });
      const note = el("p", { class: "qp-note", role: "status", "aria-live": "polite" });
      f.append(hpWrap,
        el("div", { class: "qp-row" }, field("First name", "first", "text", "given-name"), field("Last name", "last", "text", "family-name")),
        field("Phone", "phone", "tel", "tel", true),
        field("Email", "email", "email", "email", true),
        okLab, send, note);

      lead.watch(f, "quote");
      f.addEventListener("submit", async (e) => {
        e.preventDefault();
        if (lead.busy(f)) return;
        lead.trace("quote_attempt");
        note.textContent = "";
        note.classList.remove("err");
        if (lead.trap(f, note)) { lead.trace("quote_check"); return; }
        const v = n => f.elements[n].value.trim();
        const phone = v("phone"), email = v("email");
        const name = [v("first"), v("last")].filter(Boolean).join(" ");
        const digits = phone.replace(/\D/g, "");
        const bad = (msg, field, issue) => {
          lead.trace("quote_" + issue);
          note.textContent = msg;
          note.classList.add("err");
          f.elements[field].focus();
        };
        if (name.length > 100) return bad("Please shorten the name to 100 characters.", "first", "length");
        if (phone.length > 40 || digits.length < 10 || digits.length > 11 || !/^[+()\d.\s-]+$/.test(phone))
          return bad("Please enter your phone number with area code.", "phone", phone ? "invalid" : "required");
        if (email.length > 200 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email))
          return bad("Please enter your email address.", "email", email ? "invalid" : "required");
        const receipt = await lead.submit(f, send, note, {
          name, email, phone, text_ok: box.checked ? "Yes" : "No", consent_text: CONSENT_TEXT,
          form: "quote-popup", page: location.pathname, _gotcha: hp.value
        });
        if (receipt) {
          sent = true;
          ev("quote_popup_sent");
          done("Your request was saved. Reference " + receipt + ".");
        }
      });
      const done = (msg) => {
        document.getElementById("cc-recover")?.remove();
        card.querySelector(".qp-back")?.remove();
        const closeBtn = el("button", { type: "button", class: "qp-go", text: "Close" });
        closeBtn.addEventListener("click", () => close(true));
        f.replaceWith(el("div", { class: "qp-done", role: "status" }, el("p", { text: msg }), closeBtn));
        closeBtn.focus();
      };
      card.append(f);
      return f;
    }

        function addRecovery() {
      // On a reload we keep only the correlation marker, never the entered fields.
      if (!lead.pending("quote-popup") || document.getElementById("cc-recover")) return;
      const anchor = document.getElementById("contact-form");
      if (!anchor) return;
      const recover = el("button", { type: "button", id: "cc-recover", class: "btn btn-ghost",
        text: "Check an unconfirmed quote request" });
      recover.addEventListener("click", () => {
        if (root) return;
        stop();
        state = "shown";
        build(true);
      });
      anchor.after(recover);
    }
    function showForm(card) {
      card.querySelector(".qp-title").textContent = "Request a free quote";
      card.querySelector(".qp-sub")?.remove();
      const existing = card.querySelector(".qp-form");
      const f = existing || form(card);
      f.hidden = false;
      if (home?.active()?.arm === "c" && !card.querySelector(".qp-back")) {
        const back = el("button", { type: "button", class: "qp-back", text: "← All options" });
        back.addEventListener("click", () => {
          if (lead.busy(f) || home?.active()?.arm !== "c") return;
          f.hidden = true;
          back.remove();
          choices(card);
        });
        f.before(back);
      }
      card.scrollTop = 0;
      f.elements.first.focus({ preventScroll: true });
    }
    function choices(card) {
      card.querySelector(".qp-title").textContent = "How would you like to start?";
      card.querySelector(".qp-sub")?.remove();
      const route = (tag, title, sub, href, path) => {
        const icon = document.createElementNS("http://www.w3.org/2000/svg", "svg");
        icon.setAttribute("viewBox", "0 0 24 24");
        icon.setAttribute("aria-hidden", "true");
        const shape = document.createElementNS(icon.namespaceURI, "path");
        shape.setAttribute("d", path);
        icon.append(shape);
        return el(tag, { class: "qp-route", ...(href ? { href } : { type: "button" }) },
          icon, el("span", {}, el("strong", { text: title }), el("small", { text: sub })),
          el("span", { "aria-hidden": "true", text: "→" }));
      };
      const quote = route("button", "Request a quote", "Leave your phone and email.", "",
        "M6 3h9l4 4v14H5V3Zm8 0v6h5M9 13h6m-6 4h4");
      const call = route("a", "Call Chase", "318-880-7508", "tel:+13188807508",
        "M6 3H4a2 2 0 0 0-2 2c1 9 8 16 17 17a2 2 0 0 0 2-2v-4l-5-2-2 2-6-6 2-2-2-5Z");
      const book = route("a", "Pick a time", "Plan a free 15-minute call.", "#book",
        "M3 5h18v16H3zM7 3v4m10-4v4M3 10h18m-13 5 2.5 2.5L16 13");
      const decline = el("button", { type: "button", class: "qp-decline", text: "No thanks, keep browsing" });
      const list = el("div", { class: "qp-routes" }, quote, call, book, decline);
      quote.addEventListener("click", () => {
        lead.trace("route_quote");
        list.remove();
        showForm(card);
        lead.trace("form");
      });
      decline.addEventListener("click", () => close(true));
      card.append(list);
      card.scrollTop = 0;
      if (card.isConnected) quote.focus({ preventScroll: true });
    }

    function build(recovering = false) {
      lastFocus = document.activeElement;
      if (!document.getElementById("qp-css")) document.head.append(el("style", { id: "qp-css" }, css));
      const phone = window.matchMedia("(max-width: 900px)").matches;
      const x = el("button", { type: "button", class: "qp-x", "aria-label": "Close", text: "×" });
      x.addEventListener("click", () => close(true));
      const head = el("div", { class: "qp-head" },
        el("p", { class: "qp-title", id: "qp-title", text: phone ? "Want a free quote?" : "Request a free quote" }),
        el("p", { class: "qp-sub", text: phone ? "Leave your number and Chase will get back to you." : "Leave your number and email, and Chase will get back to you." }));
      const card = el("div", { class: "qp-card" }, x, head);
      if (phone && !recovering) {
        // step 1: a small bar; the visitor opens the form
        root = el("div", { class: "qp qp-bar", role: "region", "aria-labelledby": "qp-title" }, card);
        const go = el("button", { type: "button", class: "qp-go", text: "Get my free quote" });
        const cta = el("div", { class: "qp-cta" }, go);
        card.append(cta);
        go.addEventListener("click", () => {
          ev("quote_popup_opened");
          cta.remove();
          if (home?.active()?.arm === "c") { choices(card); lead.trace("choices"); }
          else { showForm(card); lead.trace("form"); }
        });
      } else {
        root = el("div", { class: phone ? "qp qp-bar" : "qp qp-box", role: phone ? "region" : "dialog", "aria-modal": phone ? "false" : "true", "aria-labelledby": "qp-title" }, card);
        card.setAttribute("tabindex", "-1");
        if (!recovering && home?.active()?.arm === "c") choices(card);
        else form(card);
        root.addEventListener("mousedown", (e) => { if (e.target === root) close(true); });
      }
      document.addEventListener("keydown", onKey);
      document.body.classList.add("qp-on");
      document.body.append(root);
      if (!phone || recovering) card.focus({ preventScroll: true });
    }

    if (home) addRecovery();
    if (suppressed()) return;
    timer = setTimeout(open, SHOW_AFTER_MS);
    window.addEventListener("scroll", onScroll, { passive: true });
  } catch (_) {
    /* storage blocked or an old browser: no popup */
  }
})();
