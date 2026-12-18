// Shared by contact and quote. A saved HQ request is the only success path.
(() => {
  "use strict";
  const HQ = "https://chasin-hq.chasincoverage.workers.dev/api/site/";
  const MAIL = "https://formsubmit.co/ajax/chasincoverage@gmail.com";
  const opts = { cache: "no-store", credentials: "omit", redirect: "error", referrerPolicy: "no-referrer" };
  const refPattern = /^[a-f0-9]{32}$/;
  const issued = new Set();
  const memory = new Map();
  const key = (form) => "cc_pending_v1_" + form;
  const locked = new WeakSet();
  const trace = (event) => window.ccHome?.trace(event);
  const digest = async (value) => Array.from(new Uint8Array(
    await crypto.subtle.digest("SHA-256", new TextEncoder().encode(value))
  ), b => b.toString(16).padStart(2, "0")).join("");

  // A deadline is not a cancellation. A late receipt can still own its single notice.
  function within(promise, ms) {
    let timer;
    return Promise.race([promise, new Promise(resolve => {
      timer = setTimeout(() => resolve(null), ms);
    })]).finally(() => clearTimeout(timer));
  }
  async function post(route, body) {
    const response = await fetch(HQ + route, {
      ...opts, method: "POST", headers: { "Content-Type": "text/plain;charset=UTF-8" },
      body: JSON.stringify(body)
    });
    const data = await response.json().catch(() => null);
    return { status: response.status, data };
  }
  function settings() {
    return within(fetch("/cc-release.json", opts).then(r => r.status === 200 ? r.json() : null)
      .catch(() => null), 3200);
  }

  function read(form) {
    if (memory.has(form)) return memory.get(form);
    try {
      const row = JSON.parse(sessionStorage.getItem(key(form)));
      if (row && /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/.test(row.id) &&
          Number.isInteger(row.rev) && row.rev > 0 && row.rev <= 100 &&
          /^[a-f0-9]{64}$/.test(row.hash)) return row;
    } catch (_) { /* storage unavailable */ }
    return null;
  }
  function write(form, row) {
    memory.set(form, row);
    try {
      if (row) sessionStorage.setItem(key(form), JSON.stringify(row));
      else sessionStorage.removeItem(key(form));
    } catch (_) { /* retain the in-page guard */ }
  }
  async function prepare(payload) {
    const prior = read(payload.form);
    const id = prior ? prior.id : crypto.randomUUID();
    const hash = await digest(id + JSON.stringify(payload));
    const rev = prior ? prior.rev + Number(hash !== prior.hash) : 1;
    if (rev > 100) throw new Error("revision limit");
    const row = { id, hash, rev };
    write(payload.form, row);
    return { ...payload, request_id: id, revision: rev };
  }
  async function notify(saved) {
    const { request_id, revision, receipt } = saved;
    if (issued.has(receipt)) return;
    issued.add(receipt);
    let status = "unknown";
    try {
      // No reply-to, lead fields or page URL. HQ is the single follow-up queue.
      // FormSubmit refuses a post with no Referer ("open this page through a web server"): send the site origin only.
      const notice = await within(fetch(MAIL, {
        ...opts, referrerPolicy: "origin", method: "POST", keepalive: true,
        headers: { "Content-Type": "application/json", Accept: "application/json" },
        body: JSON.stringify({
          _subject: "HQ notice only - " + receipt + " v" + revision,
          message: "Lucy owns review. Check the latest HQ record before action. Ref " + receipt + " v" + revision
        })
      }).then(async r => ({ ok: r.ok, data: await r.json().catch(() => null) })), 20000);
      if (notice?.ok && [true, "true"].includes(notice.data?.success)) status = "accepted";
      else if (notice && (!notice.ok || [false, "false"].includes(notice.data?.success))) status = "failed";
    } catch (_) { /* unknown, never retry mail */ }
    trace("mail_" + status);
    const ack = await within(post("notice", { request_id, revision, receipt, status }), 8000);
    if (ack?.status !== 200 || ack.data?.ok !== true) trace("notice_unknown");
  }
  async function save(body, surface) {
    const { data, status } = await post("receipt", body);
    if (![200, 201].includes(status) || data?.ok !== true || data.saved !== true ||
        data.request_id !== body.request_id || data.revision !== body.revision ||
        typeof data.receipt !== "string" || !refPattern.test(data.receipt) ||
        typeof data.notify !== "boolean") {
      trace(surface + ([400, 409, 429, 503].includes(status) ? "_http_" + status : "_invalid_ack"));
      return null;
    }
    if (data.notify) notify(data).catch(() => trace("notice_unknown"));
    trace(surface + "_ack");
    return data.receipt;
  }

  function retryNote(node, form, detail) {
    node.replaceChildren(document.createTextNode(detail + " "));
    for (const [label, href] of [["Call 318-880-7508", "tel:+13188807508"], ["Email Chase", "mailto:chase@chasincoverage.com"]]) {
      const a = document.createElement("a");
      a.href = href;
      a.textContent = label;
      a.style.textDecoration = "underline";
      node.append(a, " ");
    }
    node.classList.add(form.id === "contact-form" ? "error" : "err");
  }
  function trap(form, note) {
    const hp = form.elements._gotcha;
    if (hp && hp.value === "") return false;
    retryNote(note, form, "We couldn’t verify this request. If your browser filled the extra box, clear it and try again.");
    if (hp) {
      const wrap = hp.closest(".qp-hp");
      if (wrap) {
        wrap.removeAttribute("aria-hidden");
        wrap.classList.remove("qp-hp");
      }
      hp.classList.remove("hp-field");
      hp.removeAttribute("aria-hidden");
      hp.removeAttribute("tabindex");
      if (!hp.labels.length) {
        const label = document.createElement("label");
        label.textContent = "Leave this box empty";
        hp.before(label);
        label.append(hp);
      }
      hp.focus();
    }
    return true;
  }
  function watch(form, surface) {
    form.addEventListener("input", () => trace(surface + "_start"), { once: true });
  }
  async function submit(form, button, note, payload) {
    if (locked.has(form)) return null;
    locked.add(form);
    const surface = payload.form === "contact" ? "contact" : "quote";
    const label = button.textContent;
    const controls = [...form.elements].filter(x => !x.disabled);
    controls.forEach(x => { x.disabled = true; });
    button.textContent = "Saving…";
    note.textContent = "Checking that your request is saved…";
    const failure = "We couldn’t confirm a save. Your details are still here. Try again here or contact Chase directly.";
    try {
      const release = await settings();
      if (release?.delivery !== "on") {
        trace(surface + "_unavailable");
        retryNote(note, form, failure);
        return null;
      }
      const body = await prepare(payload);
      const browser = window.ccHome?.browser();
      if (browser) body.browser_id = browser;
      trace(surface + "_save");
      const receipt = await within(save(body, surface), 15000);
      if (receipt) {
        write(payload.form, null);
        try { localStorage.setItem("cc_qp_done", "1"); } catch (_) {}
        trace(surface + "_receipt");
        return receipt;
      }
    } catch (_) { /* no verified save */ }
    finally {
      controls.forEach(x => { x.disabled = false; });
      button.textContent = label;
      locked.delete(form);
    }
    trace(surface + "_unknown");
    retryNote(note, form, failure);
    return null;
  }
  window.ccLead = { submit, trap, watch, trace, post, within, settings, digest,
    pending: (form) => !!read(form), busy: (form) => locked.has(form) };
})();
try { window.ccStartHome?.(window.ccLead); } catch (_) { /* ordinary links stay available */ }

