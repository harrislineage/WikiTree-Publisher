/**
 * WikiTree Publisher: Publication font catalog
 *
 * Lists the available publication typefaces and maps each font selection
 * to its files and to the names used in PDF and Word output.
 *
 * Copyright © 2026 Steve Harris - https://github.com/harrislineage
 * SPDX-License-Identifier: Apache-2.0
 */

(function () {
  'use strict';

  const families = [{
    id: 'eb-garamond',
    name: 'EB Garamond',
    type: 'serif'
  },
  {
    id: 'libre-baskerville',
    name: 'Libre Baskerville',
    type: 'serif'
  },
  {
    id: 'crimson-text',
    name: 'Crimson Text',
    type: 'serif'
  },
  {
    id: 'tex-gyre-pagella',
    name: 'TeX Gyre Pagella',
    type: 'serif',
    extension: 'otf'
  },
  {
    id: 'liberation-serif',
    name: 'Liberation Serif',
    type: 'serif'
  },
  {
    id: 'source-serif-4',
    name: 'Source Serif 4',
    type: 'serif'
  },
  {
    id: 'liberation-sans',
    name: 'Liberation Sans',
    type: 'sans'
  },
  {
    id: 'source-sans-3',
    name: 'Source Sans 3',
    type: 'sans'
  },
  {
    id: 'open-sans',
    name: 'Open Sans',
    type: 'sans'
  },
  {
    id: 'lato',
    name: 'Lato',
    type: 'sans'
  }
  ].map(family => Object.freeze({
    extension: 'ttf',
    ...family
  }));

  const DEFAULT = 'liberation-serif';

  const styles = Object.freeze({
    normal: 'Regular',
    bold: 'Bold',
    italics: 'Italic',
    bolditalics: 'BoldItalic'
  });

  function get(id) {
    if (id === 'serif') id = DEFAULT;
    if (id === 'sans') id = 'liberation-sans';

    return families.find(family => family.id === id) ||
      families.find(family => family.id === DEFAULT);
  }

  function filename(id, style = 'normal') {
    const family = get(id);

    if (!Object.hasOwn(styles, style)) {
      throw new Error('Unknown font style: ' + style);
    }

    return styles[style] + '.' + family.extension;
  }

  function path(id, style = 'normal') {
    const family = get(id);

    return window.PublisherAssets.url(
      'vendor/fonts/' + family.id + '/' + filename(family.id, style)
    );
  }

  function pdfName(id) {
    return get(id).name;
  }

  function wordName(id) {
    return get(id).name;
  }

  window.PublisherFonts = Object.freeze({
    DEFAULT,
    families: Object.freeze(families),
    styles,
    get,
    filename,
    path,
    pdfName,
    wordName
  });
})();