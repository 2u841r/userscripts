// ==UserScript==
// @name         Keep Playing - Instagram and TikTok
// @namespace    keep-playing
// @version      1.0
// @description  Keeps Instagram and TikTok videos playing when you switch tabs or windows.
// @match        *://*.instagram.com/*
// @match        *://*.tiktok.com/*
// @run-at       document-start
// @inject-into  page
// @grant        none
// ==/UserScript==

(() => {
  'use strict';

  // Remember the browser's real values before faking them.
  const realHidden = Object.getOwnPropertyDescriptor(Document.prototype, 'hidden')?.get;
  const realHasFocus = Document.prototype.hasFocus;
  const reallyAway = () => {
    try {
      return (realHidden && realHidden.call(document)) || !realHasFocus.call(document);
    } catch { return false; }
  };

  // 1. Page always reports "visible" and "focused".
  const fake = (prop, value) => {
    try { Object.defineProperty(Document.prototype, prop, { get: () => value, configurable: true }); } catch {}
  };
  fake('hidden', false);
  fake('webkitHidden', false);
  fake('visibilityState', 'visible');
  fake('webkitVisibilityState', 'visible');
  try { Document.prototype.hasFocus = function () { return true; }; } catch {}

  // 2. Swallow tab-switch / window-switch events before the site sees them.
  //    (Only window/document level — blur on text boxes etc. still works normally.)
  let lastAway = 0;
  const swallow = (e) => {
    if (e.target === window || e.target === document) {
      lastAway = Date.now();
      e.stopImmediatePropagation();
    }
  };
  for (const type of ['visibilitychange', 'webkitvisibilitychange', 'blur']) {
    window.addEventListener(type, swallow, true);
  }

  // 3. Safety net: ignore a pause() that fires right as you leave the tab/window
  //    (the site's auto-pause). Pausing yourself, or via media keys later, still works.
  const realPause = HTMLMediaElement.prototype.pause;
  HTMLMediaElement.prototype.pause = function () {
    if (reallyAway() && Date.now() - lastAway < 2000) return;
    return realPause.apply(this, arguments);
  };
})();