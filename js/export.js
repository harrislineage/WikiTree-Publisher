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

  function workerMain() {
    self.onmessage = async ({ data }) => {
      const { book, base, scripts, i18n } = data;
      const send = (type, details = {}) => self.postMessage({ type, ...details });
      const progress = stage => send('progress', { stage, state: 'active' });
      const fail = error => ({ name: error?.name || 'Error', message: String(error?.message || error) });
      self.window = self;
      self.PublisherAssets = { url: path => base + '/' + path };
      self.PublisherDiagnostics = { log: (event, details) => send('diagnostic', { event, details }) };
      self.PublisherWorkerProgress = progress;

      self.PublisherI18n = {
        t(key, params = {}, fallback = '') {
          const getValue = (source, path) => {
            if (!source || !path) return undefined;

            return path.split('.').reduce((value, part) => {
              if (
                value === null ||
                value === undefined ||
                typeof value !== 'object'
              ) {
                return undefined;
              }

              return value[part];
            }, source);
          };

          let value = getValue(i18n?.activeMessages, key);

          if (typeof value !== 'string') {
            value = getValue(i18n?.defaultMessages, key);
          }

          if (typeof value !== 'string') {
            value = fallback || key;
          }

          return value.replace(/\{(\w+)\}/g, (match, name) =>
            Object.prototype.hasOwnProperty.call(params, name)
              ? String(params[name])
              : match
          );
        },

        getLocale() {
          return i18n?.locale || 'en';
        }
      };

      try {
        for (const entry of scripts) {
          const response = await fetch(base + '/' + entry.path, { integrity: entry.integrity });
          if (!response.ok) throw new Error('Unable to load ' + entry.path);
          const url = URL.createObjectURL(await response.blob());
          try { importScripts(url); } finally { URL.revokeObjectURL(url); }
        }
        progress('fonts');
        // Register the selected typeface for OffscreenCanvas image-flow measurement.
        self.PublisherImageFlowEnabled = false;

        if (
          book.content === 'biographies' &&
          typeof FontFace === 'function' &&
          typeof self.fonts?.add === 'function' &&
          typeof OffscreenCanvas === 'function'
        ) {
          try {
            const fonts = self.PublisherFonts;

            for (const style of Object.keys(fonts.styles)) {
              const face = new FontFace(
                fonts.pdfName(book.font),
                'url(' + fonts.path(book.font, style) + ')',
                {
                  weight: /bold/.test(style) ? 'bold' : 'normal',
                  style: /italics/.test(style) ? 'italic' : 'normal'
                }
              );

              self.fonts.add(await face.load());
            }

            self.PublisherImageFlowEnabled = true;
          } catch (error) {
            send('diagnostic', {
              event: 'image_flow_disabled',
              details: {
                stage: 'fonts',
                errorName: error?.name || 'UnknownError'
              }
            });
          }
        }
        send('diagnostic', { event: 'stage_started', details: { stage: 'layout' } });
        const plan = await self.PublisherPDF.makePlan(book);
        send('diagnostic', { event: 'stage_completed', details: { stage: 'layout' } });
        for (const stage of ['pdf', 'word']) {
          progress(stage);
          send('diagnostic', { event: 'stage_started', details: { stage } });
          try {
            const blob = await (stage === 'pdf' ? self.PublisherPDF.asPDF(book, plan) : self.PublisherWord.asWord(book, plan));
            send('progress', { stage, state: 'done' });
            send('diagnostic', { event: 'stage_completed', details: { stage } });
            send('result', { stage, blob });
          } catch (error) {
            send('progress', { stage, state: 'failed' });
            send('diagnostic', {
              event: 'stage_failed',
              details: { stage, error: fail(error) }
            });
            send('result', { stage, error: fail(error) });
          }
        }
      } catch (error) {
        send('fatal', { error: fail(error) });
      }
    };
  }

  function exportBook(book, { signal, onProgress = () => { } } = {}) {
    const paths = ['vendor/pdfmake.js', 'vendor/docx.js', 'js/fonts.js', 'js/book-layout.js', 'js/pdf-output.js', 'js/word-output.js'];
    const slots = [];
    const promises = paths.slice(0, 2).map(() => new Promise((resolve, reject) => slots.push({ resolve, reject, settled: false })));
    let worker, url;
    const cleanup = () => {
      worker?.terminate();
      if (url) URL.revokeObjectURL(url);
      signal?.removeEventListener('abort', abort);
    };
    const rejectAll = error => {
      for (const slot of slots) if (!slot.settled) { slot.settled = true; slot.reject(error); }
      cleanup();
    };
    const abort = () => rejectAll(new DOMException('Generation cancelled.', 'AbortError'));
    try {
      signal?.throwIfAborted();
      const scripts = paths.map(path => {
        const entry = window.PublisherScriptManifest.find(item => item.path === path);
        if (!entry?.integrity) throw new Error('Missing integrity for ' + path);
        return entry;
      });
      url = URL.createObjectURL(new Blob(['(' + workerMain.toString() + ')();'], { type: 'text/javascript' }));
      worker = new Worker(url);
      signal?.addEventListener('abort', abort, { once: true });
      worker.onerror = event => rejectAll(new Error(event.message || 'Publication worker failed.'));
      worker.onmessageerror = () => rejectAll(new Error('Unable to read publication worker result.'));
      worker.onmessage = ({ data }) => {
        if (data.type === 'progress') onProgress(data.stage, data.state);
        else if (data.type === 'diagnostic') {
          if (data.event === 'stage_failed') {
            report(data.event, data.details.stage, data.details.error);
          } else {
            window.PublisherDiagnostics?.log(data.event, data.details);
          }
        }
        else if (data.type === 'fatal') {
          report('stage_failed', 'layout', data.error);
          rejectAll(new Error(data.error.message));
        } else if (data.type === 'result') {
          const slot = slots[data.stage === 'pdf' ? 0 : 1];
          slot.settled = true;
          if (data.error) slot.reject(new Error(data.error.message));
          else slot.resolve(data.blob);
          if (slots.every(slot => slot.settled)) cleanup();
        }
      };
      worker.postMessage({
        book,
        base: window.PublisherAssets.base,
        scripts,
        i18n: window.PublisherI18n?.exportState?.()
      });
    } catch (error) { rejectAll(error); }
    return promises;
  }
  window.PublisherExport = {
    exportBook
  };
})();