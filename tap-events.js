(() => {
  try {
    if (window.__ccTapEventsBound) return;
    window.__ccTapEventsBound = true;

    const sendEvent = (name) => {
      try {
        if (typeof window.gtag === "function") {
          window.gtag("event", name);
        }
      } catch (_) {
        /* ignore */
      }
    };

    // Booking box: on pages without the built-in calendar (town pages, blog, /hi/) a tap on a Book link opens the
    // same Calendly calendar over the page, so picked times and bookings get counted too. The plain link still
    // works: new-tab clicks (ctrl/cmd/shift/middle) and browsers without <dialog> simply follow it.
    let box = null;
    const canBox =
      typeof HTMLDialogElement === "function" &&
      "showModal" in HTMLDialogElement.prototype &&
      !document.getElementById("calendly-shell");
    const openBox = (href) => {
      if (!box) {
        const css = document.createElement("style");
        css.textContent =
          "html.cc-book-open{overflow:hidden}" +
          ".cc-book{padding:0;border:0;border-radius:14px;max-width:none;max-height:none;width:min(720px,calc(100vw - 16px));" +
          "height:calc(100vh - 16px);height:min(760px,calc(100dvh - 16px));background:#f3f6fb;color:#0f1c2e;box-shadow:0 20px 60px rgba(0,0,0,.35)}" +
          ".cc-book::backdrop{background:rgba(10,20,40,.6)}" +
          ".cc-book-in{position:relative;display:flex;flex-direction:column;height:100%}" +
          ".cc-book-x{position:absolute;top:6px;right:6px;z-index:2;width:44px;height:44px;padding:0;border:0;border-radius:50%;" +
          "background:#fff;color:#0f1c2e;font:28px/1 system-ui,sans-serif;cursor:pointer;box-shadow:0 1px 4px rgba(0,0,0,.25)}" +
          ".cc-book-alt{margin:0;padding:14px 58px 8px 16px;font:14px/1.4 system-ui,sans-serif}" +
          ".cc-book-alt a{color:#1a6fd4}" +
          ".cc-book-frame{position:relative;flex:1;min-height:0}" +
          ".cc-book-frame span{position:absolute;inset:0;display:grid;place-items:center;font:15px system-ui,sans-serif;color:#5b6475}" +
          ".cc-book-frame iframe{position:relative;display:block;width:100%;height:100%;border:0}";
        document.head.appendChild(css);
        box = document.createElement("dialog");
        box.className = "cc-book";
        box.setAttribute("aria-label", "Book a free 15-minute consult");
        box.innerHTML =
          '<div class="cc-book-in"><button type="button" class="cc-book-x" aria-label="Close">&times;</button>' +
          '<p class="cc-book-alt">If a time won\u2019t confirm on this page, <a target="_blank" rel="noopener noreferrer">open booking in a new tab</a>.</p>' +
          '<div class="cc-book-frame"><span>Loading booking calendar\u2026</span></div></div>';
        box.querySelector(".cc-book-x").addEventListener("click", () => box.close());
        box.addEventListener("click", (ev) => { if (ev.target === box) box.close(); }); // a tap outside the calendar
        box.addEventListener("close", () => document.documentElement.classList.remove("cc-book-open"));
        document.body.appendChild(box);
      }
      const src = new URL(href);
      // same look as the calendar on the home page; embed_domain/embed_type make Calendly report picks and bookings
      const params = { hide_event_type_details: "1", background_color: "f3f6fb", text_color: "0f1c2e", primary_color: "1a6fd4",
        embed_domain: location.host, embed_type: "Inline" };
      for (const k in params) src.searchParams.set(k, params[k]);
      box.querySelector(".cc-book-alt a").href = href;
      const frame = box.querySelector(".cc-book-frame");
      let iframe = frame.querySelector("iframe");
      if (!iframe || iframe.getAttribute("src") !== src.href) {
        if (iframe) iframe.remove();
        iframe = document.createElement("iframe");
        iframe.title = "Book a free 15-minute consult (Calendly)";
        iframe.allow = "camera; microphone; fullscreen";
        iframe.src = src.href;
        frame.appendChild(iframe);
      }
      document.documentElement.classList.add("cc-book-open");
      box.showModal();
    };

    const onClick = (e) => {
      try {
        const target = e && e.target;
        const el =
          target && target.nodeType === 1
            ? target
            : target && target.parentElement;
        const link =
          el && typeof el.closest === "function" ? el.closest("a[href]") : null;
        if (!link) return;

        const rawHref = (link.getAttribute("href") || "").trim().toLowerCase();
        if (!rawHref) return;

        if (rawHref.startsWith("tel:")) {
          sendEvent("phone_tap");
        } else if (rawHref.startsWith("mailto:")) {
          sendEvent("email_tap");
        } else if (rawHref.startsWith("https://calendly.com/chasincoverage")) {
          if (box && box.contains(link)) return; // the box's own new-tab link: already counted when Book was tapped
          sendEvent("booking_link_tap");
          if (canBox && !e.defaultPrevented && e.button === 0 && !e.ctrlKey && !e.metaKey && !e.shiftKey && !e.altKey) {
            e.preventDefault();
            openBox(link.href);
          }
        }
      } catch (_) {
        /* ignore */
      }
    };

    const onMessage = (e) => {
      try {
        if (!e || e.origin !== "https://calendly.com") return;
        const data = e.data;
        if (!data || typeof data !== "object") return;
        if (data.event === "calendly.date_and_time_selected") {
          sendEvent("booking_time_selected");
        } else if (data.event === "calendly.event_scheduled") {
          sendEvent("booking_scheduled");
        }
      } catch (_) {
        /* ignore */
      }
    };

    document.addEventListener("click", onClick, true);
    window.addEventListener("message", onMessage);
  } catch (_) {
    /* ignore */
  }
})();
