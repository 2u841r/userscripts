// ==UserScript==
// @name         Umami Analytics Title Fix
// @namespace    http://tampermonkey.net/
// @version      1.3
// @description  Fix page titles in Umami Analytics for better browser history
// @author       You
// @match        https://cloud.umami.is/analytics/*
// @icon         https://cloud.umami.is/favicon.ico
// @grant        none
// @run-at       document-idle
// ==/UserScript==
(function () {
  'use strict';

  const pathMap = {
    overview: 'Dashboard',
    events: 'Events',
    sessions: 'Sessions',
    realtime: 'Real-time',
    replays: 'Replays',
    compare: 'Compare',
    cohorts: 'Cohorts',
    segments: 'Segments',
    settings: 'Settings',
    breakdown: 'Insights',
    utm: 'UTM Parameters',
    performance: 'Performance',
    goals: 'Goals',
    funnels: 'Funnels',
    journeys: 'Journeys',
    retention: 'Retention',
    revenue: 'Revenue',
    attribution: 'Attribution',
  };

  const getSection = (path) => {
    const m = path.match(/\/analytics\/[^/]+\/(?:share|websites)\/[^/]+(?:\/([^/?#]+))?/);
    const sub = m && m[1];
    if (!sub) return 'Dashboard';        // base URL = overview
    return pathMap[sub] || '';
  };

  const computeDesired = () => {
    const h2 = document.querySelector('h2.font-semibold');
    const siteName = h2 ? h2.textContent.trim() : null;
    if (!siteName) return null;          // header not rendered yet
    const section = getSection(location.pathname);
    return section ? `${section} | ${siteName} | Umami` : `${siteName} | Umami`;
  };

  // Re-apply our title. The document.title !== desired guard is what
  // breaks the observer feedback loop (our own write won't re-trigger a set).
  const apply = () => {
    const desired = computeDesired();
    if (desired && document.title !== desired) document.title = desired;
    return !!desired;
  };

  // Whenever ANYTHING (i.e. Next.js) rewrites the title, put ours back.
  const observer = new MutationObserver(apply);
  observer.observe(document.head, { childList: true, subtree: true, characterData: true });

  // Force a recompute on navigation (in case Next.js doesn't touch the title).
  let lastUrl = location.href;
  const onNav = () => { lastUrl = location.href; apply(); };

  for (const fn of ['pushState', 'replaceState']) {
    const orig = history[fn];
    history[fn] = function () {
      const r = orig.apply(this, arguments);
      onNav();
      return r;
    };
  }
  window.addEventListener('popstate', onNav);
  setInterval(() => { if (location.href !== lastUrl) onNav(); }, 1000);

  // Initial load: keep trying until the site-name header exists (~24s cap).
  let n = 0;
  (function retry() {
    if (apply() || n++ > 60) return;
    setTimeout(retry, 400);
  })();
})();