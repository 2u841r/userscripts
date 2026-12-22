// ==UserScript==
// @name         BulkSMSBD Show Full Messages
// @namespace    local.bulksmsbd-full-messages
// @version      1.0.0
// @description  Show the full message in every SMS log row, without clicking "More"
// @match        https://bulksmsbd.net/sms-logs/list*
// @run-at       document-start
// @grant        none
// ==/UserScript==

(function () {
  'use strict';

  // Each row already contains both the short and the full text, so CSS alone is
  // enough. It also covers rows added later by paging, search and filters.
  const style = document.createElement('style');
  style.textContent = `
    #sms_log_list p[id^="message-short-"],
    #sms_log_list p[id^="message-full-"] a[onclick] {
      display: none !important;
    }
    #sms_log_list p[id^="message-full-"] {
      display: block !important;
      white-space: pre-line;
      overflow-wrap: anywhere;
    }
  `;
  (document.head || document.documentElement).appendChild(style);
})();
