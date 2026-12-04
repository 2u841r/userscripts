// ==UserScript==
// @name         Dynadot - clickable taken domains
// @namespace    https://www.dynadot.com/
// @version      1.0
// @description  On Dynadot search results, turn the domain name into a link when it is "Taken"
// @match        https://www.dynadot.com/*
// @grant        none
// ==/UserScript==

(function () {
  'use strict';

  function linkify() {
    document.querySelectorAll('.result-row').forEach((row) => {
      const taken = row.querySelector('.search-taken-row-text');
      if (!taken || !/taken/i.test(taken.textContent)) return;

      const word = row.querySelector('.search-domain-word');
      if (!word || word.querySelector('a')) return;

      const domain = word.textContent.trim();
      if (!domain) return;

      const a = document.createElement('a');
      a.href = 'https://' + domain;
      a.target = '_blank';
      a.rel = 'noopener noreferrer';
      a.textContent = domain;
      a.style.color = 'inherit';
      a.style.textDecoration = 'underline';
      a.addEventListener('click', (e) => e.stopPropagation());

      word.textContent = '';
      word.appendChild(a);
    });
  }

  // The page is a Vue app that re-renders results, so re-apply on DOM changes.
  let timer = null;
  new MutationObserver(() => {
    clearTimeout(timer);
    timer = setTimeout(linkify, 150);
  }).observe(document.body, { childList: true, subtree: true });

  linkify();
})();