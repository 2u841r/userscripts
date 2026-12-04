// ==UserScript==
// @name         Cloudflare Dashboard Shortcuts
// @namespace    custom-cf
// @version      1.2.0
// @description  Adds DNS/Security buttons next to Worker custom domains, and moves DNS/Security/Rules/Caching up in the zone sidebar.
// @match        https://dash.cloudflare.com/*
// @run-at       document-idle
// @grant        none
// ==/UserScript==

(() => {
  'use strict';

  // ---- Config -------------------------------------------------------------
  // Zone sidebar: these native items are shown first, in this order. Everything else follows
  // in Cloudflare's original order. Labels must match the sidebar text exactly.
  const ZONE_NAV_ORDER = ['Overview', 'Recents', 'DNS', 'Security', 'Rules', 'Caching'];
  const WORKER_DOMAIN_LINKS = [
    { label: 'DNS', path: 'dns/records' },
    { label: 'Security', path: 'security/security-rules' },
  ];
  // Two-label public suffixes, so "shop.example.co.uk" maps to zone "example.co.uk".
  const MULTI_TLD = new Set([
    'co.uk', 'org.uk', 'ac.uk', 'gov.uk', 'me.uk', 'com.au', 'net.au', 'org.au',
    'co.nz', 'co.in', 'com.bd', 'net.bd', 'org.bd', 'com.br', 'co.jp', 'com.sg',
    'com.my', 'com.pk', 'co.za', 'com.tr', 'com.mx', 'com.ar',
  ]);

  // ---- Helpers ------------------------------------------------------------
  const DOMAIN_RE = /^(?:[a-z0-9](?:[a-z0-9-]*[a-z0-9])?\.)+[a-z]{2,}$/i;
  const isAccountId = (s) => /^[0-9a-f]{32}$/i.test(s || '');
  const pathParts = () => location.pathname.split('/').filter(Boolean);
  const zoneUrl = (acct, zone, path) => `/${acct}/${zone}/${path}`;

  function zoneOf(host) {
    const p = host.toLowerCase().split('.');
    const n = MULTI_TLD.has(p.slice(-2).join('.')) ? 3 : 2;
    return p.slice(-n).join('.');
  }

  // Client-side navigation through the dashboard's router (no full reload).
  // Modifier/middle clicks fall through to normal browser behaviour.
  function spaClick(e) {
    if (e.defaultPrevented || e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
    e.preventDefault();
    e.stopPropagation();
    const href = e.currentTarget.getAttribute('href');
    history.pushState(history.state, '', href);
    dispatchEvent(new PopStateEvent('popstate', { state: history.state }));
  }

  // ---- Styles -------------------------------------------------------------
  const style = document.createElement('style');
  style.textContent = `
    .cfx-btns { display:inline-flex; gap:4px; margin-left:8px; flex-shrink:0; vertical-align:middle; }
    .cfx-btn {
      font: 500 11px/1 system-ui, sans-serif; padding:3px 7px; border-radius:4px;
      border:1px solid #f6821f; color:#f6821f !important; text-decoration:none !important;
      background:transparent; white-space:nowrap; cursor:pointer;
    }
    .cfx-btn:hover { background:#f6821f; color:#fff !important; }
  `;
  document.head.appendChild(style);

  // ---- 1. Worker page: buttons after each custom domain --------------------
  // DOM: li[data-sentry-component=RouteItem] > div("Custom domains") + p > span.truncate > span > span.truncate("www.example.com")
  function injectWorkerDomainButtons() {
    const parts = pathParts();
    if (!isAccountId(parts[0]) || parts[1] !== 'workers' || parts[2] !== 'services') return;
    const acct = parts[0];

    const items = document.querySelectorAll('li[data-sentry-component="RouteItem"]');
    for (const li of items) {
      const label = li.firstElementChild?.textContent.trim();
      if (!/^Custom\s*domains?$/i.test(label || '')) continue;

      const walker = document.createTreeWalker(li, NodeFilter.SHOW_TEXT);
      const hits = [];
      for (let n; (n = walker.nextNode()); ) {
        const host = n.nodeValue.trim();
        const el = n.parentElement;
        if (DOMAIN_RE.test(host) && el && !el.closest('.cfx-btns')) hits.push({ el, host });
      }

      for (const { el, host } of hits) {
        const next = el.nextElementSibling;
        if (next && next.classList.contains('cfx-btns') && next.dataset.host === host) continue;
        if (next && next.classList.contains('cfx-btns')) next.remove();

        const zone = zoneOf(host);
        const wrap = document.createElement('span');
        wrap.className = 'cfx-btns';
        wrap.dataset.host = host;
        for (const { label: text, path } of WORKER_DOMAIN_LINKS) {
          const a = document.createElement('a');
          a.className = 'cfx-btn';
          a.href = zoneUrl(acct, zone, path);
          a.textContent = text;
          a.title = `${zone}: ${text}`;
          a.addEventListener('click', spaClick);
          wrap.appendChild(a);
        }
        // Let the domain keep truncating but never hide the buttons.
        el.style.minWidth = '0';
        el.insertAdjacentElement('afterend', wrap);
        // Ancestor span.truncate would clip the buttons: relax its overflow.
        const outer = el.parentElement?.closest('.truncate');
        if (outer) outer.style.overflow = 'visible';
      }
    }
  }

  // ---- 2. Zone sidebar: re-sort native items -------------------------------
  // DOM: ul.flex.flex-col > li[data-sidebar=menu-item] (Overview, Recents, AI Crawl Control, ..., DNS, ...)
  // The list is a flex column, so CSS `order` re-sorts it without moving React-owned nodes.
  // Collapsible groups (DNS, Security, ...) keep their own sub-items and expand in place.
  function reorderZoneNav() {
    const [acct, zone] = pathParts();
    if (!isAccountId(acct) || !zone || !zone.includes('.')) return;

    const overviewLi = document.querySelector(
      'li[data-sidebar="menu-item"][data-sidebar-item-id="zone:navigation.common.overview"]'
    );
    if (!overviewLi) return;

    for (const li of overviewLi.parentElement.children) {
      const label = li.querySelector('span.truncate')?.textContent.trim();
      const i = ZONE_NAV_ORDER.indexOf(label);
      const order = String(i === -1 ? 100 : i);
      if (li.style.order !== order) li.style.order = order;
    }
  }

  // ---- Run on load and on SPA updates ------------------------------------
  let timer = null;
  function run() {
    timer = null;
    try { injectWorkerDomainButtons(); } catch (e) { console.warn('[cfx] worker', e); }
    try { reorderZoneNav(); } catch (e) { console.warn('[cfx] nav', e); }
  }
  const schedule = () => { if (!timer) timer = setTimeout(run, 200); };

  new MutationObserver(schedule).observe(document.body, { childList: true, subtree: true });
  addEventListener('popstate', schedule);
  run();
})();
