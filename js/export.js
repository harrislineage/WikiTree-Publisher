/**
 * WikiTree Publisher: Book export coordination
 *
 * Prepares the layout once, then passes it to the PDF and Word renderers.
 * Reports failures by stage so layout errors can be distinguished from
 * errors in either output format.
 *
 * Copyright © 2026 Steve Harris - https://github.com/harrislineage
 * SPDX-License-Identifier: Apache-2.0
 */

(function () {
  'use strict';

  function report(event, stage, reason) {
    try {
      const details = {
        stage
      };

      if (reason != null) {
        details.errorName = reason.name || 'UnknownError';

        const message = String(reason.message || reason);

        if (/font/i.test(message)) {
          details.errorCode = 'FONT_ERROR';
        } else if (/fetch|network/i.test(message)) {
          details.errorCode = 'NETWORK_ERROR';
        } else if (/memory|allocation/i.test(message)) {
          details.errorCode = 'MEMORY_ERROR';
        } else if (/undefined|null/i.test(message)) {
          details.errorCode = 'REFERENCE_ERROR';
        } else {
          details.errorCode = 'UNCLASSIFIED_ERROR';
        }
      }

      window.PublisherDiagnostics?.log(event, details);
    } catch (_) {
      // Diagnostics must never interrupt an export.
    }
  }

  function track(stage, operation) {
    return Promise.resolve().then(() => {
      report('stage_started', stage);
      return operation();
    }).then(result => {
      report('stage_completed', stage);
      return result;
    }, error => {
      report('stage_failed', stage, error);
      throw error;
    });
  }

  function exportBook(book) {
    const pdf = window.PublisherPDF;
    const word = window.PublisherWord;

    const plan = track(
      'layout',
      () => pdf.makePlan(book)
    );

    return [
      plan.then(layout => track(
        'pdf',
        () => pdf.asPDF(book, layout)
      )),
      plan.then(layout => track(
        'word',
        () => word.asWord(book, layout)
      ))
    ];
  }

  window.PublisherExport = {
    exportBook
  };
})();