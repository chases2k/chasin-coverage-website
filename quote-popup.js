/* Quote popup (Chase, 2026-12-02): a short "free quote" box that opens after about 8 seconds on a page, or once the
   visitor is 40% of the way down it. script.js loads this file, so it runs on the home, town and blog pages and never
   on privacy, terms or /hi/ (they don't load script.js; the path check below is a second guard).
   - The 40% only counts after 3 seconds on the page, so landing mid-page doesn't open it.
   - Once per browser every 7 days. Never again after any form send (script.js's sendLead marks it) or a tap on a
     booking link. Waits while the visitor is typing in a form or has the menu, chat or booking box open.
   - Phone and tablet (up to 900px wide): a small bar at the bottom first, with no backdrop and no scroll lock
     (Google: banners that use a small part of the screen are fine, boxes that cover the page are not). Its button
     opens the form in a lower panel. Desktop: a centered box; Esc, the X or a click outside closes it.
   - Sends through script.js's path: the FormSubmit email, then the HQ backup when that fails or is slow.
   - Analytics, event names only, never what was typed: quote_popup_shown, quote_popup_opened (phone bar tapped),
     quote_popup_closed, quote_popup_sent.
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
    // Chase's call on the preview card: false = a request with the box left unticked still sends, marked "Text OK: No"
    const CONSENT_REQUIRED = false;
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

    if (store.getItem(DONE) === "1") return;
    if (Date.now() - (Number(store.getItem(SEEN)) || 0) < AGAIN_AFTER_MS) return;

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
    const open = () => {
      if (state !== "wait") return;
      if (typeof window.ccSendLead !== "function") return stop();
      if (busy()) {
        clearTimeout(timer);
        timer = setTimeout(open, 4000);
        return;
      }
      stop();
      state = "shown";
      try { store.setItem(SEEN, String(Date.now())); } catch (_) { /* ignore */ }
      build();
      ev("quote_popup_shown");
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
      if (byVisitor && !sent) ev("quote_popup_closed");
      document.removeEventListener("keydown", onKey);
      root.remove();
      root = null;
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
      const box = el("input", { type: "checkbox", name: "text_ok", id: "qp-ok" });
      const okLab = el("label", { class: "qp-ok", for: "qp-ok" }, box,
        el("span", {}, CONSENT_TEXT + " ", el("a", { href: "/privacy.html", target: "_blank", rel: "noopener", text: "Privacy Policy" })));
      const send = el("button", { type: "submit", class: "qp-send", text: "Get my free quote" });
      const note = el("p", { class: "qp-note", role: "status", "aria-live": "polite" });
      f.append(hpWrap,
        el("div", { class: "qp-row" }, field("First name", "first", "text", "given-name"), field("Last name", "last", "text", "family-name")),
        field("Phone", "phone", "tel", "tel", true),
        field("Email", "email", "email", "email", true),
        okLab, send, note);

      f.addEventListener("submit", async (e) => {
        e.preventDefault();
        note.textContent = "";
        note.classList.remove("err");
        const v = (n) => (f.elements[n].value || "").trim();
        const first = v("first"), last = v("last"), phone = v("phone"), email = v("email");
        const digits = phone.replace(/\D/g, "");
        const bad = (msg, n) => { note.textContent = msg; note.classList.add("err"); f.elements[n].focus(); };
        if (digits.length < 10 || digits.length > 11) return bad("Please enter your phone number with area code.", "phone");
        if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return bad("Please enter your email address.", "email");
        if (CONSENT_REQUIRED && !box.checked) return bad("Please tick the box so Chase can call or text you.", "text_ok");
        if (hp.value) { done("Thanks - your request was sent. Chase will follow up soon."); return; } // bots: same answer, nothing sent
        const name = [first, last].filter(Boolean).join(" ");
        const payload = {
          name: name || "-",
          first_name: first || "-",
          last_name: last || "-",
          email,
          phone,
          text_ok: box.checked ? "Yes" : "No",
          consent_text: box.checked ? CONSENT_TEXT : "-",
          form: "quote-popup",
          page: location.pathname,
          _subject: `Chasin Coverage quote popup - ${name || email}`,
          _template: "table",
          _replyto: email,
        };
        send.disabled = true;
        send.textContent = "Sending…";
        note.textContent = "Sending your request…";
        let how = "";
        try { how = await window.ccSendLead(payload); } catch (_) { how = ""; }
        if (how) {
          sent = true;
          ev("quote_popup_sent");
          done(how === "email" ? "Thanks - your request was sent. Chase will follow up soon." : "Saved - Chase will follow up soon.");
        } else {
          send.disabled = false;
          send.textContent = "Get my free quote";
          note.classList.add("err");
          note.textContent = "Could not send right now. Email chase@chasincoverage.com or call 318-880-7508.";
        }
      });
      const done = (msg) => {
        const closeBtn = el("button", { type: "button", class: "qp-go", text: "Close" });
        closeBtn.addEventListener("click", () => close(true));
        f.replaceWith(el("div", { class: "qp-done", role: "status" }, el("p", { text: msg }), closeBtn));
        closeBtn.focus();
      };
      card.append(f);
      return f;
    }

    function build() {
      lastFocus = document.activeElement;
      if (!document.getElementById("qp-css")) document.head.append(el("style", { id: "qp-css" }, css));
      const phone = window.matchMedia("(max-width: 900px)").matches;
      const x = el("button", { type: "button", class: "qp-x", "aria-label": "Close", text: "×" });
      x.addEventListener("click", () => close(true));
      const head = el("div", { class: "qp-head" },
        el("p", { class: "qp-title", id: "qp-title", text: phone ? "Want a free quote?" : "Request a free quote" }),
        el("p", { class: "qp-sub", text: phone ? "Leave your number and Chase will get back to you." : "Leave your number and email, and Chase will get back to you." }));
      const card = el("div", { class: "qp-card" }, x, head);
      if (phone) {
        // step 1: a small bar; the visitor opens the form
        root = el("div", { class: "qp qp-bar", role: "region", "aria-labelledby": "qp-title" }, card);
        const go = el("button", { type: "button", class: "qp-go", text: "Get my free quote" });
        const cta = el("div", { class: "qp-cta" }, go);
        card.append(cta);
        go.addEventListener("click", () => {
          ev("quote_popup_opened");
          cta.remove();
          head.querySelector(".qp-title").textContent = "Request a free quote";
          head.querySelector(".qp-sub").remove();
          const f = form(card);
          f.elements.first.focus({ preventScroll: true });
        });
      } else {
        root = el("div", { class: "qp qp-box", role: "dialog", "aria-modal": "true", "aria-labelledby": "qp-title" }, card);
        card.setAttribute("tabindex", "-1");
        form(card);
        root.addEventListener("mousedown", (e) => { if (e.target === root) close(true); });
      }
      document.addEventListener("keydown", onKey);
      document.body.classList.add("qp-on");
      document.body.append(root);
      if (!phone) card.focus({ preventScroll: true });
    }

    timer = setTimeout(open, SHOW_AFTER_MS);
    window.addEventListener("scroll", onScroll, { passive: true });
  } catch (_) {
    /* storage blocked or an old browser: no popup */
  }
})();
