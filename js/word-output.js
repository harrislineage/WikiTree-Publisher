/**
 * WikiTree Publisher: Word export
 *
 * Turns Publisher's prepared book layout into an editable Word document.
 * Uses the docx library to build the cover, table of contents, genealogy
 * entries, page footers, and index of people, then packages them as a .docx.
 *
 * Copyright © 2026 Steve Harris - https://github.com/harrislineage
 * SPDX-License-Identifier: Apache-2.0
 */

(function () {
  'use strict';
  const {
    ImageRun,
    AlignmentType,
    BorderStyle,
    Bookmark,
    Document,
    ExternalHyperlink,
    Footer,
    HeadingLevel,
    PageNumber,
    Packer,
    Paragraph,
    HeightRule,
    Table,
    TableCell,
    TableLayoutType,
    TableRow,
    TextRun,
    VerticalAlign,
    WidthType,
    SectionType,
    SimpleField,
    TabStopType,
    LeaderType,
    XmlComponent,
    XmlAttributeComponent,
    Run,
    VerticalAlignSection
  } = window.docx;

  const {
    PUBLISHER,
    FONT,
    LETTER,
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

  const t = (key, fallback, params = {}) => window.PublisherI18n?.t(key.includes('.') ? key : 'word.' + key, params, fallback) ?? fallback.replace(/\{(\w+)\}/g, (match, name) => params[name] ?? match);

  const wcolor = c => (c ?? '#151515').slice(1).toUpperCase();
  const wordBorder = () => ({
    style: BorderStyle.SINGLE,
    size: 4,
    color: '999999'
  });
  const NO = {
    style: BorderStyle.NONE,
    size: 0,
    color: 'FFFFFF'
  };
  const OFF = {
    top: NO,
    bottom: NO,
    left: NO,
    right: NO,
    insideVertical: NO,
    insideHorizontal: NO
  };
  let activeFont = FONT;
  const wt = (r, s) => new TextRun({
    ...(/[\r\n]/.test(r.text) ?
      {
        children: r.text.split(/\r\n|\r|\n/).flatMap(
          (line, index) => index ?
            [new XmlComponent('w:br'), line] :
            [line]
        )
      } :
      {
        text: r.text
      }),
    font: activeFont,
    size: Math.round(s.size * 2),
    bold: r.bold ?? s.bold,
    italics: r.italics ?? s.italics,
    superScript: !!r.sup,
    subScript: !!r.sub,
    ...(r.underline ? {
      underline: {
        type: 'single'
      }
    } : {}),
    ...(r.strike ? {
      strike: true
    } : {}),
    smallCaps: !!r.smallCaps,
    ...(r.url ? {
      color: '263F32'
    } : {
      color: wcolor(s.color)
    })
  });
  class FieldAttrs extends XmlAttributeComponent {
    xmlKeys = {
      type: 'w:fldCharType',
      dirty: 'w:dirty',
      space: 'xml:space'
    };
  }

  function fieldChar(type, dirty = false) {
    const node = new XmlComponent('w:fldChar');
    node.addChildElement(new FieldAttrs({
      type,
      ...(dirty ? {
        dirty: 'true'
      } : {})
    }));
    return node;
  }

  function fieldInstruction(text) {
    const node = new XmlComponent('w:instrText');
    node.addChildElement(new FieldAttrs({
      space: 'preserve'
    }));
    node.addChildElement(text);
    return node;
  }

  function fieldRun(node) {
    const r = new Run({});
    r.addChildElement(node);
    return r;
  }

  function fieldOpen(instr, cache = false) {
    return [fieldRun(fieldChar('begin', cache)), fieldRun(fieldInstruction(' ' + instr + ' ')),
    ...(cache ? [fieldRun(fieldChar('separate'))] : [])
    ];
  }
  const fieldClose = () => fieldRun(fieldChar('end'));
  const cleanField = x => x.replaceAll('\\', '／').replaceAll(':', '꞉').replaceAll('"', '”').replace(/[\r\n\t]/g, ' ');
  const xe = x => [...fieldOpen('XE "' + cleanField(x) + '"'), fieldClose()];

  function wordRuns(runs, s, indexLabels) {
    const seen = new Set();
    return runs.flatMap(r => {
      const t = wt(r, s);
      const child = r.url ? new ExternalHyperlink({
        link: r.url,
        children: [t]
      }) : t;
      const id = r.person?.id,
        label = indexLabels?.get(id);
      if (!label || seen.has(id)) return [child];
      seen.add(id);
      return [child, ...xe(label)];
    });
  }

  function wp(b, indexLabels, body = false) {
    const style = window.PublisherLayout.biographyHeadingStyle(b);
    const s = bookStyles[style] ?? bookStyles.body;
    let [l, t, r, a] = s.margin ?? [0, 0, 0, 0];
    if (b.style === 'bioList') {
      l += (b.depth || 0) * 18;
    }
    const children = wordRuns(asRun(b), s, indexLabels);
    const heading = ['heading', 'subheading', 'chartHeading', 'navTitle'].includes(b.style);
    return new Paragraph({
      spacing: {
        before: Math.round(t * (body ? 17 : 20)),
        after: Math.round(a * (body ? 17 : 20)),
        line: body ? 236 : 260
      },
      ...(s.align === 'center' ? {
        alignment: AlignmentType.CENTER
      } : {}),
      ...(heading ? {
        heading: b.style === 'subheading' ? HeadingLevel.HEADING_2 : HeadingLevel.HEADING_1
      } : {}),
      ...((heading || ['registerKidsIntro', 'label', 'bioHeading'].includes(b.style)) ? {
        keepNext: true
      } : {}),
      ...(b.pageBreak ? {
        pageBreakBefore: true
      } : {}),
      ...(l || r || s.firstIndent ? {
        indent: {
          left: Math.round(l * 20),
          right: Math.round(r * 20),
          ...((s.firstIndent ?? 0) < 0 ?
            {
              hanging: Math.round(-s.firstIndent * 20)
            } :
            {
              firstLine: Math.round((s.firstIndent ?? 0) * 20)
            })
        }
      } : {}),
      children: b.id?.startsWith('nav_') ? [new Bookmark({
        id: b.id,
        children
      })] : children
    });
  }

  function wordCover(book) {
    const parts = cover(book);
    return [
      new Paragraph({
        alignment: AlignmentType.CENTER,
        spacing: {
          before: 1010,
          after: 3250
        },
        children: wordRuns(asRun(parts[0]), bookStyles.masthead)
      }),
      ...(book.rootName ? [wp(para(t('common.genealogyOf', 'The Genealogy of'), 'coverPrefix'))] : []),
      new Paragraph({
        alignment: AlignmentType.CENTER,
        spacing: {
          after: 220,
          line: 1000,
          lineRule: 'atLeast'
        },
        children: wordRuns(asRun(parts[1]), {
          ...bookStyles.coverTitle,
          size: coverSize(parts[1].text)
        })
      }),
      new Paragraph({
        alignment: AlignmentType.CENTER,
        spacing: {
          after: book.rootName ? 4790 : 5300
        },
        children: wordRuns(asRun(parts[2]), bookStyles.coverSubtitle)
      }),
      wordRule(1440, true),
      wp(parts[3])
    ];
  }

  function wordRule(width, centered = false) {
    const available = centered ? 10080 : 7400;
    const remaining = available - width;
    const left = centered ? Math.floor(remaining / 2) : 0;
    const right = remaining - left;

    return new Paragraph({
      indent: {
        left,
        right
      },
      spacing: {
        before: 0,
        after: 180,
        line: 20,
        lineRule: 'exact'
      },
      border: {
        bottom: {
          style: BorderStyle.SINGLE,
          size: 4,
          color: '777777',
          space: 1
        }
      },
      children: [new TextRun({
        text: ' ',
        size: 2
      })]
    });
  }

  function wordNotice(book) {
    return [
      wordRule(880),
      ...about(book).map(b => wp(b))
    ];
  }

  function wordChart(block, indexLabels) {
    return [wp(para(block.title, 'chartHeading', {
      id: block.id,
      pageBreak: block.pageBreak
    })),
    new Table({
      width: {
        size: 100,
        type: WidthType.PERCENTAGE
      },
      layout: TableLayoutType.FIXED,
      borders: {
        top: wordBorder(),
        bottom: wordBorder(),
        left: wordBorder(),
        right: wordBorder(),
        insideHorizontal: wordBorder(),
        insideVertical: wordBorder()
      },
      columnWidths: block.cols.map(() => Math.floor(10080 / block.cols.length)),
      rows: chartGrid(block.cols).map(row => new TableRow({
        cantSplit: true,
        height: {
          value: 730,
          rule: HeightRule.ATLEAST
        },
        children: row.flatMap(x => x ? [new TableCell({
          rowSpan: x.span,
          verticalAlign: VerticalAlign.CENTER,
          margins: {
            top: 65,
            bottom: 65,
            left: 100,
            right: 100
          },
          children: [
            new Paragraph({
              children: wordRuns(chartRuns(x.card), {
                size: 9,
                bold: true
              }, indexLabels),
              spacing: {
                after: 40
              }
            }),
            ...(x.card.dates ? [new Paragraph({
              children: [wt({
                text: x.card.dates
              }, {
                size: 8
              })],
              spacing: {
                after: 0
              }
            })] : [])
          ]
        })] : [])
      }))
    })
    ];
  }

  function wordKids(rows, indexLabels) {
    const s = bookStyles.registerChild;
    const cell = (w, runs, alignment, id) => new TableCell({
      width: {
        size: w,
        type: WidthType.DXA
      },
      margins: {
        top: 10,
        bottom: 10,
        left: 0,
        right: 120
      },
      borders: OFF,
      children: [new Paragraph({
        alignment,
        spacing: {
          after: 70,
          line: 238
        },
        children: id?.startsWith('nav_') ?
          [new Bookmark({
            id,
            children: wordRuns(runs, s, indexLabels)
          })] : wordRuns(runs, s, indexLabels)
      })]
    });
    return new Table({
      width: {
        size: 10080,
        type: WidthType.DXA
      },
      layout: TableLayoutType.FIXED,
      borders: OFF,
      columnWidths: [540, 630, 8910],
      rows: rows.map(x => new TableRow({
        cantSplit: true,
        children: [
          cell(540, [{
            text: x.carry
          }], AlignmentType.RIGHT), cell(630, [{
            text: x.roman
          }], AlignmentType.RIGHT), cell(8910, x.runs, AlignmentType.LEFT, x.id)
        ]
      }))
    });
  }

  function biographyImageWord(b, maxWidth = 672) {
    const out = [];
    const url = b.url || b.src;

    if (b.data && b.pixelWidth && b.pixelHeight) {
      const width = Math.min(
        b.width || b.pixelWidth,
        maxWidth
      );

      const height = width * b.pixelHeight / b.pixelWidth;
      const scale = Math.min(1, 560 / height);

      const bytes = Uint8Array.from(
        atob(b.data.split(',')[1]),
        character => character.charCodeAt(0)
      );

      const image = new ImageRun({
        type: 'png',
        data: bytes,
        transformation: {
          width: Math.max(1, Math.round(width * scale)),
          height: Math.max(1, Math.round(height * scale))
        }
      });

      const child = url ?
        new ExternalHyperlink({
          link: url,
          children: [image]
        }) :
        image;

      out.push(new Paragraph({
        alignment: AlignmentType.CENTER,
        spacing: {
          before: 120,
          after: 60
        },
        keepNext: Boolean(b.caption),
        pageBreakBefore: Boolean(b.pageBreak),
        children: [child]
      }));

    } else {
      const text = b.alt ?
        t('common.imageUnavailableWithAlt', '[Image unavailable: {alt}]', {
          alt: b.alt
        }) :
        t('common.imageUnavailable', '[Image unavailable]');

      out.push(wp({
        type: 'p',
        style: 'bioCaption',
        text,
        runs: [{
          text,
          ...(url ? {
            url
          } : {})
        }],
        pageBreak: b.pageBreak
      }, undefined, true));
    }

    if (b.caption) {
      out.push(wp({
        type: 'p',
        style: 'bioCaption',
        text: b.caption
      }, undefined, true));
    }

    return out;
  }

  function biographyTableWord(b, labels) {
    const occupied = [];
    const rows = [];
    let columns = 0;

    for (const [r, row] of b.rows.entries()) {
      occupied[r] ||= [];

      const cells = [];
      let c = 0;

      for (const cell of row) {
        while (occupied[r][c]) c++;

        const colSpan = Math.max(1, cell.colSpan || 1);
        const rowSpan = Math.min(
          b.rows.length - r,
          Math.max(1, cell.rowSpan || 1)
        );

        cells.push({
          source: cell,
          column: c,
          colSpan,
          rowSpan
        });

        for (let y = r; y < r + rowSpan; y++) {
          occupied[y] ||= [];

          for (let x = c; x < c + colSpan; x++) {
            occupied[y][x] = true;
          }
        }

        c += colSpan;
        columns = Math.max(columns, c);
      }

      rows.push(cells);
    }

    if (!columns) return [];

    const columnWidth = Math.floor(10080 / columns);

    const tableRows = rows.map((row, r) => {
      const cells = [];
      const starts = new Map(
        row.map(item => [item.column, item])
      );

      for (let c = 0; c < columns;) {
        const item = starts.get(c);

        if (!item) {
          if (!occupied[r][c]) {
            cells.push(new TableCell({
              width: {
                size: columnWidth,
                type: WidthType.DXA
              },
              children: [new Paragraph('')]
            }));
          }

          c++;
          continue;
        }

        const cell = item.source;
        const children = [];

        if (cell.runs?.length) {
          children.push(new Paragraph({
            spacing: {
              after: 60
            },
            children: wordRuns(
              cell.runs, {
              ...bookStyles.body,
              size: 10,
              bold: Boolean(cell.header)
            },
              labels
            )
          }));
        }

        for (const image of cell.images || []) {
          children.push(...biographyImageWord(
            image,
            Math.max(
              16,
              columnWidth * item.colSpan / 15 - 16
            )
          ));
        }

        if (!children.length) {
          children.push(new Paragraph(''));
        }

        cells.push(new TableCell({
          width: {
            size: columnWidth * item.colSpan,
            type: WidthType.DXA
          },
          ...(item.colSpan > 1 ?
            {
              columnSpan: item.colSpan
            } : {}),
          ...(item.rowSpan > 1 ?
            {
              rowSpan: item.rowSpan
            } : {}),
          ...(cell.header ?
            {
              shading: {
                fill: 'EEEEEE'
              }
            } : {}),
          verticalAlign: VerticalAlign.TOP,
          children
        }));

        c += item.colSpan;
      }

      return new TableRow({
        children: cells
      });
    });

    const border = {
      style: BorderStyle.SINGLE,
      size: 4,
      color: 'AAAAAA'
    };

    const table = new Table({
      width: {
        size: 10080,
        type: WidthType.DXA
      },
      layout: TableLayoutType.FIXED,
      columnWidths: Array(columns).fill(columnWidth),
      margins: {
        top: 80,
        bottom: 80,
        left: 100,
        right: 100
      },
      borders: {
        top: border,
        bottom: border,
        left: border,
        right: border,
        insideHorizontal: border,
        insideVertical: border
      },
      rows: tableRows
    });

    const out = [];

    if (b.pageBreak) {
      out.push(new Paragraph({
        pageBreakBefore: true,
        keepNext: true,
        spacing: {
          before: 0,
          after: 0,
          line: 20,
          lineRule: 'exact'
        },
        children: [
          new TextRun({
            text: ' ',
            size: 2
          })
        ]
      }));
    }

    out.push(table);

    return out;
  }

  function biographyRuleWord(b) {
    return new Paragraph({
      pageBreakBefore: Boolean(b.pageBreak),
      spacing: {
        before: 160,
        after: 160,
        line: 20,
        lineRule: 'exact'
      },
      border: {
        bottom: {
          style: BorderStyle.SINGLE,
          size: 4,
          color: '888888',
          space: 1
        }
      },
      children: [
        new TextRun({
          text: ' ',
          size: 2
        })
      ]
    });
  }

  function biographySideImageWord(b, flow, labels) {
    const imageWidth = flow.imageWidth / 0.75;

    const imageTwips = Math.round(flow.imageWidth * 20);
    const gap = Math.round(flow.gap * 20);
    const textTwips = 10080 - imageTwips - gap;

    const imageCell = new TableCell({
      width: {
        size: imageTwips,
        type: WidthType.DXA
      },
      verticalAlign: VerticalAlign.TOP,
      children: biographyImageWord({
        ...b,
        pageBreak: false
      },
        imageWidth
      )
    });

    const gapCell = new TableCell({
      width: {
        size: gap,
        type: WidthType.DXA
      },
      children: [new Paragraph({
        children: []
      })]
    });

    const textCell = new TableCell({
      width: {
        size: textTwips,
        type: WidthType.DXA
      },
      verticalAlign: VerticalAlign.TOP,
      children: flow.paragraphs.map(block =>
        wp({
          ...block,
          pageBreak: false
        }, labels, true)
      )
    });

    const left = b.alignment === 'left';
    const border = {
      style: BorderStyle.NONE,
      size: 0
    };

    return new Table({
      width: {
        size: 10080,
        type: WidthType.DXA
      },
      layout: TableLayoutType.FIXED,
      columnWidths: left ?
        [imageTwips, gap, textTwips] :
        [textTwips, gap, imageTwips],
      margins: {
        top: 0,
        bottom: 0,
        left: 0,
        right: 0
      },
      borders: {
        top: border,
        bottom: border,
        left: border,
        right: border,
        insideHorizontal: border,
        insideVertical: border
      },
      rows: [
        new TableRow({
          children: left ?
            [imageCell, gapCell, textCell] :
            [textCell, gapCell, imageCell]
        })
      ]
    });
  }

  function wordBody(plan) {
    const consumed = new Set();
    const kids = [];
    const labels = new Map(plan.index.map(x => [x.id, x.label]));
    const out = [];

    const flush = () => {
      if (kids.length) {
        out.push(wordKids(kids, labels));
        kids.length = 0;
      }
    };

    for (const [i, b] of plan.blocks.entries()) {
      if (consumed.has(i)) continue;

      const breakBefore = i > 0 && !!b.startsChapter;

      if (b.style === 'registerChild') {
        if (breakBefore) {
          flush();
          out.push(new Paragraph({
            pageBreakBefore: true,
            spacing: {
              line: 20,
              lineRule: 'exact',
              before: 0,
              after: 0
            },
            children: [new TextRun({
              text: ' ',
              size: 2
            })]
          }));
        }

        kids.push(b);
        continue;
      }

      flush();

      if (b.type === 'chart') {
        out.push(...wordChart({
          ...b,
          pageBreak: i > 0
        }, labels));
      } else if (b.type === 'table') {
        out.push(...biographyTableWord({
          ...b,
          pageBreak: breakBefore
        }, labels));
      } else if (b.type === 'rule') {
        out.push(biographyRuleWord({
          ...b,
          pageBreak: breakBefore
        }));
      } else if (b.type === 'image') {
        const flow = window.PublisherLayout.biographyImageFlow(
          plan.blocks,
          i,
          activeFont
        );

        if (flow) {
          if (breakBefore) {
            out.push(new Paragraph({
              pageBreakBefore: true,
              spacing: {
                line: 20,
                lineRule: 'exact',
                before: 0,
                after: 0
              },
              children: [new TextRun({
                text: ' ',
                size: 2
              })]
            }));
          }

          out.push(biographySideImageWord(b, flow, labels));

          for (let offset = 1; offset <= flow.count; offset++) {
            consumed.add(i + offset);
          }

          continue;
        }

        out.push(...biographyImageWord({
          ...b,
          pageBreak: breakBefore
        }));
      } else {
        out.push(wp({
          ...b,
          pageBreak: breakBefore
        }, labels, true));
      }
    }

    flush();
    return out;
  }

  function wordContents(plan) {
    const s = bookStyles.tocLine;

    return plan.links.map(x => new Paragraph({
      keepLines: true,
      tabStops: [{
        type: TabStopType.RIGHT,
        position: 4850,
        leader: LeaderType.DOT
      }],
      spacing: {
        after: 105
      },
      children: [
        wt({
          text: x.title + '\t'
        }, s),
        new SimpleField(
          'PAGEREF ' + x.id + ' \\h',
          String(x.page)
        )
      ]
    }));
  }

  function wordIndex(plan) {
    if (!plan.index.length) return [];

    return plan.index.map((x, i) => {
      const cached = wt({
        text: x.label + '  ' + x.pages.join(', ')
      }, bookStyles.indexLine);

      return new Paragraph({
        keepLines: true,
        indent: {
          left: 180,
          hanging: 180
        },
        spacing: {
          after: 62,
          line: 235
        },
        children: [
          ...(i === 0
            ? fieldOpen('INDEX \\c "2" \\e "  "', true)
            : []),
          cached,
          ...(i === plan.index.length - 1
            ? [fieldClose()]
            : [])
        ]
      });
    });
  }

  const pageOptions = (l = 1080, r = 1080) => ({
    margin: {
      top: 1080,
      right: r,
      bottom: 1140,
      left: l
    },
    size: LETTER
  });
  async function makeWord(book, prepared) {
    const plan = await prepared;
    const previousFont = activeFont;
    activeFont = window.PublisherFonts.wordName(book.font);
    try {
      return new Document({
        styles: {
          default: {
            document: {
              run: {
                font: activeFont
              }
            }
          }
        },
        title: officialTitle(book),
        creator: PUBLISHER,
        sections: [{
          properties: {
            page: pageOptions()
          },
          children: wordCover(book)
        },
        {
          properties: {
            type: SectionType.NEXT_PAGE,
            page: pageOptions(),
            verticalAlign: VerticalAlignSection.BOTTOM
          },
          children: wordNotice(book)
        },
        ...(plan.links.length ? [
          {
            properties: {
              type: SectionType.NEXT_PAGE,
              page: pageOptions()
            },
            children: [
              wp(para(plan.tocTitle, 'navTitle'))
            ]
          },
          {
            properties: {
              type: SectionType.CONTINUOUS,
              page: pageOptions(),
              column: {
                count: 2,
                space: 360,
                equalWidth: true
              }
            },
            children: wordContents(plan)
          }
        ] : []),
        {
          properties: {
            type: SectionType.NEXT_PAGE,
            page: {
              ...pageOptions(),
              pageNumbers: {
                start: 1
              }
            }
          },
          children: wordBody(plan),
          footers: {
            default: new Footer({
              children: [
                new Paragraph({
                  tabStops: [{
                    type: TabStopType.RIGHT,
                    position: 10080
                  }],
                  children: [
                    wt({
                      text: book.title + '\t'
                    }, {
                      size: 9,
                      color: '#555555'
                    }),
                    new TextRun({
                      font: activeFont,
                      size: 18,
                      children: [PageNumber.CURRENT]
                    })
                  ]
                })
              ]
            })
          }
        },
        ...(plan.index.length ? [
          {
            properties: {
              type: SectionType.NEXT_PAGE,
              page: pageOptions()
            },
            children: [
              wp(para(t('common.indexOfPeople', 'Index of People'), 'navTitle'))
            ]
          },
          {
            properties: {
              type: SectionType.CONTINUOUS,
              page: pageOptions(),
              column: {
                count: 2,
                space: 360,
                equalWidth: true
              }
            },
            children: wordIndex(plan)
          }
        ] : [])
        ]
      });
    } finally {
      activeFont = previousFont;
    }
  }
  const asWord = async (book, prepared) => Packer.toBlob(await makeWord(book, prepared));

  window.PublisherWord = {
    makeWord,
    asWord
  };
})();