(() => {
  const year = document.getElementById("year");
  if (year) year.textContent = String(new Date().getFullYear());

  // Sticky header shadow + mobile menu offset under tall header
  const header = document.querySelector(".site-header");
  const nav = document.getElementById("site-nav");
  const setHeaderOffset = () => {
    if (!header) return;
    const h = header.offsetHeight || 130;
    document.documentElement.style.setProperty("--header-offset", `${h}px`);
  };
  const stickyCta = document.getElementById("sticky-cta");
  // the home page's hero, or the town / blog page's; the bar steps aside again at the page's own booking block
  const heroEl = document.querySelector(".hero, .town-hero, .blog-hero");
  const contactEl = document.getElementById("contact") || document.querySelector(".town-cta-band, .blog-cta-band");
  const updateStickyCta = () => {
    if (!stickyCta || !heroEl) return;
    // Desktop: always hidden (CSS also display:none above 900px)
    if (window.matchMedia("(min-width: 901px)").matches) {
      stickyCta.hidden = true;
      document.body.classList.remove("has-sticky-cta");
      return;
    }
    // Don't fight the open menu
    if (document.body.classList.contains("nav-open")) {
      stickyCta.hidden = true;
      document.body.classList.remove("has-sticky-cta");
      return;
    }
    const heroRect = heroEl.getBoundingClientRect();
    // Show sticky as soon as the hero Book button starts leaving the viewport
    // (earlier than waiting for the whole hero to clear - more Book surface area)
    const heroCta = heroEl.querySelector(".btn-primary");
    let pastPrimary = heroRect.bottom < 80;
    if (heroCta) {
      pastPrimary = heroCta.getBoundingClientRect().bottom < 8;
    }
    // Hide near contact form so sticky bar doesn't cover the primary convert block
    let nearContact = false;
    if (contactEl) {
      const cr = contactEl.getBoundingClientRect();
      nearContact = cr.top < window.innerHeight * 0.72;
    }
    const show = pastPrimary && !nearContact;
    stickyCta.hidden = !show;
    document.body.classList.toggle("has-sticky-cta", show);
  };
  const onScroll = () => {
    if (header) header.classList.toggle("scrolled", window.scrollY > 12);
    updateStickyCta();
  };
  window.addEventListener("scroll", onScroll, { passive: true });
  window.addEventListener("resize", () => {
    setHeaderOffset();
    updateStickyCta();
  }, { passive: true });
  onScroll();
  setHeaderOffset();
  updateStickyCta();
  // Re-measure after fonts/images settle so anchor offset stays accurate
  if (document.fonts && document.fonts.ready) {
    document.fonts.ready.then(() => {
      setHeaderOffset();
      updateStickyCta();
    }).catch(() => {});
  }
  window.addEventListener("load", () => {
    setHeaderOffset();
    updateStickyCta();
  }, { once: true });

  // Mobile nav accessibility
  // Nav lives in the header for desktop layout. On open we move it to <body>
  // so position:fixed covers the real viewport (header sticky/backdrop traps fixed kids).
  const toggle = document.getElementById("nav-toggle");
  const navClose = document.getElementById("nav-close");
  let lastFocus = null;
  const navHomeParent = nav ? nav.parentElement : null;
  const navHomeNext = nav ? nav.nextElementSibling : null;

  const parkNavInHeader = () => {
    if (!nav || !navHomeParent) return;
    if (nav.parentElement === navHomeParent) return;
    if (navHomeNext && navHomeNext.parentElement === navHomeParent) {
      navHomeParent.insertBefore(nav, navHomeNext);
    } else {
      navHomeParent.appendChild(nav);
    }
  };

  const setNavOpen = (open) => {
    if (!nav || !toggle) return;

    if (open) {
      // Portal to body so the drawer is never clipped by the header
      if (nav.parentElement !== document.body) {
        document.body.appendChild(nav);
      }
      nav.classList.add("open");
      nav.setAttribute("data-drawer", "open");
    } else {
      nav.classList.remove("open");
      nav.removeAttribute("data-drawer");
      parkNavInHeader();
    }

    toggle.setAttribute("aria-expanded", open ? "true" : "false");
    toggle.setAttribute("aria-label", open ? "Close menu" : "Open menu");
    document.body.classList.toggle("nav-open", open);
    setHeaderOffset();

    if (open) {
      lastFocus = document.activeElement;
      // Don't fight the sticky bar while the menu is open
      if (stickyCta) stickyCta.hidden = true;
      document.body.classList.remove("has-sticky-cta");
      // Focus Book first - conversion path
      const bookLink = nav.querySelector(".nav-drawer-book");
      if (bookLink) {
        requestAnimationFrame(() => {
          try {
            bookLink.focus({ preventScroll: true });
          } catch (_) {
            bookLink.focus();
          }
        });
      }
    } else if (lastFocus && typeof lastFocus.focus === "function") {
      lastFocus.focus();
      lastFocus = null;
      updateStickyCta();
    } else {
      toggle.focus();
      updateStickyCta();
    }
  };

  if (toggle && nav) {
    if (!toggle.hasAttribute("aria-expanded")) {
      toggle.setAttribute("aria-expanded", "false");
    }

    // stopPropagation so the capture-phase document closer doesn't
    // immediately re-close the drawer on the same tap.
    toggle.addEventListener("click", (e) => {
      e.preventDefault();
      e.stopPropagation();
      setNavOpen(!nav.classList.contains("open"));
    });

    if (navClose) {
      navClose.addEventListener("click", (e) => {
        e.preventDefault();
        e.stopPropagation();
        setNavOpen(false);
      });
    }

    nav.querySelectorAll("a").forEach((a) => {
      a.addEventListener("click", () => setNavOpen(false));
    });

    document.addEventListener("keydown", (e) => {
      if (e.key === "Escape" && nav.classList.contains("open")) {
        e.preventDefault();
        setNavOpen(false);
      }
    });

    // Tap outside drawer (dimmed page) to close - only when open
    document.addEventListener(
      "click",
      (e) => {
        if (!nav.classList.contains("open")) return;
        if (nav.contains(e.target)) return;
        if (toggle.contains(e.target)) return;
        setNavOpen(false);
      },
      true
    );

    // If user rotates to desktop width, force-close and park nav back
    window.addEventListener(
      "resize",
      () => {
        if (window.matchMedia("(min-width: 901px)").matches && nav.classList.contains("open")) {
          setNavOpen(false);
        }
      },
      { passive: true }
    );
  }

  // In-page Book links: scroll to the embedded calendar (stay on site)
  document.querySelectorAll('a[href="#book"]').forEach((a) => {
    a.addEventListener("click", (e) => {
      if (window.ccHome) return;
      const t = document.getElementById("book");
      if (!t) return;
      e.preventDefault();
      if (nav && nav.classList.contains("open")) setNavOpen(false);
      const reduce = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
      const headerH = header ? header.offsetHeight : 120;
      const top = t.getBoundingClientRect().top + window.scrollY - headerH - 8;
      window.scrollTo({ top: Math.max(0, top), behavior: reduce ? "auto" : "smooth" });
      try {
        history.replaceState(null, "", `${location.pathname}${location.search}#book`);
      } catch (_) {
        /* ignore */
      }
    });
  });

  // Home / brand / footer: always scroll to true page top
  // (hash #top on a sticky header often fails to move the page)
  const scrollToPageTop = (e) => {
    if (e) e.preventDefault();
    if (nav && nav.classList.contains("open")) setNavOpen(false);
    const reduce = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    window.scrollTo({ top: 0, left: 0, behavior: reduce ? "auto" : "smooth" });
    try {
      history.replaceState(null, "", `${location.pathname}${location.search}`);
    } catch (_) {
      /* ignore */
    }
  };
  document.querySelectorAll('a[href="#top"]').forEach((a) => {
    a.addEventListener("click", scrollToPageTop);
  });

  // Hero: crossfade clips before they end so nothing hard-loops
  const heroVids = Array.from(document.querySelectorAll(".hero-video"));
  if (heroVids.length) {
    const reduceMotion = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    const FADE_MS = 1600;
    const MAX_SHOW_S = 10.5;
    const TAIL_S = 1.8;
    const MIN_SHOW_S = 3.4;
    const playSafe = (v) => {
      const p = v.play();
      if (p && typeof p.catch === "function") p.catch(() => {});
    };
    heroVids.forEach((v) => {
      v.loop = false;
      v.muted = true;
      v.playsInline = true;
    });
    if (reduceMotion) {
      heroVids.forEach((v, i) => {
        v.pause();
        v.classList.toggle("is-active", i === 0);
      });
    } else {
      let idx = 0;
      let switching = false;
      const goNext = () => {
        if (switching) return;
        switching = true;
        const prev = heroVids[idx];
        idx = (idx + 1) % heroVids.length;
        const next = heroVids[idx];
        try {
          next.currentTime = 0.05;
        } catch (_) {
          /* ignore */
        }
        playSafe(next);
        next.classList.add("is-active");
        prev.classList.remove("is-active");
        window.setTimeout(() => {
          prev.pause();
          try {
            prev.currentTime = 0;
          } catch (_) {
            /* ignore */
          }
          switching = false;
        }, FADE_MS + 120);
      };
      const maybeAdvance = (v) => {
        if (!v.classList.contains("is-active") || switching) return;
        const dur = v.duration;
        if (!Number.isFinite(dur) || dur <= 0) return;
        const shown = v.currentTime;
        const remaining = dur - shown;
        if (shown >= MIN_SHOW_S && (remaining <= TAIL_S || shown >= MAX_SHOW_S)) {
          goNext();
        }
      };
      heroVids.forEach((v) => {
        v.addEventListener("timeupdate", () => maybeAdvance(v));
        v.addEventListener("ended", () => {
          if (v.classList.contains("is-active")) goNext();
        });
      });
      playSafe(heroVids[0]);
      const saveData = !!(navigator.connection && navigator.connection.saveData);
      // v2 perf: warm ONE clip at a time (chain on canplaythrough) instead of
      // eagerly buffering all four — halves eager video bandwidth while
      // keeping crossfades smooth. saveData users: no warming at all.
      let warmIdx = 1;
      const warmNext = () => {
        if (saveData || warmIdx >= heroVids.length) return;
        const v = heroVids[warmIdx++];
        if (v.preload === "auto") return;
        v.preload = "auto";
        try {
          v.load();
        } catch (_) {
          /* ignore */
        }
        v.addEventListener("canplaythrough", warmNext, { once: true });
      };
      const warmRest = () => warmNext();
      const first = heroVids[0];
      if (first.readyState >= 3) {
        warmRest();
      } else {
        first.addEventListener("canplaythrough", warmRest, { once: true });
        window.setTimeout(warmRest, 2500);
      }
    }
  }

  // Scroll reveals
  const reveals = document.querySelectorAll(".reveal");
  if (reveals.length && "IntersectionObserver" in window) {
    const io = new IntersectionObserver(
      (entries) => {
        entries.forEach((entry) => {
          if (entry.isIntersecting) {
            entry.target.classList.add("in");
            io.unobserve(entry.target);
          }
        });
      },
      { rootMargin: "0px 0px -8% 0px", threshold: 0.08 }
    );
    reveals.forEach((el) => io.observe(el));
  } else {
    reveals.forEach((el) => el.classList.add("in"));
  }

  const reduceMotion = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  const finePointer = window.matchMedia("(pointer: fine)").matches;

  // Pixel-based ticker: wrap by group width so the loop never jumps.
  const productTrack = document.getElementById("product-track");
  const productGroup = productTrack && productTrack.querySelector(".product-bar-group");
  if (productTrack && productGroup && !reduceMotion) {
    productTrack.style.animation = "none";
    let x = 0;
    let last = performance.now();
    // v2 perf: skip transform work while the marquee is off-screen
    let marqueeVisible = true;
    if ("IntersectionObserver" in window) {
      marqueeVisible = false;
      new IntersectionObserver((entries) => {
        entries.forEach((entry) => {
          marqueeVisible = entry.isIntersecting;
        });
      }).observe(productTrack);
    }
    const speed = 52;
    const step = (now) => {
      const dt = Math.min(0.05, (now - last) / 1000);
      last = now;
      const w = productGroup.getBoundingClientRect().width;
      if (w > 1 && marqueeVisible) {
        x -= speed * dt;
        while (x <= -w) x += w;
        productTrack.style.transform = `translate3d(${x}px,0,0)`;
      }
      requestAnimationFrame(step);
    };
    requestAnimationFrame(step);
  }

  // Process connecting line
  const processGrid = document.getElementById("process-grid");
  if (processGrid) {
    if (reduceMotion || !("IntersectionObserver" in window)) {
      processGrid.classList.add("is-drawn");
    } else {
      const pio = new IntersectionObserver(
        (entries) => {
          entries.forEach((entry) => {
            if (entry.isIntersecting) {
              processGrid.classList.add("is-drawn");
              pio.unobserve(entry.target);
            }
          });
        },
        { threshold: 0.35 }
      );
      pio.observe(processGrid);
    }
  }

  // Scroll progress under header
  const progress = document.getElementById("scroll-progress");
  const updateProgress = () => {
    if (!progress) return;
    const doc = document.documentElement;
    const max = doc.scrollHeight - window.innerHeight;
    const p = max > 0 ? Math.min(1, window.scrollY / max) : 0;
    progress.style.transform = `scaleX(${p})`;
  };
  window.addEventListener("scroll", updateProgress, { passive: true });
  updateProgress();

  // Cursor glow on the page; a smaller sheen only while over the header
  const glow = document.getElementById("cursor-glow");
  const headerSheen = document.getElementById("header-sheen");
  if (glow && finePointer && !reduceMotion) {
    document.body.classList.add("has-pointer");
    let gx = window.innerWidth / 2;
    let gy = window.innerHeight / 2;
    let tx = gx;
    let ty = gy;
    let on = false;
    let overHeader = false;
    window.addEventListener(
      "pointermove",
      (e) => {
        if (e.pointerType && e.pointerType !== "mouse") return;
        tx = e.clientX;
        ty = e.clientY;
        if (!on) {
          on = true;
          glow.classList.add("is-on");
        }
        const inHeader = !!(header && header.contains(e.target));
        if (inHeader !== overHeader) {
          overHeader = inHeader;
          glow.classList.toggle("over-header", overHeader);
          if (headerSheen) headerSheen.classList.toggle("is-on", overHeader);
        }
        if (overHeader && headerSheen && header) {
          const r = header.getBoundingClientRect();
          headerSheen.style.left = `${e.clientX - r.left}px`;
          headerSheen.style.top = `${e.clientY - r.top}px`;
        }
      },
      { passive: true }
    );
    window.addEventListener("pointerleave", () => {
      on = false;
      overHeader = false;
      glow.classList.remove("is-on", "over-header");
      if (headerSheen) headerSheen.classList.remove("is-on");
    });
    const tickGlow = () => {
      gx += (tx - gx) * 0.12;
      gy += (ty - gy) * 0.12;
      glow.style.left = `${gx}px`;
      glow.style.top = `${gy}px`;
      requestAnimationFrame(tickGlow);
    };
    requestAnimationFrame(tickGlow);
  }

  // Card spotlight follows cursor
  if (finePointer && !reduceMotion) {
    document.querySelectorAll(".js-spot").forEach((card) => {
      card.addEventListener("pointermove", (e) => {
        const r = card.getBoundingClientRect();
        card.style.setProperty("--mx", `${e.clientX - r.left}px`);
        card.style.setProperty("--my", `${e.clientY - r.top}px`);
      });
    });
  }

  // Subtle magnetic pull on primary CTAs
  if (finePointer && !reduceMotion) {
    document.querySelectorAll(".btn-magnetic").forEach((btn) => {
      btn.addEventListener("pointermove", (e) => {
        const r = btn.getBoundingClientRect();
        const x = (e.clientX - r.left - r.width / 2) * 0.18;
        const y = (e.clientY - r.top - r.height / 2) * 0.22;
        btn.style.transform = `translate3d(${x}px, ${y}px, 0)`;
      });
      btn.addEventListener("pointerleave", () => {
        btn.style.transform = "";
      });
    });
  }

  // The HTML button remains disabled until a receipt-aware handler is installed.
  const form = document.getElementById("contact-form");
  const note = document.getElementById("form-note");
  const submitBtn = document.getElementById("contact-submit");
  const lead = window.ccLead;
  if (!form || !note || !submitBtn || !lead) return;
  const legacy = (name) => {
    try { if (typeof window.gtag === "function") window.gtag("event", name); } catch (_) {}
  };
  lead.watch(form, "contact");
  form.addEventListener("submit", async (e) => {
    e.preventDefault();
    if (lead.busy(form)) return;
    lead.trace("contact_attempt");
    note.classList.remove("error");
    if (lead.trap(form, note)) { lead.trace("contact_check"); return; }
    const values = {};
    const limits = { name: 100, email: 200, phone: 40, state: 40, need: 100, message: 1500 };
    for (const [key, max] of Object.entries(limits)) {
      const input = form.elements[key];
      const value = input.value.trim();
      const invalid = key === "email" && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value);
      if ((["name", "email", "state"].includes(key) && !value) || invalid || value.length > max) {
        lead.trace(value.length > max ? "contact_length" : invalid ? "contact_invalid" : "contact_required");
        note.textContent = value.length > max ? "Please shorten this field to " + max + " characters." :
          invalid ? "Please check your email address." : "Name, email and state are required.";
        note.classList.add("error");
        input.focus();
        return;
      }
      values[key] = value;
    }
    const receipt = await lead.submit(form, submitBtn, note, {
      ...values, form: "contact", page: location.pathname, _gotcha: form.elements._gotcha.value,
      text_ok: "Not offered", consent_text: ""
    });
    if (receipt) {
      note.textContent = "Your request was saved. Reference " + receipt + ".";
      form.reset();
      legacy("contact_form_sent");
    } else legacy("contact_form_failed");
  });
  note.style.overflowWrap = "anywhere";
  note.textContent = lead.pending("contact") ? "A previous request is unconfirmed. Re-enter the same details here to check it." : "";
  submitBtn.disabled = false;
})();

