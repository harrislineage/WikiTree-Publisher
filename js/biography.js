/**
 * WikiTree Publisher: Profile biography conversion
 *
 * Converts rendered WikiTree biographies and sources into book content.
 * Keeps useful formatting, citations, links, tables, images, and captions
 * while removing elements that do not belong in the publication.
 *
 * Copyright © 2026 Steve Harris - https://github.com/harrislineage
 * SPDX-License-Identifier: Apache-2.0
 */

(function () {
  'use strict';

  const SITE = 'https://www.wikitree.com/';

  function safeURL(value) {
    if (!value || value.startsWith('#')) return undefined;

    try {
      const url = new URL(value, SITE);
      return ['http:', 'https:'].includes(url.protocol)
        ? url.href
        : undefined;
    } catch {
      return undefined;
    }
  }

  function cleanDocument(html) {
    const doc = new DOMParser().parseFromString(html, 'text/html');

    doc.querySelectorAll([
      'script', 'style', 'iframe', 'object', 'embed',
      'form', 'input', 'button', 'noscript',
      '.projectbox', '.toc', '#toc',
      '.mw-editsection', '.mw-cite-backlink'
    ].join(',')).forEach(node => node.remove());

    // Identify WikiTree sticker containers without removing
    // ordinary biography images or authored tables.
    doc.querySelectorAll('div').forEach(node => {
      const style = node.style;

      if (
        style.width === '250px' &&
        style.float === 'right' &&
        style.display === 'flex' &&
        node.querySelector('.SMALL') &&
        node.querySelector('img')
      ) {
        node.remove();
      }
    });

    // Remove citation navigation, not citation content.
    doc.querySelectorAll('.references a[href^="#_ref"]').forEach(node => {
      node.remove();
    });

    // Remove section editing controls from biography headings.
    doc.querySelectorAll('h1, h2, h3, h4, h5, h6').forEach(heading => {
      heading.querySelectorAll('a').forEach(link => {
        const text = link.textContent.trim();

        if (/^\[?\s*edit\s*\]?$/i.test(text)) {
          link.remove();
        }
      });

      // Remove any brackets left around the editing control.
      const walker = doc.createTreeWalker(heading, NodeFilter.SHOW_TEXT);

      while (walker.nextNode()) {
        const node = walker.currentNode;

        node.nodeValue = node.nodeValue
          .replace(/\[\s*edit\s*\]/gi, '')
          .replace(/\[\s*\]/g, '');
      }
    });

    // Remove citation backlink arrows and their navigation links.
    doc.querySelectorAll('.references a').forEach(link => {
      const href = link.getAttribute('href') || '';
      const text = link.textContent.trim();

      if (
        /#_ref/i.test(href) ||
        /^[↑↩↵]+$/.test(text)
      ) {
        link.remove();
      }
    });

    // Remove standalone backlink arrows left in numbered sources.
    doc.querySelectorAll('.references li').forEach(item => {
      const walker = doc.createTreeWalker(item, NodeFilter.SHOW_TEXT);

      while (walker.nextNode()) {
        const node = walker.currentNode;

        node.nodeValue = node.nodeValue.replace(/^\s*[↑↩↵]+\s*/, '');
      }
    });

    return doc.body;
  }

  function inlineRuns(node, inherited = {}) {
    if (node.nodeType === 3) {
      const text = node.nodeValue.replace(/\s+/g, ' ');
      return text ? [{ text, ...inherited }] : [];
    }

    if (node.nodeType !== 1) return [];

    const tag = node.tagName.toLowerCase();
    const style = { ...inherited };

    if (['b', 'strong'].includes(tag)) style.bold = true;
    if (['i', 'em', 'cite'].includes(tag)) style.italics = true;
    if (tag === 'sup') style.sup = true;
    if (tag === 'sub') style.sub = true;
    if (tag === 'u') style.underline = true;
    if (['s', 'strike', 'del'].includes(tag)) style.strike = true;

    if (tag === 'a') {
      const url = safeURL(node.getAttribute('href'));
      if (url) style.url = url;
    }

    if (tag === 'br') return [{ text: '\n', ...style }];

    if (tag === 'img') {
      return [];
    }

    return Array.from(node.childNodes).flatMap(
      child => inlineRuns(child, style)
    );
  }

  function normalizeRuns(runs) {
    const result = runs.map(run => ({ ...run }));

    while (result.length) {
      result[0].text = result[0].text.trimStart();
      if (result[0].text) break;
      result.shift();
    }

    while (result.length) {
      const last = result[result.length - 1];
      last.text = last.text.trimEnd();
      if (last.text) break;
      result.pop();
    }

    return result;
  }

  function paragraph(runs, style = 'body', extra = {}) {
    runs = normalizeRuns(runs);

    if (style === 'bioHeading') {
      const text = runs.map(run => run.text).join('');
      const cleaned = text.replace(/\s*\[\s*\]\s*$/, '');
      let remove = text.length - cleaned.length;

      while (remove > 0 && runs.length) {
        const last = runs[runs.length - 1];

        if (last.text.length <= remove) {
          remove -= last.text.length;
          runs.pop();
        } else {
          last.text = last.text.slice(0, -remove);
          remove = 0;
        }
      }

      runs = normalizeRuns(runs);
    }

    if (!runs.length) return null;

    return {
      type: 'p',
      style,
      text: runs.map(run => run.text).join(''),
      runs,
      ...extra
    };
  }

  function captionText(node) {
    if (!node) return '';

    return normalizeRuns(inlineRuns(node))
      .map(run => run.text)
      .join('')
      .replace(/[ \t]*\n[ \t]*/g, '\n')
      .trim();
  }

  function imageBlock(node, caption = '') {
    const container = node.closest('table, figure');
    const float = container?.style.cssFloat || node.style.cssFloat;
    const align = (
      container?.getAttribute('align') ||
      node.getAttribute('align') ||
      container?.style.textAlign ||
      ''
    ).toLowerCase();

    const alignment = ['left', 'right'].includes(float)
      ? float
      : ['left', 'right', 'center'].includes(align)
        ? align
        : 'center';
    const src = safeURL(node.getAttribute('src'));
    if (!src) return null;

    return {
      type: 'image',
      alignment,
      src,
      url: safeURL(node.closest('a')?.getAttribute('href')),
      alt: node.getAttribute('alt') || '',
      width: Number(node.getAttribute('width')) || null,
      height: Number(node.getAttribute('height')) || null,
      caption
    };
  }

  function convert(html) {
    const body = cleanDocument(html);
    const blocks = [];

    function add(block) {
      if (block) blocks.push(block);
    }

    function walk(container, style = 'body', depth = 0) {
      let pending = [];

      function flush() {
        add(paragraph(pending, style));
        pending = [];
      }

      for (const node of container.childNodes) {
        if (node.nodeType === 3) {
          pending.push(...inlineRuns(node));
          continue;
        }

        if (node.nodeType !== 1) continue;

        const tag = node.tagName.toLowerCase();

        if (/^h[1-6]$/.test(tag)) {
          flush();

          add(paragraph(inlineRuns(node), 'bioHeading', {
            level: Number(tag[1])
          }));

        } else if (tag === 'p') {
          flush();
          walk(node, style, depth);

        } else if (tag === 'blockquote') {
          flush();
          walk(node, 'bioQuote', depth);

        } else if (tag === 'ul' || tag === 'ol') {
          flush();

          const references = node.classList.contains('references');
          const colonIndent = node.classList.contains('colon-indent');
          let number = Number(node.getAttribute('start')) || 1;

          for (const item of node.children) {
            if (item.tagName !== 'LI') continue;

            if (item.hasAttribute('value')) {
              number = Number(item.getAttribute('value'));
            }

            const marker = colonIndent
              ? ''
              : tag === 'ol'
                ? String(number++) + '. '
                : '\u2022 ';

            const runs = Array.from(item.childNodes)
              .filter(child =>
                !['UL', 'OL'].includes(child.tagName)
              )
              .flatMap(child => inlineRuns(child));

            if (!colonIndent || runs.some(run => run.text?.trim())) {
              add(paragraph(
                marker ? [{ text: marker }, ...runs] : runs,
                references ? 'bioSource' : 'bioList',
                { depth }
              ));
            }

            for (const nested of item.children) {
              if (['UL', 'OL'].includes(nested.tagName)) {
                const wrapper = document.createElement('div');
                wrapper.appendChild(nested.cloneNode(true));
                walk(wrapper, style, depth + 1);
              }
            }
          }
        } else if (tag === 'table') {
          flush();

          const rows = Array.from(node.rows);
          const images = node.querySelectorAll('img');

          // WikiTree Image templates commonly use a
          // single-column table containing image and caption.
          const imageTable =
            images.length === 1 &&
            rows.length <= 2 &&
            rows.every(row => row.cells.length === 1) &&
            !rows[0]?.textContent.trim();

          if (imageTable) {
            const caption = captionText(rows[1]);
            add(imageBlock(images[0], caption));
          } else {
            const tableRows = rows.map(row =>
              Array.from(row.cells).map(cell => ({
                runs: normalizeRuns(inlineRuns(cell)),
                header: cell.tagName === 'TH',
                colSpan: cell.colSpan,
                rowSpan: cell.rowSpan,
                images: Array.from(cell.querySelectorAll('img'))
                  .map(img => imageBlock(img))
                  .filter(Boolean)
              }))
            );

            if (tableRows.length) {
              add({
                type: 'table',
                rows: tableRows
              });
            }
          }

        } else if (tag === 'img') {
          flush();
          add(imageBlock(node));

        } else if (tag === 'figure') {
          flush();

          const caption =
            captionText(node.querySelector('figcaption'));

          const images = node.querySelectorAll('img');

          if (images.length) {
            images.forEach(img => add(imageBlock(img, caption)));
          } else {
            walk(node, style, depth);
          }

        } else if (['div', 'section', 'article', 'center'].includes(tag)) {
          flush();
          walk(node, style, depth);

        } else if (tag === 'hr') {
          flush();
          add({ type: 'rule' });

        } else if (node.querySelector('img')) {
          flush();
          node.querySelectorAll('img').forEach(img => add(imageBlock(img)));
          pending.push(...inlineRuns(node));

        } else {
          pending.push(...inlineRuns(node));
        }
      }

      flush();
    }

    walk(body);

    return blocks;
  }

  async function prepareImages(blocks, {
    signal,
    onProgress = () => { }
  } = {}) {
    const images = blocks.flatMap(block => {
      if (block.type === 'image') return [block];

      if (block.type === 'table') {
        return block.rows.flatMap(row =>
          row.flatMap(cell => cell.images || [])
        );
      }

      return [];
    });

    const cache = new Map();
    const total = new Set(images.map(image => image.src)).size;
    let completed = 0;

    for (const image of images) {
      signal?.throwIfAborted();

      if (!cache.has(image.src)) {
        try {
          const url = new URL(image.src);

          if (
            url.protocol !== 'https:' ||
            !['www.wikitree.com', 'wikitree.com'].includes(url.hostname)
          ) {
            throw new Error('Unsupported image origin.');
          }

          const response = await fetch(url.href, {
            credentials: 'omit',
            cache: 'no-store',
            signal
          });

          if (!response.ok) {
            throw new Error('Image returned HTTP ' + response.status);
          }

          const blob = await response.blob();

          if (!blob.type.startsWith('image/')) {
            throw new Error('Response is not an image.');
          }

          const bitmap = await createImageBitmap(blob);

          try {
            const scale = Math.min(
              1,
              1600 / Math.max(bitmap.width, bitmap.height)
            );

            const canvas = document.createElement('canvas');

            canvas.width = Math.max(1, Math.round(bitmap.width * scale));
            canvas.height = Math.max(1, Math.round(bitmap.height * scale));

            const ctx = canvas.getContext('2d');

            ctx.drawImage(bitmap, 0, 0, canvas.width, canvas.height);

            cache.set(image.src, {
              data: canvas.toDataURL('image/png'),
              pixelWidth: canvas.width,
              pixelHeight: canvas.height
            });

          } finally {
            bitmap.close();
          }

        } catch (error) {
          if (signal?.aborted) signal.throwIfAborted();

          console.warn('Publisher could not retrieve an image:', error);

          cache.set(image.src, {
            unavailable: true
          });
        }

        completed++;

        onProgress(
          completed,
          total,
          window.PublisherI18n?.t('biography.preparingImages', { completed, total }, 'Preparing biography images ({completed} of {total})...') ??
          ('Preparing biography images (' + completed + ' of ' + total + ')...')
        );
      }

      Object.assign(image, cache.get(image.src));
    }

    signal?.throwIfAborted();

    return images.filter(image => image.unavailable).length;
  }

  window.PublisherBiography = Object.freeze({
    convert,
    prepareImages
  });
})();
