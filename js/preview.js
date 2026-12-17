/**
 * WikiTree Publisher: In-browser PDF preview
 *
 * Loads PDF.js when a generated PDF is ready to preview, then renders
 * the document in the app so members can inspect it before downloading.
 *
 * Copyright © 2026 Steve Harris - https://github.com/harrislineage
 * SPDX-License-Identifier: Apache-2.0
 */

'use strict';

const preview = (() => {

  const t = (key, fallback, params = {}) => window.PublisherI18n?.t('preview.' + key, params, fallback) ?? fallback.replace(/\{(\w+)\}/g, (match, name) => params[name] ?? match);

  // PDF.js is loaded only to preview a successfully exported PDF.
  let previewLibrary;

  function loadPreviewLibrary() {
    if (!previewLibrary) {
      const pdf = window.pdfjsLib;
      pdf.GlobalWorkerOptions.workerSrc =
        window.PublisherAssets.url('vendor/pdfjs-worker.js');
      previewLibrary = Promise.resolve(pdf);
    }
    return previewLibrary;
  }

  function pdfPreview({
    pane,
    canvas,
    previous,
    next,
    status,
    stage,
    fallback
  }) {
    let loading, document, pageNo = 1,
      run = 0,
      job, animation = 0;
    const render = async (token = run) => {
      if (!document || token !== run) return;
      const chosen = pageNo,
        page = await document.getPage(chosen);
      if (token !== run || chosen !== pageNo) return;
      if (job) {
        const old = job;
        old.cancel();
        await old.promise.catch(() => { });
        if (token !== run || chosen !== pageNo) return;
      }
      // Render into a fresh canvas so resize and rapid page-turns cannot race
      // against the canvas currently visible in the page.
      const sheet = canvas.ownerDocument.createElement('canvas');
      const base = page.getViewport({
        scale: 1
      });
      const cssWidth = Math.min(710, Math.max(224, stage.clientWidth - 18));
      const resolution = Math.min(devicePixelRatio || 1, 2);
      const viewport = page.getViewport({
        scale: cssWidth * resolution / base.width
      });
      sheet.width = Math.ceil(viewport.width);
      sheet.height = Math.ceil(viewport.height);
      const paint = page.render({
        canvasContext: sheet.getContext('2d'),
        viewport
      });
      job = paint;
      try {
        await paint.promise;
      } catch (e) {
        if (e?.name === 'RenderingCancelledException' || token !== run || chosen !== pageNo) return;
        throw e;
      }
      if (token !== run || chosen !== pageNo) return;
      canvas.width = sheet.width;
      canvas.height = sheet.height;
      canvas.style.width = cssWidth + 'px';
      canvas.getContext('2d').drawImage(sheet, 0, 0);
      canvas.setAttribute('aria-label', t('pageAriaLabel', 'PDF preview, page {page} of {total}', {
        page: chosen,
        total: document.numPages
      }));
      status.textContent = t('pageStatus', 'Page {page} of {total}', {
        page: chosen,
        total: document.numPages
      });
      previous.disabled = chosen === 1;
      next.disabled = chosen === document.numPages;
    };

    function showFallback() {
      if (pane.hidden) return;
      status.textContent = t('unavailable', 'PDF preview unavailable');
      fallback.hidden = false;
      previous.disabled = true;
      next.disabled = true;
      canvas.hidden = true;
    }
    const step = amount => {
      if (!document) return;
      pageNo = Math.max(1, Math.min(document.numPages, pageNo + amount));
      status.textContent = t('loadingPage', 'Loading page {page}…', {
        page: pageNo
      });
      previous.disabled = true;
      next.disabled = true;
      render().catch(showFallback);
    };
    previous.addEventListener('click', () => step(-1));
    next.addEventListener('click', () => step(1));
    window.addEventListener('resize', () => {
      if (pane.hidden || !document) return;
      cancelAnimationFrame(animation);
      animation = requestAnimationFrame(() => render().catch(showFallback));
    });

    function clear() {
      run++;
      job?.cancel();
      job = null;
      const old = loading;
      loading = null;
      document = null;
      canvas.width = 1;
      canvas.height = 1;
      pane.hidden = true;
      fallback.hidden = true;
      previous.disabled = true;
      next.disabled = true;
      if (old) void old.destroy().catch(() => { });
    }
    async function show(blob, url) {
      clear();
      const token = run;
      pane.hidden = false;
      pageNo = 1;
      canvas.hidden = false;
      fallback.href = url;
      status.textContent = t('loadingPreview', 'Loading PDF preview…');
      try {
        const {
          getDocument
        } = await loadPreviewLibrary();
        const bytes = await blob.arrayBuffer();
        if (token !== run) return;
        const target = getDocument({
          data: bytes,
          isEvalSupported: false
        });
        loading = target;
        const pdf = await target.promise;
        if (token !== run) return;
        document = pdf;
        await render(token);
      } catch (error) {
        if (token === run) {
          console.warn('Publisher PDF preview failed:', error);
          showFallback();
        }
      }
    }
    return {
      clear,
      show
    };
  }

  return {
    pdfPreview
  };
})();