/* ============================================================
   V2 UPGRADES — lazy Calendly, persona prefill, 3D tilt.
   Same constraints: no new libraries, reduced-motion respected.
   ============================================================ */
(() => {
  const reduceMotion = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  const finePointer = window.matchMedia("(pointer: fine)").matches;

  // Lazy-load the Calendly calendar as a plain iframe when it scrolls
  // into view (drops the eager widget.js/css entirely).
  const shell = document.getElementById("calendly-shell");
  if (shell && shell.dataset.src) {
    const mount = () => {
      if (shell.querySelector("iframe")) return;
      const iframe = document.createElement("iframe");
      iframe.src = shell.dataset.src;
      iframe.title = "Book a free 15-minute consult (Calendly)";
      iframe.loading = "lazy";
      iframe.allow = "camera; microphone; fullscreen";
      iframe.addEventListener("load", () => {
        iframe.classList.add("is-loaded");
        document.dispatchEvent(new Event("cc-frame-loaded"));
      });
      shell.appendChild(iframe);
    };
    if (reduceMotion || !("IntersectionObserver" in window)) {
      mount();
    } else {
      const io = new IntersectionObserver(
        (entries) => {
          entries.forEach((entry) => {
            if (entry.isIntersecting) {
              mount();
              io.disconnect();
            }
          });
        },
        { rootMargin: "300px 0px", threshold: 0 }
      );
      io.observe(shell);
    }
  }

  // Persona cards prefill the "What do you need?" select before the
  // existing #book smooth-scroll handler runs.
  const needSelect = document.getElementById("need");
  document.querySelectorAll("a[data-need]").forEach((card) => {
    card.addEventListener("click", () => {
      if (!needSelect || !card.dataset.need) return;
      const match = Array.from(needSelect.options).find(
        (o) => o.value === card.dataset.need || o.textContent.trim() === card.dataset.need
      );
      if (match) needSelect.value = match.value;
    });
  });

  // Subtle pointer-tracking 3D tilt on marked cards (desktop only).
  if (finePointer && !reduceMotion) {
    document.querySelectorAll("[data-tilt]").forEach((el) => {
      const MAX = 5;
      el.addEventListener("pointermove", (e) => {
        const r = el.getBoundingClientRect();
        const px = (e.clientX - r.left) / r.width - 0.5;
        const py = (e.clientY - r.top) / r.height - 0.5;
        el.style.setProperty("--ry", `${(px * MAX * 2).toFixed(2)}deg`);
        el.style.setProperty("--rx", `${(-py * MAX * 2).toFixed(2)}deg`);
      });
      el.addEventListener("pointerleave", () => {
        el.style.setProperty("--rx", "0deg");
        el.style.setProperty("--ry", "0deg");
      });
    });
  }
})();

