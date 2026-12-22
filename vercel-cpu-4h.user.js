// ==UserScript==
// @name         Vercel Fluid CPU 4h Checker
// @namespace    local.vercel-cpu-check
// @version      2.1.0
// @description  Rolling 30-day Fluid Active CPU check vs 4h limit, with day-by-day forecast
// @match        https://vercel.com/*
// @run-at       document-idle
// @grant        none
// ==/UserScript==

(function () {
  'use strict';

  // ---- config ----
  const LIMIT_HOURS = 4;
  const WINDOW_DAYS = 30; // rolling window length
  const AVG_DAYS = 7; // recent complete days used to estimate future daily usage
  const FORECAST_ROWS = 30; // day-by-day rows shown (scrollable)
  // ----------------

  const LIMIT_SEC = LIMIT_HOURS * 3600;
  const DAY = 86400000;
  const ROW_LINK_SEL = 'a[href*="/usage/vercel-functions-fluid-cpu-duration"]';
  const PANEL_ID = 'vcpu-4h-panel';
  const POS_KEY = 'vcpu-4h-pos';
  const MIN_KEY = 'vcpu-4h-min';

  const UNIT = { d: 86400, h: 3600, m: 60, s: 1, ms: 0.001 };
  const MONTHS = { jan: 0, feb: 1, mar: 2, apr: 3, may: 4, jun: 5, jul: 6, aug: 7, sep: 8, oct: 9, nov: 10, dec: 11 };

  function parseDuration(text) {
    let total = 0;
    let found = false;
    const re = /(\d+(?:\.\d+)?)\s*(ms|d|h|m|s)\b/g;
    let m;
    while ((m = re.exec(text))) {
      total += parseFloat(m[1]) * UNIT[m[2]];
      found = true;
    }
    return found ? total : null;
  }

  function fmt(sec) {
    const neg = sec < 0;
    sec = Math.round(Math.abs(sec));
    const h = Math.floor(sec / 3600);
    const m = Math.floor((sec % 3600) / 60);
    const s = sec % 60;
    const out = h ? `${h}h ${m}m` : m ? `${m}m ${s}s` : `${s}s`;
    return neg ? `-${out}` : out;
  }

  const startOfDay = (d) => new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime();
  const dKey = (t) => startOfDay(new Date(t));
  const dmy = (t) => new Date(t).toLocaleDateString('en-GB', { day: '2-digit', month: 'short' });

  // ---------- table rows (per project totals) ----------
  function collectProjects() {
    const seen = new Set();
    const rows = [];
    for (const a of document.querySelectorAll(ROW_LINK_SEL)) {
      const href = a.getAttribute('href');
      if (seen.has(href)) continue;
      const row = a.closest('.col-span-full') || a.closest('[class*="grid-cols-subgrid"]');
      if (!row) continue;
      const nums = row.querySelectorAll('.tabular-nums');
      if (!nums.length) continue;
      const sec = parseDuration(nums[0].textContent);
      if (sec == null) continue;
      seen.add(href);
      const name = (row.querySelector('.font-medium')?.textContent || href.split('/')[2] || '?').trim();
      rows.push({ name, sec, raw: nums[0].textContent.trim() });
    }
    return rows;
  }

  // ---------- chart bars (per day totals) ----------
  function parseLabelDate(text, todayT) {
    const m = /([A-Z][a-z]{2})\s+(\d{1,2})/.exec(text);
    if (!m) return null;
    const mon = MONTHS[m[1].toLowerCase()];
    if (mon == null) return null;
    const now = new Date(todayT);
    let t = new Date(now.getFullYear(), mon, +m[2]).getTime();
    if (t > todayT + 2 * DAY) t = new Date(now.getFullYear() - 1, mon, +m[2]).getTime();
    return t;
  }

  function collectDaily() {
    const fig = document.querySelector(ROW_LINK_SEL)?.closest('div[style*="min-height"]')?.querySelector('figure') ||
      document.querySelector('figure');
    if (!fig) return null;

    // y scale from left axis ticks
    const ticks = [...fig.querySelectorAll('.visx-axis-left text')]
      .map((t) => ({ y: parseFloat(t.getAttribute('y')), sec: parseDuration(t.textContent) }))
      .filter((t) => t.sec != null && !isNaN(t.y))
      .sort((a, b) => b.y - a.y);
    if (ticks.length < 2) return null;
    const lo = ticks[0];
    const hi = ticks[ticks.length - 1];
    if (lo.y === hi.y) return null;
    const secPerPx = (hi.sec - lo.sec) / (lo.y - hi.y);

    // stacked bars grouped by column
    const cols = new Map();
    for (const r of fig.querySelectorAll('rect[fill]')) {
      if (r.getAttribute('class')?.includes('overlay')) continue;
      const x = parseFloat(r.getAttribute('x'));
      const w = parseFloat(r.getAttribute('width'));
      const h = parseFloat(r.getAttribute('height'));
      if ([x, w, h].some(isNaN)) continue;
      const cx = +(x + w / 2).toFixed(1);
      cols.set(cx, (cols.get(cx) || 0) + h);
    }
    const centers = [...cols.keys()].sort((a, b) => a - b);
    if (centers.length < 2) return null;
    const diffs = centers.slice(1).map((c, i) => c - centers[i]).sort((a, b) => a - b);
    const spacing = diffs[Math.floor(diffs.length / 2)];

    // anchor dates from bottom axis labels
    const todayT = startOfDay(new Date());
    const label = [...fig.querySelectorAll('.visx-axis-bottom text')]
      .map((t) => ({ x: parseFloat(t.getAttribute('x')), t: parseLabelDate(t.textContent, todayT) }))
      .find((l) => l.t != null && !isNaN(l.x));
    if (!label) return null;

    const days = new Map();
    for (const c of centers) {
      const offset = Math.round((c - label.x) / spacing);
      const t = dKey(label.t + offset * DAY);
      days.set(t, (days.get(t) || 0) + cols.get(c) * secPerPx);
    }
    return days;
  }

  // ---------- rolling forecast ----------
  function forecast(days) {
    const todayT = startOfDay(new Date());
    const get = (t) => days.get(dKey(t)) || 0;

    const recent = [];
    for (let i = 1; i <= AVG_DAYS; i++) {
      const t = dKey(todayT - i * DAY);
      if (days.has(t)) recent.push(days.get(t));
    }
    const avg = recent.length ? recent.reduce((a, b) => a + b, 0) / recent.length : 0;
    const todayActual = get(todayT);
    const todayEst = Math.max(todayActual, avg);

    // window ending on day D = sum(D-WINDOW_DAYS+1 .. D)
    const windowAt = (k) => {
      const end = todayT + k * DAY;
      let known = 0;
      let future = 0;
      for (let i = 0; i < WINDOW_DAYS; i++) {
        const t = dKey(end - i * DAY);
        if (t < todayT) known += get(t);
        else if (t === todayT) known += k === 0 ? todayActual : todayEst;
        else future += 1;
      }
      return { end, known, future, total: known + future * avg };
    };

    const now = windowAt(0);
    const rows = [];
    let peak = null;
    let firstOver = null;
    let budget = Infinity;
    for (let k = 1; k <= WINDOW_DAYS; k++) {
      const w = windowAt(k);
      const dropped = get(dKey(w.end - WINDOW_DAYS * DAY));
      w.dropped = dropped;
      if (k <= FORECAST_ROWS) rows.push(w);
      if (!peak || w.total > peak.total) peak = w;
      if (!firstOver && w.total > LIMIT_SEC) firstOver = w;
      if (w.future > 0) budget = Math.min(budget, (LIMIT_SEC - w.known) / w.future);
    }
    return { avg, todayActual, now, rows, peak, firstOver, budget };
  }

  // ---------- panel ----------
  function getPanel() {
    let p = document.getElementById(PANEL_ID);
    if (p) return p;

    p = document.createElement('div');
    p.id = PANEL_ID;
    Object.assign(p.style, {
      position: 'fixed', zIndex: 99999,
      font: '12.5px/1.45 ui-monospace, SFMono-Regular, Menlo, monospace',
      background: 'rgba(17,17,17,.97)', color: '#eee', border: '2px solid #333',
      borderRadius: '8px', boxShadow: '0 6px 24px rgba(0,0,0,.5)', userSelect: 'none',
    });

    const saved = JSON.parse(localStorage.getItem(POS_KEY) || 'null');
    if (saved) {
      p.style.left = saved.left + 'px';
      p.style.top = saved.top + 'px';
    } else {
      p.style.left = '50%';
      p.style.top = '50%';
      p.style.transform = 'translate(-50%, -50%)';
    }

    const head = document.createElement('div');
    Object.assign(head.style, {
      display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '12px',
      padding: '6px 10px', borderBottom: '1px solid #333', cursor: 'move', fontWeight: 'bold',
    });
    const title = document.createElement('span');
    title.className = 'vcpu-title';
    const btn = document.createElement('button');
    Object.assign(btn.style, {
      background: 'none', border: '1px solid #555', color: '#eee', borderRadius: '4px',
      cursor: 'pointer', font: 'inherit', padding: '0 6px',
    });
    head.append(title, btn);

    const body = document.createElement('div');
    body.className = 'vcpu-body';
    Object.assign(body.style, { padding: '8px 12px', whiteSpace: 'pre', maxHeight: '75vh', overflowY: 'auto', userSelect: 'text' });

    const setMin = (min) => {
      body.style.display = min ? 'none' : '';
      btn.textContent = min ? '+' : '–';
      localStorage.setItem(MIN_KEY, min ? '1' : '');
    };
    setMin(!!localStorage.getItem(MIN_KEY));
    btn.addEventListener('click', (e) => {
      e.stopPropagation();
      setMin(body.style.display !== 'none');
    });

    // drag
    head.addEventListener('mousedown', (e) => {
      if (e.target === btn) return;
      const r = p.getBoundingClientRect();
      const dx = e.clientX - r.left;
      const dy = e.clientY - r.top;
      p.style.transform = 'none';
      const move = (ev) => {
        const left = Math.min(Math.max(0, ev.clientX - dx), innerWidth - 40);
        const top = Math.min(Math.max(0, ev.clientY - dy), innerHeight - 30);
        p.style.left = left + 'px';
        p.style.top = top + 'px';
      };
      const up = () => {
        removeEventListener('mousemove', move);
        removeEventListener('mouseup', up);
        localStorage.setItem(POS_KEY, JSON.stringify({ left: parseFloat(p.style.left), top: parseFloat(p.style.top) }));
      };
      addEventListener('mousemove', move);
      addEventListener('mouseup', up);
      e.preventDefault();
    });
    head.addEventListener('dblclick', () => {
      localStorage.removeItem(POS_KEY);
      p.style.left = '50%';
      p.style.top = '50%';
      p.style.transform = 'translate(-50%, -50%)';
    });

    p.append(head, body);
    document.body.appendChild(p);
    return p;
  }

  let lastText = '';

  function render() {
    const projects = collectProjects();
    if (!projects.length) {
      document.getElementById(PANEL_ID)?.remove();
      lastText = '';
      return;
    }

    const tableTotal = projects.reduce((s, r) => s + r.sec, 0);
    const days = collectDaily();
    const L = [];
    const sep = '─'.repeat(40);

    for (const r of projects.sort((a, b) => b.sec - a.sec)) {
      L.push(`${r.name.slice(0, 22).padEnd(22)} ${r.raw.padStart(10)}`);
    }
    L.push(sep);
    L.push(`Table total (shown range)  ${fmt(tableTotal)}  ${((tableTotal / LIMIT_SEC) * 100).toFixed(1)}%`);

    let level = tableTotal / LIMIT_SEC;
    let headline = `${fmt(tableTotal)} / ${LIMIT_HOURS}h`;

    if (days && days.size) {
      const f = forecast(days);
      level = Math.max(f.now.total, f.peak.total) / LIMIT_SEC;
      headline = `${fmt(f.now.total)} / ${LIMIT_HOURS}h now`;

      L.push(`Rolling ${WINDOW_DAYS}d now        ${fmt(f.now.total)}  ${((f.now.total / LIMIT_SEC) * 100).toFixed(1)}%`);
      L.push(`Left now                   ${fmt(LIMIT_SEC - f.now.total)}`);
      L.push(`Today so far               ${fmt(f.todayActual)}`);
      L.push(`Avg/day (last ${AVG_DAYS}d)          ${fmt(f.avg)}`);
      L.push(sep);
      L.push('Next days (old day drops, new day = avg)');
      L.push('Date     Drops       Window     %');
      for (const w of f.rows) {
        const tags = [];
        if (w === f.peak) tags.push('<peak');
        if (f.avg && w.dropped > 1.5 * f.avg) tags.push(`<${dmy(w.end - WINDOW_DAYS * DAY)} spike drops`);
        if (w.total > LIMIT_SEC) tags.push('<OVER');
        L.push(
          `${dmy(w.end).padEnd(8)} ${('-' + fmt(w.dropped)).padStart(9)}  ${fmt(w.total).padStart(9)}  ${((w.total / LIMIT_SEC) * 100).toFixed(0).padStart(3)}% ${tags.join(' ')}`.trimEnd()
        );
      }
      L.push(sep);
      L.push(`Peak next ${WINDOW_DAYS}d   ${fmt(f.peak.total)} on ${dmy(f.peak.end)}  (${((f.peak.total / LIMIT_SEC) * 100).toFixed(0)}%)`);
      L.push(
        f.firstOver
          ? `!! OVER LIMIT on ${dmy(f.firstOver.end)} at current pace`
          : `OK: stays under ${LIMIT_HOURS}h at current pace`
      );
      L.push(`Safe avg/day max   ${f.budget === Infinity ? 'n/a' : f.budget < 0 ? 'already over' : fmt(f.budget)}`);
    } else {
      L.push('(chart not found: rolling forecast unavailable)');
    }
    L.push('');
    L.push('* daily values read from chart bars, approx');
    L.push('* drag header to move, dblclick to recenter');

    const text = headline + '\n' + L.join('\n');
    if (text === lastText) return;
    lastText = text;

    const p = getPanel();
    p.querySelector('.vcpu-title').textContent = `Fluid CPU  ${headline}`;
    p.querySelector('.vcpu-body').textContent = L.join('\n');
    p.style.borderColor = level >= 1 ? '#e5484d' : level >= 0.8 ? '#f5a524' : '#46a758';
  }

  let timer = null;
  const schedule = () => {
    clearTimeout(timer);
    timer = setTimeout(render, 400);
  };

  new MutationObserver((muts) => {
    if (muts.every((m) => (m.target.nodeType === 1 ? m.target : m.target.parentElement)?.closest?.(`#${PANEL_ID}`))) return;
    schedule();
  }).observe(document.body, { childList: true, subtree: true, characterData: true });

  schedule();
})();
