/**
 * WikiTree Publisher: PDF export
 *
 * Uses pdfmake to turn the book into a print-ready PDF. Loads the selected
 * font, lays out and paginates the book, and prepares the page and link
 * information shared with Word export.
 *
 * Copyright © 2026 Steve Harris - https://github.com/harrislineage
 * SPDX-License-Identifier: Apache-2.0
 */

(function () {
  'use strict';
  const pdfMake = window.pdfMake;
  const fonts = window.PublisherFonts;
  const t = (key, fallback, params = {}) => window.PublisherI18n?.t(key.includes('.') ? key : 'pdf.' + key, params, fallback) ?? fallback.replace(/\{(\w+)\}/g, (match, name) => params[name] ?? match);

  const {
    PUBLISHER,
    para,
    officialTitle,
    cover,
    about,
    bookStyles,
    asRun,
    chartGrid,
    chartRuns,
    coverSize
  } = window.PublisherLayout;

  const PDF_MARGINS = [54, 54, 54, 57];
  const loadedFonts = new Map();

  async function loadFont(id) {
    const family = fonts.get(id);

    function report(event, details = {}) {
      try {
        window.PublisherDiagnostics?.log(event, {
          stage: 'font_loading',
          font: family.id,
          ...details
        });
      } catch (_) {
        // Diagnostics must never interrupt font loading.
      }
    }

    if (!loadedFonts.has(family.id)) {
      report('font_family_started');

      const pending = (async () => {
        const vfs = {};
        const mapping = {};

        await Promise.all(
          Object.keys(fonts.styles).map(async style => {
            const url = fonts.path(family.id, style);
            const filename = family.id + '-' + fonts.filename(family.id, style);

            report('font_fetch_started', {
              resource: url
            });

            let response;

            try {
              response = await fetch(url);
            } catch (error) {
              report('font_fetch_failed', {
                resource: url,
                errorCode: 'FONT_NETWORK_ERROR',
                errorName: error?.name || 'UnknownError'
              });

              throw error;
            }

            report('font_http_response', {
              resource: url,
              status: response.status
            });

            if (!response.ok) {
              report('font_fetch_failed', {
                resource: url,
                status: response.status,
                errorCode: 'FONT_HTTP_ERROR'
              });

              throw new Error(
                'Unable to load font: ' + url + ' (HTTP ' + response.status + ')'
              );
            }

            let bytes;

            try {
              bytes = new Uint8Array(await response.arrayBuffer());
            } catch (error) {
              report('font_read_failed', {
                resource: url,
                errorCode: 'FONT_READ_ERROR',
                errorName: error?.name || 'UnknownError'
              });

              throw error;
            }

            const signature = String.fromCharCode(...bytes.subarray(0, 4));

            const isTTF = bytes[0] === 0 && bytes[1] === 1 &&
              bytes[2] === 0 && bytes[3] === 0;

            if (!isTTF && signature !== 'OTTO') {
              report('font_validation_failed', {
                resource: url,
                status: response.status,
                errorCode: 'INVALID_FONT_SIGNATURE',
                message: 'Bytes: ' + bytes.length +
                  '; Content-Type: ' +
                  (response.headers.get('content-type') || 'unknown') +
                  '; WAF: ' +
                  (response.headers.get('x-amzn-waf-action') || 'none')
              });

              throw new Error('Invalid font response: ' + url);
            }

            report('font_validation_success', {
              resource: url,
              message: 'Bytes: ' + bytes.length
            });

            try {
              let binary = '';

              for (let i = 0; i < bytes.length; i += 8192) {
                binary += String.fromCharCode(
                  ...bytes.subarray(i, i + 8192)
                );
              }

              vfs[filename] = btoa(binary);
              mapping[style] = filename;

            } catch (error) {
              report('font_encoding_failed', {
                resource: url,
                errorCode: 'FONT_ENCODING_ERROR',
                errorName: error?.name || 'UnknownError'
              });

              throw error;
            }
          })
        );

        try {
          pdfMake.addVirtualFileSystem(vfs);
          pdfMake.addFonts({
            [fonts.pdfName(family.id)]: mapping
          });

          report('font_registration_success');

        } catch (error) {
          report('font_registration_failed', {
            errorCode: 'FONT_REGISTRATION_ERROR',
            errorName: error?.name || 'UnknownError'
          });

          throw error;
        }
      })();

      loadedFonts.set(family.id, pending);

    } else {
      report('font_cache_hit');
    }

    try {
      await loadedFonts.get(family.id);
    } catch (error) {
      loadedFonts.delete(family.id);

      report('font_family_failed');

      throw error;
    }
  }

  const pdfStyles = Object.fromEntries(Object.entries(bookStyles).map(([key, s]) => [key, {
    fontSize: s.size,
    bold: !!s.bold,
    italics: !!s.italics,
    alignment: s.align ?? 'left',
    color: s.color ?? '#151515',
    margin: s.margin ?? [0, 0, 0, 0],
    leadingIndent: s.firstIndent ?? 0
  }]));
  // PDFMake has no CSS small-caps switch. Size only originally lowercase glyphs as small caps.
  function pdfRuns(runs, style) {
    return runs.flatMap(r => {
      const run = {
        text: r.text,
        ...(r.url ? {
          link: r.url,
          color: '#263f32'
        } : {}),
        ...(r.person ? {
          personKey: r.person.id
        } : {}),
        ...(r.sup ? {
          sup: true
        } : {}),
        ...(r.sub ? {
          sub: true
        } : {}),
        ...(r.italics ? {
          italics: true
        } : {}),
        ...(r.bold ? {
          bold: true
        } : {}),
        ...(r.underline || r.strike ? {
          decoration: [
            ...(r.underline ? ['underline'] : []),
            ...(r.strike ? ['lineThrough'] : [])
          ]
        } : {})
      };
      if (!r.smallCaps) return [run];
      return (r.text.match(/\p{Ll}+|[^\p{Ll}]+/gu) || [r.text]).map(piece => /^\p{Ll}/u.test(piece) ? {
        ...run,
        text: piece.toLocaleUpperCase(),
        fontSize: (bookStyles[style]?.size ?? 11) * 0.79
      } : {
        ...run,
        text: piece
      });
    });
  }
  const pdfP = (b) => {
    const style = window.PublisherLayout.biographyHeadingStyle(b);
    const margin = [...(bookStyles[style]?.margin ?? [0, 0, 0, 0])];

    if (b.style === 'bioList') {
      margin[0] += (b.depth || 0) * 18;
    }

    return {
      text: pdfRuns(asRun(b), style),
      style,
      margin,
      ...(b.id ? {
        id: b.id
      } : {}),
      ...(b.pageBreak ? {
        pageBreak: 'before'
      } : {})
    };
  };
  const pdfRule = (width = 70) => ({
    canvas: [{
      type: 'line',
      x1: 0,
      y1: 0,
      x2: width,
      y2: 0,
      lineWidth: 0.45,
      lineColor: '#777777'
    }]
  });

  function atCenter(node, y) {
    return {
      absolutePosition: {
        x: 54,
        y
      },
      columns: [{
        width: 504,
        stack: [node]
      }]
    };
  }

  function pdfCover(book) {
    const [m, title, s, d] = cover(book);
    return [
      atCenter(pdfP(m), 108),
      {
        absolutePosition: {
          x: 54,
          y: 286
        },
        columns: [{
          width: 504,
          stack: [
            ...(book.rootName ? [pdfP(para(t('common.genealogyOf', 'The Genealogy of'), 'coverPrefix'))] : []), {
              ...pdfP(title),
              margin: [18, 0, 18, 20],
              fontSize: coverSize(title.text)
            },
            pdfP(s)
          ]
        }]
      },
      {
        ...pdfRule(72),
        absolutePosition: {
          x: 270,
          y: 675
        }
      },
      atCenter(pdfP(d), 687)
    ];
  }

  function pdfNotice(book, top = 0) {
    return [{
      pageBreak: 'before',
      margin: [0, top, 0, 0],
      stack: [{
        ...pdfRule(44),
        margin: [0, 0, 0, 9]
      },
      ...about(book).map(pdfP)
      ]
    }];
  }

  function chartPDF(block) {
    const rows = chartGrid(block.cols).map(row => row.map(slot => slot ? {
      rowSpan: slot.span,
      stack: [{
        text: pdfRuns(chartRuns(slot.card), 'registerChild'),
        bold: true,
        fontSize: 9
      },
      ...(slot.card.dates ? [{
        text: slot.card.dates,
        fontSize: 8,
        margin: [0, 3, 0, 0]
      }] : [])
      ],
      margin: [5, 4, 5, 4]
    } : {}));
    return [{
      ...pdfP(para(block.title, 'chartHeading', {
        pageBreak: !!block.pageBreak,
        id: block.id
      }))
    },
    {
      table: {
        widths: block.cols.map(() => '*'),
        heights: () => 38,
        dontBreakRows: true,
        body: rows
      },
      layout: {
        paddingTop: () => 2,
        paddingBottom: () => 2,
        hLineColor: () => '#999999',
        vLineColor: () => '#999999',
        hLineWidth: () => 0.5,
        vLineWidth: () => 0.5
      }
    }
    ];
  }

  function registerChildPDF(b) {
    return {
      margin: [0, 0, 0, 5],
      table: {
        widths: [18, 31, '*'],
        dontBreakRows: true,
        body: [
          [{
            text: b.carry,
            fontSize: 10.25,
            alignment: 'right'
          }, {
            text: b.roman,
            fontSize: 10.25,
            alignment: 'right'
          },
          {
            text: pdfRuns(b.runs, 'registerChild'),
            id: b.id,
            fontSize: 10.25
          }
          ]
        ]
      },
      layout: {
        hLineWidth: () => 0,
        vLineWidth: () => 0,
        paddingTop: () => 0,
        paddingBottom: () => 0,
        paddingLeft: i => i === 0 ? 0 : 9,
        paddingRight: () => 0
      }
    };
  }

  function model(book) {
    const nav = [];
    const formal = book.formatKey === 'register' || book.formatKey === 'ngsq';
    const headed = new Set(book.blocks.filter(b => b.style === 'heading').map(b => b.generation));
    const linkedChildren = new Set();
    const people = new Map();
    const scan = r => {
      if (r.person) people.set(r.person.id, r.person);
    };
    const blocks = book.blocks.map((b, i) => {
      if (b.type === 'chart') {
        for (const column of b.cols)
          for (const card of column) scan(card);
        nav.push({
          id: 'nav_' + i,
          title: b.title + (b.chartNumber > 1 ? ' (' + b.chartNumber + ')' : '')
        });
        return {
          ...b,
          id: 'nav_' + i
        };
      }
      asRun(b).forEach(scan);
      if (b.style === 'heading') {
        nav.push({
          id: 'nav_' + i,
          title: b.text,
          generation: b.generation
        });
        return {
          ...b,
          id: 'nav_' + i,
          startsChapter: formal && !!b.generation
        };
      }
      const g = b.listedGeneration;
      if (formal && g && !headed.has(g) && !linkedChildren.has(g)) {
        linkedChildren.add(g);
        nav.push({
          id: 'nav_' + i,
          title: t('generationListedWithParents', 'Generation {generation} (listed with parents)', {
            generation: g
          }),
          generation: g
        });
        return {
          ...b,
          id: 'nav_' + i
        };
      }
      return {
        ...b,
        id: 'blk_' + i
      };
    });
    const base = x => x.surname && x.given ? x.surname + ', ' + x.given : x.name;
    const same = new Map();
    for (const x of people.values()) {
      const key = base(x).normalize('NFC').toLocaleLowerCase();
      if (!same.has(key)) same.set(key, []);
      same.get(key).push(x);
    }
    const entries = [...same.values()].flatMap(dupes => dupes.map(x => {
      const dis = dupes.length > 1 ? x.lifespan : '';
      const needKey = dupes.length > 1 && (!dis || dupes.some(y => y.id !== x.id && y.lifespan === dis));
      return {
        ...x,
        label: base(x) + (dis ? ' (' + dis + ')' : '') + (needKey ? ' [' + (x.key || x.id) + ']' : '')
      };
    })).sort((a, b) => a.label.localeCompare(b.label, 'en', {
      sensitivity: 'base',
      numeric: true
    }) || a.id.localeCompare(b.id));
    if (formal) nav.sort((a, b) => a.generation - b.generation);
    return {
      blocks,
      nav,
      entries
    };
  }

  function biographyImagePDF(b, maxWidth = 504) {
    const stack = [];
    const url = b.url || b.src;

    if (b.data && b.pixelWidth && b.pixelHeight) {
      const width = Math.min(
        (b.width || b.pixelWidth) * 0.75,
        maxWidth
      );

      const height = width * b.pixelHeight / b.pixelWidth;
      const scale = Math.min(1, 420 / height);

      stack.push({
        image: b.data,
        width: width * scale,
        alignment: 'center',
        ...(url ? {
          link: url
        } : {})
      });
    } else {
      stack.push({
        text: b.alt ?
          t('common.imageUnavailableWithAlt', '[Image unavailable: {alt}]', {
            alt: b.alt
          }) :
          t('common.imageUnavailable', '[Image unavailable]'),
        style: 'bioCaption',
        ...(url ? {
          link: url
        } : {})
      });
    }

    if (b.caption) {
      stack.push({
        text: b.caption,
        style: 'bioCaption'
      });
    }

    return {
      stack,
      unbreakable: true,
      margin: [0, 6, 0, 8],
      ...(b.id ? {
        id: b.id
      } : {}),
      ...(b.pageBreak ? {
        pageBreak: 'before'
      } : {})
    };
  }

  function biographyTablePDF(b) {
    const body = [];
    const occupied = [];
    let columns = 0;

    for (const [r, row] of b.rows.entries()) {
      body[r] ||= [];
      occupied[r] ||= [];

      let c = 0;

      for (const cell of row) {
        while (occupied[r][c]) c++;

        const colSpan = Math.max(1, cell.colSpan || 1);
        const rowSpan = Math.min(
          b.rows.length - r,
          Math.max(1, cell.rowSpan || 1)
        );

        body[r][c] = {
          source: cell,
          colSpan,
          rowSpan
        };

        for (let y = r; y < r + rowSpan; y++) {
          body[y] ||= [];
          occupied[y] ||= [];

          for (let x = c; x < c + colSpan; x++) {
            occupied[y][x] = true;

            if (y !== r || x !== c) {
              body[y][x] = {};
            }
          }
        }

        c += colSpan;
        columns = Math.max(columns, c);
      }
    }

    if (!columns) return [];

    const cellWidth = Math.max(12, 504 / columns - 12);

    const rows = body.map(row =>
      Array.from({
        length: columns
      }, (_, c) => {
        const item = row[c];

        if (!item?.source) return {};

        const cell = item.source;
        const stack = [];

        if (cell.runs?.length) {
          stack.push({
            text: pdfRuns(cell.runs, 'body'),
            bold: Boolean(cell.header),
            fontSize: 10
          });
        }

        for (const image of cell.images || []) {
          stack.push(
            biographyImagePDF(
              image,
              cellWidth * item.colSpan
            )
          );
        }

        if (!stack.length) stack.push({
          text: ''
        });

        return {
          stack,
          ...(item.colSpan > 1 ?
            {
              colSpan: item.colSpan
            } : {}),
          ...(item.rowSpan > 1 ?
            {
              rowSpan: item.rowSpan
            } : {}),
          ...(cell.header ?
            {
              fillColor: '#eeeeee'
            } : {})
        };
      })
    );

    return [{
      table: {
        widths: Array(columns).fill('*'),
        body: rows
      },
      layout: {
        hLineWidth: () => 0.5,
        vLineWidth: () => 0.5,
        hLineColor: () => '#aaaaaa',
        vLineColor: () => '#aaaaaa',
        paddingLeft: () => 5,
        paddingRight: () => 5,
        paddingTop: () => 4,
        paddingBottom: () => 4
      },
      margin: [0, 6, 0, 8],
      ...(b.id ? {
        id: b.id
      } : {}),
      ...(b.pageBreak ? {
        pageBreak: 'before'
      } : {})
    }];
  }

  function biographyRulePDF(b) {
    return {
      canvas: [{
        type: 'line',
        x1: 0,
        y1: 0,
        x2: 504,
        y2: 0,
        lineWidth: 0.5,
        lineColor: '#888888'
      }],
      margin: [0, 8, 0, 8],
      ...(b.id ? {
        id: b.id
      } : {}),
      ...(b.pageBreak ? {
        pageBreak: 'before'
      } : {})
    };
  }

  function pdfBody(book, m, firstBreak = false) {
    const consumed = new Set();

    return m.blocks.flatMap((b, i) => {
      if (consumed.has(i)) return [];
      if (b.type === 'chart') return chartPDF({
        ...b,
        pageBreak: firstBreak || i !== 0
      });
      if (b.type === 'table') {
        return biographyTablePDF({
          ...b,
          pageBreak: i === 0 && firstBreak
        });
      }

      if (b.type === 'rule') {
        return [biographyRulePDF({
          ...b,
          pageBreak: i === 0 && firstBreak
        })];
      }

      if (b.type === 'image') {
        const flow = window.PublisherLayout.biographyImageFlow(
          m.blocks,
          i,
          fonts.wordName(book.font)
        );

        if (flow) {
          const imageWidth = flow.imageWidth;

          const image = {
            ...biographyImagePDF(b, imageWidth),
            width: imageWidth,
            margin: [0, 0, 0, 0]
          };

          const narrative = {
            width: '*',
            stack: flow.paragraphs.map(block => pdfP(block))
          };

          for (let offset = 1; offset <= flow.count; offset++) {
            consumed.add(i + offset);
          }

          return [{
            columns: b.alignment === 'left' ?
              [image, narrative] :
              [narrative, image],
            columnGap: flow.gap,
            margin: [0, 6, 0, 8],
            ...(i === 0 && firstBreak ?
              {
                pageBreak: 'before'
              } :
              {})
          }];
        }

        return [biographyImagePDF({
          ...b,
          pageBreak: i === 0 && firstBreak
        })];
      }

      if (b.style === 'registerChild') return [registerChildPDF(b)];
      const node = pdfP({
        ...b,
        pageBreak: (i === 0 && firstBreak) || m.headingBreaks?.has(b.id)
      });
      // Keep a generation heading with at least the beginning of its first entry.
      if (b.style === 'heading') node.headlineLevel = i > 0 && b.startsChapter ? 3 : 1;
      if (['subheading', 'registerKidsIntro', 'label', 'bioHeading'].includes(b.style)) node.headlineLevel = 2;
      if ((b.style === 'registerMain' || b.style === 'registerMore') && b.text.length < 2600)
        return [{
          unbreakable: true,
          stack: [node]
        }];
      return [node];
    });
  }

  function styleDoc(book, content, frontCount = 0, showFooter = false) {
    return {
      pageSize: 'LETTER',
      pageMargins: PDF_MARGINS,
      defaultStyle: {
        font: fonts.pdfName(book.font),
        fontSize: 11,
        lineHeight: 1.12
      },
      info: {
        title: officialTitle(book),
        creator: PUBLISHER
      },
      styles: pdfStyles,
      content,
      pageBreakBefore: (current, following, _, previous) => {
        // A natural page advance already supplies the chapter break. Forcing a
        // second break there can leave an empty numbered sheet.
        if (current.headlineLevel === 3) {
          const top = current.startPosition?.top;
          const firstLine = PDF_MARGINS[1] + bookStyles.heading.margin[1];
          return previous.length > 0 && (top === undefined || top > firstLine + 0.5);
        }
        if (!current.headlineLevel || !previous.length) {
          return false;
        }

        // A sequence of headings must be followed by actual content.
        const hasContent = following.some(node =>
          !node.headlineLevel &&
          (
            node.text !== undefined ||
            node.table ||
            node.image ||
            node.columns ||
            node.stack ||
            node.ul ||
            node.ol
          )
        );

        return !hasContent;
      },
      ...(showFooter ? {
        footer: (page, count) => page <= frontCount ? null : {
          margin: [54, 17, 54, 0],
          columns: [{
            text: book.title,
            width: '*',
            fontSize: 9,
            color: '#555555'
          }, {
            text: (page - frontCount) + ' / ' + (count - frontCount),
            width: 75,
            fontSize: 9,
            alignment: 'right',
            color: '#555555'
          }]
        }
      } : {})
    };
  }
  const layouts = definition => new Promise((resolve, reject) => {
    try {
      pdfMake.createPdf(definition)._getPages({}, resolve);
    } catch (e) {
      reject(e);
    }
  });
  async function measureNotice(book) {
    const nodes = pdfNotice(book);

    delete nodes[0].pageBreak;

    const pages = await layouts(styleDoc(book, nodes));

    if (pages.length !== 1) return 0;

    let bottom = PDF_MARGINS[1];

    for (const {
      type,
      item
    }
      of pages[0].items) {
      if (type === 'line') {
        bottom = Math.max(
          bottom,
          item.y + item.getHeight()
        );
      }
    }

    const pageBottom = 792 - PDF_MARGINS[3];
    const finalMargin = bookStyles.colophon.margin[3];

    return Math.max(0, pageBottom - bottom - finalMargin);
  }
  const formatIndex = (pageList, frontCount) => pageList.map(page => ({
    text: String(page),
    linkToPage: page + frontCount
  }))
    .flatMap((a, i) => i ? [{
      text: ', '
    }, a] : [a]);
  async function makePlan(book) {
    window.PublisherWorkerProgress?.('fonts');
    await loadFont(book.font);
    window.PublisherWorkerProgress?.('layout');
    const data = model(book);
    const headingBreaks = new Set();
    data.headingBreaks = headingBreaks;

    const isHeading = block =>
      block?.type === 'p' && ['heading', 'subheading', 'bioHeading',
        'registerKidsIntro', 'label'
      ].includes(block.style);

    let pages;

    while (true) {
      pages = await layouts(styleDoc(book, pdfBody(book, data)));

      const positions = new Map();

      pages.forEach((page, index) => {
        for (const {
          type,
          item
        }
          of page.items) {
          if (type === 'line' && item.id && !positions.has(item.id)) {
            positions.set(item.id, index + 1);
          }
        }
      });

      let changed = false;

      for (let i = 0; i < data.blocks.length; i++) {
        const first = data.blocks[i];

        if (!isHeading(first)) continue;

        let next = i + 1;

        while (next < data.blocks.length &&
          isHeading(data.blocks[next])) {
          next++;
        }

        const content = data.blocks[next];

        if (content?.type === 'p') {
          const headingPage = positions.get(first.id);
          const contentPage = positions.get(content.id);

          if (headingPage && contentPage &&
            contentPage > headingPage &&
            !headingBreaks.has(first.id)) {
            headingBreaks.add(first.id);
            changed = true;
            break;
          }
        }

        i = next - 1;
      }

      if (!changed) break;
    }
    window.PublisherWorkerProgress?.('index');
    const headingPages = new Map();
    const personPages = new Map();
    for (const [i, page] of pages.entries()) {
      for (const {
        type,
        item
      }
        of page.items) {
        if (type !== 'line') continue;
        if (item.id && !headingPages.has(item.id)) headingPages.set(item.id, i + 1);
        for (const inline of item.inlines || [])
          if (inline.personKey) {
            if (!personPages.has(inline.personKey)) personPages.set(inline.personKey, new Set());
            personPages.get(inline.personKey).add(i + 1);
          }
      }
    }
    const chart = book.formatKey === 'pedigree',
      multiChart = chart && data.nav.length > 1;
    const formal = ['register', 'ngsq'].includes(book.formatKey);
    const toc = multiChart || !chart && (formal || pages.length >= 8);
    const links = toc ? data.nav.filter(x => headingPages.has(x.id)).map(x => ({
      ...x,
      page: headingPages.get(x.id)
    })) : [];
    const index = (!chart || multiChart) ? data.entries.filter(x => personPages.has(x.id)).map(x => ({
      ...x,
      pages: [...personPages.get(x.id)]
    })) : [];
    const result = {
      ...data,
      links,
      index,
      tocTitle: chart ?
        t('listOfCharts', 'List of Charts') :
        t('contents', 'Contents'),
      bodyPages: pages.length,
      blockPages: headingPages,
      indexPages: new Map()
    };
    result.tocColumns = await paginateTOC(book, result);
    result.indexColumns = await paginateIndex(book, result);
    const indexNodes = indexPDF(result, 0);
    if (indexNodes.length) delete indexNodes[0].pageBreak;
    const indexLayout = indexNodes.length ? await layouts(styleDoc(book, indexNodes)) : [];
    indexLayout.forEach((page, i) => page.items.forEach(({
      type,
      item
    }) => {
      if (type === 'line' && item.id?.startsWith('index_') && !result.indexPages.has(item.id)) result.indexPages.set(item.id, i + 1);
    }));
    result.printedPages = pages.length + indexLayout.length;
    return result;
  }
  const TOC_GAP = 18;
  const TOC_WIDTH = (
    612 - PDF_MARGINS[0] - PDF_MARGINS[2] - TOC_GAP
  ) / 2;

  function tocEntryPDF(x) {
    return {
      columns: [{
        text: x.title,
        linkToDestination: x.id,
        width: '*'
      }, {
        text: String(x.page),
        linkToDestination: x.id,
        width: 37,
        alignment: 'right'
      }],
      columnGap: 6,
      style: 'tocLine',
      unbreakable: true
    };
  }

  async function paginateTOC(book, plan) {
    if (!plan.links.length) return [];

    const entries = plan.links.map(tocEntryPDF);

    const definition = styleDoc(book, entries);
    definition.pageSize = {
      width: TOC_WIDTH + PDF_MARGINS[0] + PDF_MARGINS[2],
      height: 792
    };

    // Measure each entry at its actual column width.
    // Use temporary identifiers only for this measurement.
    entries.forEach((entry, i) => {
      entry.columns[0].id = 'toc_measure_' + i;
    });

    const measured = await layouts(definition);
    const heights = new Map();

    for (const page of measured) {
      for (const { type, item } of page.items) {
        if (type !== 'line' || !item.id?.startsWith('toc_measure_')) {
          continue;
        }

        heights.set(
          item.id,
          (heights.get(item.id) || 0) + item.getHeight()
        );
      }
    }

    const heading = await layouts(styleDoc(book, [
      pdfP(para(plan.tocTitle, 'navTitle'))
    ]));

    let headingBottom = PDF_MARGINS[1];

    for (const { type, item } of heading[0].items) {
      if (type === 'line') {
        headingBottom = Math.max(
          headingBottom,
          item.y + item.getHeight()
        );
      }
    }

    const headingHeight =
      headingBottom - PDF_MARGINS[1] +
      bookStyles.navTitle.margin[3];

    const available =
      792 - PDF_MARGINS[1] - PDF_MARGINS[3];

    const heightOf = i =>
      Math.max(
        heights.get('toc_measure_' + i) || 0,
        bookStyles.tocLine.size * 1.4
      ) + bookStyles.tocLine.margin[3] + 2;

    const pages = [];
    let i = 0;

    while (i < entries.length) {
      const capacity = available -
        (pages.length === 0 ? headingHeight : 0) - 12;

      const columns = [[], []];

      for (const column of columns) {
        let used = 0;

        while (i < entries.length) {
          const height = heightOf(i);

          if (column.length && used + height > capacity) {
            break;
          }

          column.push(i++);
          used += height;
        }
      }

      pages.push(columns);
    }

    // Balance the final page without changing reading order.
    const remaining = pages.at(-1).flat();

    if (remaining.length > 1) {
      const total = remaining.reduce(
        (sum, i) => sum + heightOf(i), 0
      );

      let best = 1;
      let difference = Infinity;
      let leftHeight = 0;

      for (let j = 1; j < remaining.length; j++) {
        leftHeight += heightOf(remaining[j - 1]);

        const delta = Math.abs(total - 2 * leftHeight);

        if (delta < difference) {
          difference = delta;
          best = j;
        }
      }

      pages[pages.length - 1] = [
        remaining.slice(0, best),
        remaining.slice(best)
      ];
    }

    return pages;
  }

  function tocPDF(plan) {
    if (!plan.links.length) return [];

    return plan.tocColumns.flatMap((columns, page) => [
      ...(page === 0 ? [
        pdfP(para(plan.tocTitle, 'navTitle', {
          pageBreak: true
        }))
      ] : []),

      {
        ...(page > 0 ? { pageBreak: 'before' } : {}),
        columnGap: TOC_GAP,
        columns: columns.map(column => ({
          width: TOC_WIDTH,
          stack: column.map(i => tocEntryPDF(plan.links[i]))
        }))
      }
    ]);
  }
  const INDEX_GAP = 18;
  const INDEX_WIDTH = (612 - PDF_MARGINS[0] -
    PDF_MARGINS[2] - INDEX_GAP) / 2;

  function indexEntryPDF(x, i, frontCount) {
    return {
      id: 'index_' + i,
      text: [
        { text: x.label + '  ' },
        ...formatIndex(x.pages, frontCount)
      ],
      style: 'indexLine',
      margin: [9, 0, 0, bookStyles.indexLine.margin[3]],
      leadingIndent: -9
    };
  }

  async function paginateIndex(book, plan) {
    if (!plan.index.length) return [];

    const entries = plan.index.map((x, i) =>
      indexEntryPDF(x, i, 0)
    );

    const definition = styleDoc(book, entries);

    definition.pageSize = {
      width: INDEX_WIDTH + PDF_MARGINS[0] + PDF_MARGINS[2],
      height: 792
    };

    const measured = await layouts(definition);
    const heights = new Map();

    for (const page of measured) {
      for (const { type, item } of page.items) {
        if (type !== 'line' || !item.id) continue;

        heights.set(
          item.id,
          (heights.get(item.id) || 0) + item.getHeight()
        );
      }
    }

    const heading = await layouts(styleDoc(book, [
      pdfP(para(t('common.indexOfPeople', 'Index of People'), 'navTitle'))
    ]));

    let headingBottom = PDF_MARGINS[1];

    for (const { type, item } of heading[0].items) {
      if (type === 'line') {
        headingBottom = Math.max(
          headingBottom,
          item.y + item.getHeight()
        );
      }
    }

    const headingHeight = headingBottom -
      PDF_MARGINS[1] + bookStyles.navTitle.margin[3];

    const available = 792 -
      PDF_MARGINS[1] - PDF_MARGINS[3];

    const spacing = bookStyles.indexLine.margin[3];
    const pages = [];

    let i = 0;

    while (i < entries.length) {
      const capacity = available -
        (pages.length === 0 ? headingHeight : 0) - 2;

      const columns = [[], []];

      for (const column of columns) {
        let used = 0;

        while (i < entries.length) {
          const height = (
            heights.get('index_' + i) || 0
          ) + spacing;

          if (column.length && used + height > capacity) {
            break;
          }

          column.push(i++);
          used += height;
        }
      }

      pages.push(columns);
    }

    // Balance the final page by measured entry height.
    const last = pages[pages.length - 1];
    const remaining = last.flat();

    if (remaining.length > 1) {
      const heightOf = i =>
        (heights.get('index_' + i) || 0) + spacing;

      const total = remaining.reduce(
        (sum, i) => sum + heightOf(i), 0
      );

      let best = 1;
      let difference = Infinity;
      let leftHeight = 0;

      for (let j = 1; j < remaining.length; j++) {
        leftHeight += heightOf(remaining[j - 1]);

        const delta = Math.abs(total - 2 * leftHeight);

        if (delta < difference) {
          difference = delta;
          best = j;
        }
      }

      pages[pages.length - 1] = [
        remaining.slice(0, best),
        remaining.slice(best)
      ];
    }

    return pages;
  }

  function indexPDF(plan, frontCount) {
    if (!plan.index.length) return [];

    return plan.indexColumns.flatMap((columns, page) => [
      ...(page === 0 ? [{
        ...pdfP(para(t('common.indexOfPeople', 'Index of People'), 'navTitle', {
          pageBreak: true
        })),
        id: 'people_index'
      }] : []),

      {
        ...(page > 0 ? { pageBreak: 'before' } : {}),
        columnGap: INDEX_GAP,
        columns: columns.map(column => ({
          width: INDEX_WIDTH,
          stack: column.map(i =>
            indexEntryPDF(plan.index[i], i, frontCount)
          )
        }))
      }
    ]);
  }

  function pdfDefinition(
    book,
    plan,
    frontCount = 0,
    noticeTop = 0
  ) {
    return styleDoc(book, [
      ...pdfCover(book),
      ...pdfNotice(book, noticeTop),
      ...tocPDF(plan),
      ...pdfBody(book, plan, true),
      ...indexPDF(plan, frontCount)
    ], frontCount, true);
  }
  const defaultPlan = makePlan;
  async function asPDF(book, prepared) {
    await loadFont(book.font);

    const plan = await (prepared ?? defaultPlan(book));
    const noticeTop = await measureNotice(book);

    const frontCount = (
      await layouts(styleDoc(book, [
        ...pdfCover(book),
        ...pdfNotice(book, noticeTop),
        ...tocPDF(plan)
      ]))
    ).length;

    return new Promise((ok, fail) => {
      try {
        pdfMake.createPdf(
          pdfDefinition(book, plan, frontCount, noticeTop)
        ).getBlob(ok);
      } catch (e) {
        fail(e);
      }
    });
  }

  window.PublisherPDF = {
    makePlan,
    pdfDefinition,
    asPDF
  };
})();