/* v2: keep the marquee full-bleed on ANY screen — dynamically clone
   groups until the track always covers viewport width + one spare group.
   Runs for motion and reduced-motion visitors alike, re-fills on resize
   and after fonts load. */
(() => {
  const track = document.getElementById("product-track");
  const group = track && track.querySelector(".product-bar-group");
  if (!track || !group) return;
  const fill = () => {
    const gw = group.getBoundingClientRect().width;
    if (gw < 1) return;
    const need = Math.ceil(window.innerWidth / gw) + 1;
    let count = track.querySelectorAll(".product-bar-group").length;
    while (count < need) {
      const clone = group.cloneNode(true);
      clone.setAttribute("aria-hidden", "true");
      track.appendChild(clone);
      count++;
    }
  };
  fill();
  let t;
  window.addEventListener("resize", () => { clearTimeout(t); t = setTimeout(fill, 120); }, { passive: true });
  if (document.fonts && document.fonts.ready) {
    document.fonts.ready.then(fill).catch(() => {});
  }
})();

/* Quote popup (Chase, 12-02): every page that loads script.js; privacy, terms and /hi/ don't. */
(() => {
  try {
    if (document.querySelector('script[src*="quote-popup.js"]')) return;
    const s = document.createElement("script");
    s.src = "/quote-popup.js?v=20261215r1";
    s.defer = true;
    document.head.appendChild(s);
  } catch (_) {
    /* ignore */
  }
})();

/* Load tap-events.js on pages that include script.js without a direct tag (e.g. blog pages). */
(() => {
  try {
    if (
      window.__ccTapEventsBound ||
      document.querySelector('script[src*="tap-events.js"]')
    ) {
      return;
    }
    const s = document.createElement("script");
    s.src = "/tap-events.js?v=20261123v1";
    s.defer = true;
    document.head.appendChild(s);
  } catch (_) {
    /* ignore */
  }
})();
