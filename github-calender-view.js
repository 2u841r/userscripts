// ==UserScript==
// @name         GitHub Contribution Calendar View
// @namespace    https://github.com/zubairbd
// @version      1.2.0
// @description  Replaces the profile contribution graph with a month-by-month calendar layout: each month is its own mini grid with weekday names on top, 6 months per row. Optional per-month colour scale.
// @author       Zubair Ibn Zamir
// @license      MIT
// @match        https://github.com/*
// @run-at       document-idle
// @grant        none
// @downloadURL https://update.greasyfork.org/scripts/594529/GitHub%20Contribution%20Calendar%20View.user.js
// @updateURL https://update.greasyfork.org/scripts/594529/GitHub%20Contribution%20Calendar%20View.meta.js
// ==/UserScript==

(function () {
	'use strict';

	// ==========================================================================
	// Configuration
	// ==========================================================================

	// false = GitHub's original colouring (default): shades are relative to your
	//         busiest day of the whole year.
	// true  = Each month gets its own scale: the busiest day of THAT month is
	//         the darkest green, everything else is shaded relative to it.
	const NORMALIZE_MONTH_COLORS = true;

	// ==========================================================================

	const dayLabels = ['S', 'M', 'T', 'W', 'T', 'F', 'S'];
	const monthLabels = [
		'January',
		'February',
		'March',
		'April',
		'May',
		'June',
		'July',
		'August',
		'September',
		'October',
		'November',
		'December',
	];

	// Shown instead of monthLabels when the month is too narrow for the full name
	const shortMonthLabels = [
		'Jan',
		'Feb',
		'Mar',
		'Apr',
		'May',
		'Jun',
		'Jul',
		'Aug',
		'Sep',
		'Oct',
		'Nov',
		'Dec',
	];

	const css = `
	.ghcv-container {
		display: grid;
		grid-template-columns: repeat(6, minmax(0, 1fr));
		gap: 16px;
		margin-block: 8px;
		max-width: 100%;
	}

	/* GitHub's wrapper is a fit-content flex item, so it sizes itself from its
	contents. The months below are size containers, which contribute no inline
	size at all, so without this the wrapper collapses and everything with it. */
	div:has(> .ghcv-container) {
		width: 100%;
	}

	.ghcv-month {
		min-width: 0;
		/* Lets the day cells size themselves against the month's own width */
		container-type: inline-size;
	}

	.ghcv-month-title {
		font-size: 11px;
		font-weight: 600;
		margin: 0 0 4px;
		text-align: center;
		white-space: nowrap;
		overflow: hidden;
		text-overflow: ellipsis;
	}

	.ghcv-month-name-short {
		display: none;
	}

	/* "January 2026" no longer fits, so fall back to "Jan '26" */
	@container (max-width: 80px) {
		.ghcv-month-name {
			display: none;
		}

		.ghcv-month-name-short {
			display: inline;
		}
	}

	.ghcv-month table {
		border-collapse: separate;
		border-spacing: 2px;
		table-layout: fixed;
		/* table-layout:fixed only enforces equal column widths when the table's
		own width isn't auto - otherwise cells with unbreakable text (day labels)
		still stretch their column to fit their content. "100%" counts as fixed
		for this purpose, so columns stay equal while still filling the space. */
		width: 100%;
	}

	/* Percentages, not pixels: fixed widths can't shrink, so they overflow the
	month once the column gets narrower than them */
	.ghcv-month col {
		width: 14.2857%;
	}

	.ghcv-month th {
		font-size: 9px;
		font-weight: normal;
		color: var(--fgColor-muted, var(--color-fg-muted, fuchsia));
		text-align: center;
		white-space: nowrap;
		overflow: hidden;
	}

	.ghcv-month td {
		/* GitHub sets style="width: 10px" on every day */
		width: auto !important;
		/* Keeps the days square at any width. aspect-ratio is ignored on
		table cells, so the height is derived from the column width instead:
		the table is 100cqw wide, minus the 8 border-spacing gaps, over 7
		columns. */
		height: calc((100cqw - 15px) / 7) !important;
		padding: 0;
	}
	`;

	function addStyle() {
		if (document.querySelector('style#ghcv-style')) {
			return;
		}

		const style = document.createElement('style');
		style.id = 'ghcv-style';
		style.textContent = css;
		document.head.append(style);
	}

	function element(tagName, className, ...children) {
		const node = document.createElement(tagName);
		if (className) {
			node.className = className;
		}

		for (const child of children) {
			if (child !== undefined && child !== null) {
				node.append(child);
			}
		}

		return node;
	}

	// ---------------------------------------------------------------------------
	// Contribution counts
	// ---------------------------------------------------------------------------

	function parseCount(text) {
		if (!text) {
			return undefined;
		}

		if (/^\s*no\s+contributions/i.test(text)) {
			return 0;
		}

		const match = text.match(/(\d[\d,]*)\s+contributions?/i);
		return match ? Number(match[1].replaceAll(',', '')) : undefined;
	}

	// GitHub doesn't put the count on the cell itself in every layout, so try
	// the attributes first, then the tooltip / screen-reader text.
	function getCount(cell) {
		const fromData = Number(cell.dataset.count ?? cell.dataset.levelCount);
		if (Number.isFinite(fromData) && (cell.dataset.count !== undefined || cell.dataset.levelCount !== undefined)) {
			return fromData;
		}

		const candidates = [
			cell.getAttribute('aria-label'),
			cell.querySelector('.sr-only')?.textContent,
			cell.id ? document.querySelector(`tool-tip[for="${cell.id}"]`)?.textContent : undefined,
		];

		for (const text of candidates) {
			const count = parseCount(text);
			if (count !== undefined) {
				return count;
			}
		}

		// Last resort: GitHub's own level (0-4)
		return Number(cell.dataset.level ?? 0);
	}

	// GitHub's own palette variables (new names first, older names as fallback),
	// with plain light-theme greens as a last resort
	const levelColors = [
		'var(--contribution-default-bgColor-0, var(--color-calendar-graph-day-bg, #ebedf0))',
		'var(--contribution-default-bgColor-1, var(--color-calendar-graph-day-L1-bg, #9be9a8))',
		'var(--contribution-default-bgColor-2, var(--color-calendar-graph-day-L2-bg, #40c463))',
		'var(--contribution-default-bgColor-3, var(--color-calendar-graph-day-L3-bg, #30a14e))',
		'var(--contribution-default-bgColor-4, var(--color-calendar-graph-day-L4-bg, #216e39))',
	];

	function setLevel(cell, level) {
		for (let index = 0; index <= 4; index++) {
			cell.classList.remove(`ContributionCalendar-day--level-${index}`);
		}

		cell.classList.add(`ContributionCalendar-day--level-${level}`);
		cell.dataset.level = String(level);

		// Inline + !important so GitHub's stylesheet can't win over the new level
		cell.style.setProperty('background-color', levelColors[level], 'important');
	}

	// Re-shade a month's cells so its busiest day is the darkest level
	function normalizeMonth(daysInThisMonth) {
		const counts = new Map();
		let monthlyMax = 0;

		for (const [day, cell] of daysInThisMonth) {
			const count = getCount(cell);
			counts.set(day, count);
			if (count > monthlyMax) {
				monthlyMax = count;
			}
		}

		// Open DevTools console to check the numbers being read for each month
		console.debug('[ghcv] month max =', monthlyMax, 'counts =', [...counts.values()].join(','));

		for (const [day, cell] of daysInThisMonth) {
			const count = counts.get(day);
			let level = 0;

			if (count > 0 && monthlyMax > 0) {
				level = Math.ceil((count / monthlyMax) * 4);
				level = Math.max(1, Math.min(level, 4));
			}

			setLevel(cell, level);
		}
	}

	// ---------------------------------------------------------------------------
	// Calendar building
	// ---------------------------------------------------------------------------

	// monthKey is `${year}-${month}`, month is 0-indexed
	function buildMonth(monthKey, daysInThisMonth) {
		const [year, month] = monthKey.split('-').map(Number);
		const daysInMonth = new Date(year, month + 1, 0).getDate();
		const firstWeekday = new Date(year, month, 1).getDay();

		if (NORMALIZE_MONTH_COLORS) {
			normalizeMonth(daysInThisMonth);
		}

		const cells = [
			...Array.from({length: firstWeekday}, () => undefined),
			...Array.from({length: daysInMonth}, (_, day) => daysInThisMonth.get(day + 1)),
		];

		const weeks = [];
		for (let index = 0; index < cells.length; index += 7) {
			weeks.push(cells.slice(index, index + 7));
		}

		const title = element(
			'h4',
			'ghcv-month-title',
			element('span', 'ghcv-month-name', `${monthLabels[month]} ${year}`),
			element('span', 'ghcv-month-name-short', `${shortMonthLabels[month]} ’${String(year).slice(2)}`),
		);

		const colgroup = element('colgroup', '', ...dayLabels.map(() => element('col')));
		const head = element('thead', '', element('tr', '', ...dayLabels.map(label => element('th', '', label))));
		const body = element('tbody', '', ...weeks.map(week =>
			element('tr', '', ...Array.from({length: 7}, (_, dayIndex) => week[dayIndex] ?? element('td'))),
		));

		return element('div', 'ghcv-month', title, element('table', '', colgroup, head, body));
	}

	function reflowCalendar(table) {
		if (table.classList.contains('ghcv-processed')) {
			return;
		}

		// Refined GitHub ships the same feature; let it win rather than fight it
		if (table.classList.contains('rgh-contribution-calendar-processed')) {
			return;
		}

		table.classList.add('ghcv-processed');

		const months = new Map();
		for (const cell of table.querySelectorAll('td.ContributionCalendar-day[data-date]')) {
			const [year, month, day] = cell.dataset.date.split('-').map(Number);
			const monthKey = `${year}-${month - 1}`;
			if (!months.has(monthKey)) {
				months.set(monthKey, new Map());
			}

			months.get(monthKey).set(day, cell);
		}

		if (months.size === 0) {
			return;
		}

		// The default "last year" view spans 13 calendar months (the oldest one
		// only partly). Keep the 12 most recent so it forms two full rows of 6.
		const MAX_MONTHS = 12;
		const monthEntries = [...months]
			.sort(([a], [b]) => {
				const [yearA, monthA] = a.split('-').map(Number);
				const [yearB, monthB] = b.split('-').map(Number);
				return (yearA * 12 + monthA) - (yearB * 12 + monthB);
			})
			.slice(-MAX_MONTHS);

		const container = element(
			'div',
			'ghcv-container',
			...monthEntries.map(([monthKey, days]) => buildMonth(monthKey, days)),
		);

		table.after(container);
		table.hidden = true;
	}

	function run() {
		const tables = document.querySelectorAll('table.js-calendar-graph-table:not(.ghcv-processed)');
		if (tables.length === 0) {
			return;
		}

		addStyle();
		for (const table of tables) {
			reflowCalendar(table);
		}
	}

	// The calendar is swapped in by Turbo on navigation and by the year links,
	// so watch for it instead of running once
	let queued = false;
	const observer = new MutationObserver(() => {
		if (queued) {
			return;
		}

		queued = true;
		requestAnimationFrame(() => {
			queued = false;
			run();
		});
	});

	observer.observe(document.documentElement, {childList: true, subtree: true});
	run();
})();