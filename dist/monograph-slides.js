/* Monograph UI (Slides Progressive Controller) — generated from js/slides.js. Do not edit dist/ directly. */

// Optional progressive controller for Monograph UI Slides.
// Safe under strict CSP (external script) and local file:// offline HTML decks.
(() => {
  const root = document.documentElement;
  const deck = document.querySelector('[data-slides-deck="true"]');
  if (!deck) return;

  const slides = Array.from(deck.querySelectorAll(".slide-frame"));
  const prevBtn = deck.querySelector("[data-slide-prev]");
  const nextBtn = deck.querySelector("[data-slide-next]");
  const counterEl = deck.querySelector("[data-slide-counter]");
  const presentBtn = deck.querySelector("[data-slide-present]");
  const printBtn = deck.querySelector("[data-slide-print]");
  const themeBtn = deck.querySelector("[data-slide-theme]");
  let currentIdx = 0;

  function clampIdx(i) {
    return Math.max(0, Math.min(slides.length - 1, i));
  }

  function updateDeckUI(idx, shouldScroll, updateHash = true) {
    currentIdx = clampIdx(idx);
    slides.forEach((el, i) => {
      el.classList.toggle("is-active", i === currentIdx);
    });
    if (counterEl) {
      counterEl.textContent = `${currentIdx + 1} / ${slides.length}`;
    }
    if (prevBtn) prevBtn.disabled = currentIdx === 0;
    if (nextBtn) nextBtn.disabled = currentIdx === slides.length - 1;
    if (updateHash) {
      try {
        const targetHash = `#slide-${currentIdx + 1}`;
        if (window.location.hash !== targetHash) {
          window.history.replaceState(null, "", targetHash);
        }
      } catch {}
    }
    if (shouldScroll && !deck.classList.contains("is-presenting") && slides[currentIdx]) {
      slides[currentIdx].scrollIntoView({ behavior: "smooth", block: "start" });
    }
  }

  function setPresenting(on) {
    const active = Boolean(on);
    deck.classList.toggle("is-presenting", active);
    if (presentBtn) {
      presentBtn.setAttribute("aria-pressed", active ? "true" : "false");
      presentBtn.textContent = active ? "Exit" : "Present";
    }
    updateDeckUI(currentIdx, false, Boolean(hashMatch));
  }

  function applyTheme(mode) {
    if (mode === "dark" || mode === "auto") {
      root.setAttribute("data-theme", mode);
    } else {
      root.removeAttribute("data-theme");
    }
    if (themeBtn) {
      const label = mode === "dark" ? "Theme: Dark" : mode === "auto" ? "Theme: Auto" : "Theme: Light";
      themeBtn.textContent = label;
      themeBtn.setAttribute("aria-label", `Switch color theme (current: ${mode})`);
    }
  }

  if (themeBtn) {
    let themeMode = root.getAttribute("data-theme") || "light";
    try {
      const saved = window.localStorage.getItem("monograph-ui-slides-theme");
      if (saved === "light" || saved === "dark" || saved === "auto") {
        themeMode = saved;
      }
    } catch {}
    applyTheme(themeMode);

    themeBtn.addEventListener("click", () => {
      const order = ["light", "dark", "auto"];
      themeMode = order[(order.indexOf(themeMode) + 1) % order.length];
      try {
        window.localStorage.setItem("monograph-ui-slides-theme", themeMode);
      } catch {}
      applyTheme(themeMode);
    });
  }

  const hashMatch = /^#slide-(\d+)$/.exec(window.location.hash || "");
  if (hashMatch) {
    const parsed = Number.parseInt(hashMatch[1], 10);
    if (!Number.isNaN(parsed) && parsed >= 1 && parsed <= slides.length) {
      currentIdx = parsed - 1;
    }
  }
  updateDeckUI(currentIdx, false, Boolean(hashMatch));

  if (prevBtn) {
    prevBtn.addEventListener("click", () => updateDeckUI(currentIdx - 1, true));
  }
  if (nextBtn) {
    nextBtn.addEventListener("click", () => updateDeckUI(currentIdx + 1, true));
  }
  if (presentBtn) {
    presentBtn.addEventListener("click", () => setPresenting(!deck.classList.contains("is-presenting")));
  }
  if (printBtn) {
    printBtn.addEventListener("click", () => window.print());
  }

  if ("IntersectionObserver" in window && slides.length > 0) {
    const observer = new IntersectionObserver(
      (entries) => {
        if (deck.classList.contains("is-presenting")) return;
        for (const entry of entries) {
          if (entry.isIntersecting && entry.intersectionRatio >= 0.55) {
            const idxAttr = Number.parseInt(entry.target.getAttribute("data-slide-index") || "", 10);
            if (!Number.isNaN(idxAttr) && idxAttr - 1 !== currentIdx) {
              updateDeckUI(idxAttr - 1, false);
            }
          }
        }
      },
      { threshold: [0.55] }
    );
    for (const el of slides) {
      observer.observe(el);
    }
  }

  document.addEventListener("keydown", (ev) => {
    const target = ev.target;
    const tag = target?.tagName ? target.tagName.toLowerCase() : "";
    if (tag === "input" || tag === "textarea" || tag === "select" || target?.isContentEditable) {
      return;
    }
    if (ev.metaKey || ev.ctrlKey || ev.altKey) return;

    if (ev.key === "ArrowRight" || ev.key === "PageDown" || (ev.key === " " && deck.classList.contains("is-presenting"))) {
      ev.preventDefault();
      updateDeckUI(currentIdx + 1, true);
    } else if (ev.key === "ArrowLeft" || ev.key === "PageUp") {
      ev.preventDefault();
      updateDeckUI(currentIdx - 1, true);
    } else if (ev.key === "Home") {
      ev.preventDefault();
      updateDeckUI(0, true);
    } else if (ev.key === "End") {
      ev.preventDefault();
      updateDeckUI(slides.length - 1, true);
    } else if (ev.key === "p" || ev.key === "P" || ev.key === "f" || ev.key === "F") {
      ev.preventDefault();
      setPresenting(!deck.classList.contains("is-presenting"));
    } else if (ev.key === "Escape" && deck.classList.contains("is-presenting")) {
      ev.preventDefault();
      setPresenting(false);
    }
  });
})();
