// Home only. Arm and reporting labels are never supplied by a URL.
(() => {
  "use strict";
  // Keep an old cached shared loader from attaching the legacy prompt to new HTML.
  window.__ccQuotePopup = true;
  window.ccStartHome = (lead) => {
    window.__ccQuotePopup = false;
    if (!lead || window.ccHome) return;
    const storageKey = "cc_home_14_v1";
    const uuid = /^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/;
    const ct = new Intl.DateTimeFormat("en-US", {
      timeZone: "America/Chicago", year: "numeric", month: "2-digit", day: "2-digit",
      hour: "2-digit", minute: "2-digit", second: "2-digit", hourCycle: "h23"
    });
    const wall = ms => {
      const fields = {};
      for (const part of ct.formatToParts(ms)) fields[part.type] = Number(part.value);
      return Date.UTC(fields.year, fields.month - 1, fields.day, fields.hour, fields.minute, fields.second, ms % 1000);
    };
    const day = 86400000;
    const validPeriod = (start, end) =>
      Number.isFinite(start) && Number.isFinite(end) && wall(end) - wall(start) === 14 * day;
    const originAllowed = () => location.protocol === "https:" &&
      /^(www\.)?chasincoverage\.com$/.test(location.hostname) && location.pathname === "/";
    function marked() {
      try {
        const search = new URLSearchParams(location.search);
        return !!window.ccTeam || window.top !== window || navigator.webdriver ||
          localStorage.getItem("cc_team") === "1" || /^(?:#(?:preview|test|debug)\b)/i.test(location.hash) ||
          [...search].some(([k, v]) =>
            /^(?:(?:cc_|gtm_)?(?:team|test|staff|preview|debug|internal|qa|demo|dev|variant|arm)|debug_mode|gtm_debug|_gl_preview)(?:$|_)/i.test(k) ||
            (/^(utm_source|utm_medium|utm_campaign|source|ref)$/i.test(k) && /^(openbot|preview|internal|staff|test|qa)$/i.test(v)));
      } catch (_) { return true; }
    }
    // current: the arm shown now. tail: after the normal end only, the id alone, so a save or booking claim within
    // 24 hours of assignment still counts for its arm. Nothing is shown from a tail and nobody new is assigned.
    // ended: this page has passed the normal end once, so it never shows C again, whatever the local clock says.
    let current = null, tail = null, ended = false, expiry, check, shown = false;
    const read = () => {
      try { return JSON.parse(localStorage.getItem(storageKey)); } catch (_) { return null; }
    };
    const clockOf = r => Math.max(r.clock + performance.now() - r.tick, r.clock + Date.now() - r.localTime);
    const now = () => current ? clockOf(current) : Date.now();
    function stop() {
      clearTimeout(expiry);
      clearTimeout(check);
      tail = null;
      const wasActive = !!current;
      current = null;
      if (wasActive) document.dispatchEvent(new Event("cc-original"));
    }
    // Normal end of the 14 days (only reached with an arm set): C goes, the id stays until 24 hours after this
    // browser's assignment. attributed() holds the one 24-hour check.
    function end() {
      const row = current;
      stop();
      ended = true;
      tail = { ...row, limit: row.assigned + day };
      if (attributed()) heartbeat();
    }
    function active() {
      if (current && (marked() || !originAllowed() || read()?.id !== current.id)) stop();
      else if (current && now() >= current.until) end();
      return current;
    }
    function attributed() {
      const a = active();
      if (a) return a.id;
      if (tail && (clockOf(tail) >= tail.limit || marked() || !originAllowed() || read()?.id !== tail.id)) stop();
      return tail?.id;
    }
    function send(event) {
      try { if (typeof window.gtag === "function") window.gtag("event", event); } catch (_) {}
    }
    function trace(stage) {
      if (!originAllowed() || marked() || !/^[a-z_0-9]{1,29}$/.test(stage)) return;
      send("cc_" + (active()?.arm || "base") + "_" + stage);
    }
    function validGate(g) {
      return g?.delivery === "on" && g.split === true &&
        validPeriod(Date.parse(g.starts_at), Date.parse(g.ends_at));
    }
    function eligible() {
      return originAllowed() && !marked() && !!navigator.locks?.request && !!window.crypto?.randomUUID;
    }
    function armClock(row, clock) {
      current = { ...row, clock, localTime: Date.now(), tick: performance.now() };
      clearTimeout(expiry);
      expiry = setTimeout(end, Math.max(0, row.until - clock));
      heartbeat();
    }
    // Only called with an arm or a tail set.
    function heartbeat() {
      clearTimeout(check);
      if (document.hidden) return;
      check = setTimeout(refresh, 60000);
    }
    // A tail ends at the next check on the kill switch or new dates in the release file (an early safety stop).
    async function tailRefresh() {
      const t = tail;
      try {
        const gate = await lead.settings();
        if (!validGate(gate) || Date.parse(gate.starts_at) !== t.since || Date.parse(gate.ends_at) !== t.until) return stop();
        if (attributed()) heartbeat();
      } catch (_) { stop(); }
    }
    async function refresh() {
      const prev = active();
      if (document.hidden) return;
      if (!prev) return tail ? tailRefresh() : undefined;
      try {
        const gate = await lead.settings();
        if (prev !== current) return;
        if (!validGate(gate) || Date.parse(gate.starts_at) !== prev.since ||
            Date.parse(gate.ends_at) !== prev.until) return stop();
        if (shown) {
          const ok = await confirmArm(gate, prev, false);
          if (!ok && prev === current) stop();
        } else heartbeat();
      } catch (_) { if (prev === current) stop(); }
    }
    async function confirmArm(gate, prior, first) {
      const sentAt = performance.now();
      const result = await lead.within(lead.post("assign", { browser_id: prior.id, page: "/" }), 4000);
      const data = result?.data;
      const since = Date.parse(data?.starts_at), until = Date.parse(data?.ends_at);
      if (result?.status !== 200 || data?.ok !== true || data.active !== true ||
          data.browser_id !== prior.id || !["control", "c"].includes(data.arm) ||
          (prior.arm && prior.arm !== data.arm) || !/^[a-f0-9]{32}$/.test(data.booking_ref) ||
          !eligible() || read()?.id !== prior.id || (!first && current !== prior) || Date.now() >= until) return false;
      const assigned = Date.parse(data.assigned_at), server = Date.parse(data.server_time);
      const clock = server + (performance.now() - sentAt);
      if (since !== Date.parse(gate.starts_at) || until !== Date.parse(gate.ends_at) ||
          !(since <= assigned && assigned <= server && clock < until) ||
          (prior.assigned && prior.assigned !== assigned)) return false;
      const row = { id: prior.id, arm: data.arm, since, until, assigned };
      localStorage.setItem(storageKey, JSON.stringify(row));
      if (read()?.arm !== data.arm || read()?.id !== prior.id) return false;
      armClock(row, clock);
      if (!prior.arm && first) trace("assigned");
      return true;
    }
    // Called only under the popup lock. HQ counts the browser before any render attempt.
    async function assign(stillEligible) {
      if (!eligible()) { trace("unassignable"); return; }
      // After the end: keep the tail, ask HQ for nothing, show the original. attributed() runs first, so an arm
      // restored after the end becomes its tail here even if nothing has read it yet.
      if (attributed() && !current) return;
      try {
        const gate = await lead.settings();
        if (!validGate(gate)) return stop();
        if (!eligible() || !stillEligible()) return;
        let row = read();
        if (!row || !uuid.test(row.id)) {
          row = { id: crypto.randomUUID() };
          localStorage.setItem(storageKey, JSON.stringify(row));
          if (read()?.id !== row.id) throw new Error();
        }
        if (await confirmArm(gate, row, true)) return;
      } catch (_) { /* fall through */ }
      stop();
      trace("unassignable");
    }
    // Recover a prior receipt for returning visits. Never enroll on a page view.
    async function restore() {
      const row = read();
      if (!eligible() || !row || !uuid.test(row.id) || !["control", "c"].includes(row.arm) ||
          !validPeriod(row.since, row.until) || !(row.since <= row.assigned && row.assigned < row.until) ||
          Date.now() < row.since || Date.now() >= Math.max(row.until, row.assigned + day)) return;
      const gate = await lead.settings();
      if (current || ended || !eligible() || !validGate(gate) || row.since !== Date.parse(gate.starts_at) ||
          row.until !== Date.parse(gate.ends_at) || read()?.id !== row.id) return;
      // Only a receipt cached after a validated HQ response can reach this branch. A reload after the normal end:
      // every reader goes through active(), whose first check turns the arm into the id alone (end()), never C.
      armClock(row, Date.now());
    }
    document.addEventListener("visibilitychange", refresh);
    window.addEventListener("pageshow", e => { if (e.persisted) refresh(); });
    window.addEventListener("storage", e => {
      if (e.key === storageKey || e.key === "cc_team" || !e.key) {
        if (!active()) restore().catch(stop);
      }
    });
    window.ccHome = {
      assign, trace, active, browser: attributed,
      visible: value => { shown = value; },
      run: fn => navigator.locks?.request ? navigator.locks.request("cc_quote_gate_v1", fn) : fn()
    };
    restore().catch(stop);

    // No link decoration. Only a server-side reconciliation can confirm a calendar booking.
    const shell = document.getElementById("calendly-shell");
    if (!shell) return;
    window.__ccTapEventsBound = true;
    let ready = false, visible = false, selected = false, last = "";
    const signals = new Set();
    function legacy(name, stage) { send(name); trace(stage); }
    function suppress() {
      try { localStorage.setItem("cc_qp_done", "1"); } catch (_) {}
      document.dispatchEvent(new Event("cc-booking"));
    }
    // Layout position, not the drawn one: #book fades in with a 22px slide, which a drawn position would include.
    function place(target) {
      const offset = document.querySelector(".site-header")?.offsetHeight || 120;
      let top = 0;
      for (let n = target; n && typeof n.offsetTop === "number"; n = n.offsetParent) top += n.offsetTop;
      if (!top) top = target.getBoundingClientRect().top + scrollY;
      return Math.max(0, top - offset - 8);
    }
    // Content above #book can still move while the smooth scroll runs, and #book slides in when it appears. Once the
    // scroll has ended and the slide-in is over, correct the remaining drift once, instantly (html has
    // scroll-behavior: smooth, so "auto" would start a second animated scroll). The visitor's own input cancels it.
    function settle(target, from) {
      let over = false, last = NaN;
      const inputs = ["wheel", "touchstart", "keydown", "pointerdown"];
      const quit = () => { over = true; inputs.forEach(n => removeEventListener(n, quit, true)); removeEventListener("scrollend", ended); removeEventListener("pagehide", quit); };
      const correct = () => {
        if (over) return;
        quit();
        const now = place(target);
        if (Math.abs(now - scrollY) > 2) window.scrollTo({ top: now, behavior: "instant" });
      };
      const afterSlide = () => {
        if (over) return;
        const anims = target.getAnimations ? target.getAnimations().filter(a => a.playState === "running") : [];
        if (!anims.length) return correct();
        Promise.race([Promise.all(anims.map(a => a.finished.catch(() => {}))), new Promise(r => setTimeout(r, 1000))]).then(correct);
      };
      let fired = false;
      const ended = () => { if (!fired && !over) { fired = true; afterSlide(); } };
      inputs.forEach(n => addEventListener(n, quit, { capture: true, passive: true }));
      addEventListener("pagehide", quit);
      addEventListener("scrollend", ended);
      // where scrollend is missing: once the scroll has started, the position has not moved for 100 ms, or 3 s at
      // most. Counted in time, not frames: on a fast screen (120 to 240 Hz) 180 frames can pass before a long smooth
      // scroll ends.
      const began = performance.now();
      let movedAt = began;
      const poll = () => {
        if (over || fired) return;
        const t = performance.now();
        if (scrollY !== last) { last = scrollY; movedAt = t; }
        if ((last !== from && t - movedAt >= 100) || t - began > 3000) return ended();
        requestAnimationFrame(poll);
      };
      requestAnimationFrame(poll);
    }
    function jump() {
      const target = document.getElementById("book");
      if (!target) { trace("book_missing"); return; }
      target.tabIndex = -1;
      target.focus({ preventScroll: true });
      const smooth = !matchMedia("(prefers-reduced-motion: reduce)").matches;
      const want = place(target);
      const instant = !smooth, from = scrollY;
      window.scrollTo({ top: want, behavior: instant ? "instant" : "smooth" });
      settle(target, from);
      try { history.replaceState(null, "", location.pathname + location.search + "#book"); } catch (_) {}
    }
    function arrival() {
      if (location.hash !== "#book") return;
      trace("book_arrival");
      suppress();
      requestAnimationFrame(jump);
    }
    arrival();
    window.addEventListener("hashchange", arrival);
    let boundBrowser;
    function observeClick(e) {
      const a = e.target.closest?.("a[href]");
      if (!a || (e.type === "auxclick" && e.button !== 1)) return;
      const h = a.getAttribute("href").trim().toLowerCase();
      const route = a.closest(".qp-routes");
      if (h.startsWith("tel:")) {
        legacy("phone_tap", route ? "route_call" : "phone_tap");
        if (route) document.dispatchEvent(new Event("cc-route-exit"));
      } else if (h.startsWith("mailto:")) legacy("email_tap", "email_tap");
      else if (h === "#book" || h === "https://calendly.com/chasincoverage/15-minute-meeting") {
        const internal = h === "#book";
        legacy("booking_link_tap", internal ? "book_jump" : "book_direct");
        if (route) trace("route_time");
        suppress();
        if (internal && e.type === "click" && !e.ctrlKey && !e.metaKey && !e.altKey && !e.shiftKey) {
          e.preventDefault();
          requestAnimationFrame(jump);
        }
      }
    }
    document.addEventListener("click", observeClick, true);
    document.addEventListener("auxclick", observeClick, true);
    function checkVisible() {
      if (visible || document.hidden) return;
      const f = shell.querySelector("iframe");
      if (!f || !f.classList.contains("is-loaded")) return;
      const r = f.getBoundingClientRect();
      const top = document.querySelector(".site-header")?.getBoundingClientRect().bottom || 0;
      if (r.width && r.height && r.right > 0 && r.left < innerWidth &&
          Math.min(innerHeight, r.bottom) - Math.max(top, r.top) >= 40 &&
          !document.querySelector(".qp-box") && getComputedStyle(f).visibility !== "hidden") {
        visible = true;
        trace("book_visible");
      }
    }
    if ("IntersectionObserver" in window) {
      new IntersectionObserver(checkVisible, { threshold: [0, 0.1, 0.5] }).observe(shell);
    }
    addEventListener("scroll", checkVisible, { passive: true });
    addEventListener("resize", checkVisible);
    document.addEventListener("visibilitychange", checkVisible);
    shell.addEventListener("load", checkVisible, true);
    document.addEventListener("cc-frame-loaded", checkVisible);
    document.addEventListener("cc-prompt-closed", checkVisible);
    async function claim(browser_id, value) {
      const invitee_hash = await lead.digest(value);
      const ack = await lead.within(lead.post("booking-match", { browser_id, invitee_hash }), 8000);
      if (ack?.status !== 200 || ack.data?.ok !== true || ack.data.verified !== false) throw new Error();
      trace("book_claim");
    }
    // Calendly booking message -> invitee id (lowercase) or null. Only https://api.calendly.com: the documented event URL
    // and the two invitee shapes (with or without /api/v2/), whole string matched, same event id in both.
    function calendlyInvitee(data) {
      const ev = data && data.payload && data.payload.event && data.payload.event.uri;
      const inv = data && data.payload && data.payload.invitee && data.payload.invitee.uri;
      if (typeof ev !== "string" || typeof inv !== "string") return null;
      const e = /^https:\/\/api\.calendly\.com\/scheduled_events\/([A-Za-z0-9-]+)$/.exec(ev);
      const i = /^https:\/\/api\.calendly\.com\/(?:api\/v2\/)?scheduled_events\/([A-Za-z0-9-]+)\/invitees\/([A-Za-z0-9-]+)$/.exec(inv);
      if (!e || !i || e[1] !== i[1]) return null;
      const E = e[1].toLowerCase(), I = i[2].toLowerCase();
      return uuid.test(E) && uuid.test(I) ? I : null;
    }
    window.addEventListener("message", e => {
      if (e.origin !== "https://calendly.com" || !e.source ||
          e.source !== shell.querySelector("iframe")?.contentWindow) return;
      const data = e.data;
      if (data?.event === "calendly.event_type_viewed" && !ready) {
        ready = true;
        trace("book_ready");
        checkVisible();
      } else if (data?.event === "calendly.date_and_time_selected") {
        suppress();
        boundBrowser = window.ccHome.browser();
        selected = true;
        legacy("booking_time_selected", "book_selected");
      } else if (data?.event === "calendly.event_scheduled") {
        const value = calendlyInvitee(data);
        if (!value) { trace("book_unmatched"); return; }
        if (signals.has(value)) return;
        signals.add(value);
        suppress();
        legacy("booking_scheduled", "book_signal");
        const id = selected ? boundBrowser : window.ccHome.browser();
        if (id && !marked() && originAllowed())
          claim(id, value).catch(() => trace("book_unmatched"));
        else trace("book_unmatched");
      }
    });
  };
})();
