// ==UserScript==
// @name         Facebook Ad Library - auto-hide header on scroll
// @namespace    https://www.facebook.com/ads/library/
// @version      1.3
// @description  Hide the sticky Meta header + search bar when scrolling down, show it again when scrolling up
// @match        https://www.facebook.com/ads/library*
// @grant        none
// @run-at       document-idle
// ==/UserScript==

(function () {
  'use strict';

  const THRESHOLD = 8; // px of scroll before toggling, avoids jitter
  const TOP_ZONE = 80; // always show header when this close to the top

  // Text that lives inside the sticky header area. Used to locate it,
  // since Facebook class names are obfuscated and change often.
  const ANCHOR_TEXTS = [
    // top Meta nav + search bar
    'Saved Searches', 'Ad Library report', 'Ad Library API', 'Branded content',
    // keyword / filters / sort row (separate sticky block below the header)
    'Save Search', 'Filters', 'Sort by',
  ];

  let headers = [];
  let hidden = false;
  let lastY = 0;

  const style = document.createElement('style');
  style.textContent = `
    .fbal-autohide { transition: transform .25s ease !important; will-change: transform; }
    .fbal-autohide.fbal-hidden { transform: translateY(var(--fbal-shift, -100%)) !important; }
  `;
  document.head.appendChild(style);

  // Only sticky: the page also has a fixed off-canvas menu drawer that
  // repeats the nav link texts, and it must not be touched.
  function isPinned(el) {
    return getComputedStyle(el).position === 'sticky' && el.getBoundingClientRect().height < 400;
  }

  function findAnchors() {
    const out = [];
    const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
    let n;
    while ((n = walker.nextNode())) {
      const t = n.nodeValue.trim();
      if (t && ANCHOR_TEXTS.includes(t) && n.parentElement) out.push(n.parentElement);
    }
    return out;
  }

  // Outermost fixed/sticky ancestor of each anchor.
  function locateHeaders() {
    const found = new Set();
    for (const a of findAnchors()) {
      let pinned = null;
      for (let el = a; el && el !== document.body; el = el.parentElement) {
        if (isPinned(el)) pinned = el;
      }
      if (pinned) found.add(pinned);
    }
    // Drop any that are nested inside another found header.
    const list = [...found].filter((el) => ![...found].some((o) => o !== el && o.contains(el)));
    list.forEach((el) => el.classList.add('fbal-autohide'));
    headers = list;
  }

  function setHidden(h) {
    if (h === hidden) return;
    hidden = h;
    // Re-scan each toggle: the filter row renders later than the header.
    locateHeaders();
    for (const el of headers) {
      if (h) {
        // Shift by its bottom edge so headers with a top offset also leave fully.
        const r = el.getBoundingClientRect();
        el.style.setProperty('--fbal-shift', `-${Math.ceil(r.bottom) + 2}px`);
      }
      el.classList.toggle('fbal-hidden', h);
    }
  }

  function getY(target) {
    if (target && target !== document && target.scrollTop !== undefined && target !== document.documentElement) {
      return target.scrollTop;
    }
    return window.scrollY || document.documentElement.scrollTop;
  }

  function onScroll(e) {
    if (!headers.length || !headers.every((el) => el.isConnected)) locateHeaders();
    const y = getY(e.target);
    const dy = y - lastY;
    if (Math.abs(dy) < THRESHOLD) return;
    if (y < TOP_ZONE) setHidden(false);
    else setHidden(dy > 0);
    lastY = y;
  }

  // Capture so scrolls inside inner scroll containers are seen too.
  window.addEventListener('scroll', onScroll, { capture: true, passive: true });

  // Page is a React SPA, header may render late or be replaced.
  let timer = null;
  new MutationObserver(() => {
    clearTimeout(timer);
    timer = setTimeout(locateHeaders, 300);
  }).observe(document.body, { childList: true, subtree: true });

  locateHeaders();
})();
