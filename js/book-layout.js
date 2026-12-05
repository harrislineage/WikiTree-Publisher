(function () {
  'use strict';
  // Shared cover, notice and typesetting for PDF and Word.
  const PUBLISHER = 'WikiTree Publisher';
  const SITE = 'https://www.wikitree.com/';
  const FONT = 'Times New Roman';
  const LETTER = { width: 12240, height: 15840 };
  const para = (text, style = 'body', extra = {}) => ({ type: 'p', text, style, ...extra });
  const metadata = b => b.date + ' · ' + b.format + ' · ' + b.generations + ' generation' + (b.generations === 1 ? '' : 's');
  const officialTitle = b => b.title;
  const note = [
    'This publication was created using genealogical information from WikiTree, a free, collaborative family tree dedicated to connecting the human family through shared research and documented family history.',
    'Unlike traditional family trees maintained by individuals, WikiTree brings together genealogists, historians, and family researchers from around the world to build a single, shared family tree.',
    'The information in this publication reflects the research available at the time of its creation. As new historical records are discovered and additional research is conducted, the information on WikiTree may continue to evolve.'
  ];
  const cover = b => [
    para('WIKITREE FAMILY HISTORIES', 'masthead'), para(b.rootName || b.title, 'coverTitle'), para(b.subtitle, 'coverSubtitle'),
    para(b.month, 'coverDate')];
  const about = b => [
    para('About This Publication', 'noticeTitle'), ...note.map(x => para(x, 'noticeText')),
    para('', 'noticeBrand', { runs: [{ text: 'WikiTree', bold: true }, { text: ' · ' }, { text: 'Where genealogists collaborate', italics: true }] }),
    para('www.WikiTree.com', 'noticeLink', { runs: [{ text: 'www.WikiTree.com', url: SITE }] }),
    para(metadata(b), 'colophon')
  ];
  const bookStyles = {
    bioHeading: { size: 11, bold: true, margin: [0, 10, 0, 5] },
    bioSubheading: { size: 10.5, bold: true, italics: true, margin: [0, 8, 0, 4] },
    bioMinorHeading: { size: 10, italics: true, margin: [0, 6, 0, 4] },
    bioQuote: { size: 11, margin: [24, 3, 24, 8] },
    bioList: { size: 11, margin: [18, 0, 0, 5] },
    bioSource: { size: 10, margin: [36, 0, 0, 5], firstIndent: -18 },
    bioCaption: { size: 9, italics: true, align: 'center', margin: [0, 3, 0, 8] },
    masthead: { size: 11, bold: true, align: 'center', color: '#333333' },
    coverPrefix: { size: 22, align: 'center', color: '#111111', margin: [0, 0, 0, 8] },
    coverTitle: { size: 46, align: 'center', color: '#111111', margin: [62, 0, 62, 0] },
    coverSubtitle: { size: 19, italics: true, align: 'center' },
    coverDate: { size: 11, align: 'center', color: '#333333' },
    noticeTitle: { size: 12, bold: true, margin: [0, 0, 0, 8] }, noticeText: { size: 10, margin: [0, 0, 0, 7] },
    noticeBrand: { size: 10, margin: [0, 6, 0, 2] }, noticeLink: { size: 10, margin: [0, 0, 0, 7] },
    colophon: { size: 9, color: '#555555', margin: [0, 9, 0, 0] },
    heading: { size: 19, bold: true, margin: [0, 12, 0, 9] }, subheading: { size: 12, bold: true, margin: [0, 12, 0, 5] },
    body: { size: 11, margin: [0, 0, 0, 6] }, spouse: { size: 11, margin: [20, 0, 0, 5] },
    label: { size: 11, bold: true, margin: [22, 5, 0, 4] }, child: { size: 10.5, margin: [42, 0, 0, 5] },
    registerMain: { size: 11.5, margin: [0, 13, 0, 6] }, registerMore: { size: 11.5, margin: [0, 0, 0, 5], firstIndent: 18 },
    registerKidsIntro: { size: 10.5, italics: true, margin: [32, 3, 0, 4] }, registerChild: { size: 10.25, margin: [0, 0, 0, 5] },
    chartHeading: { size: 17, bold: true, margin: [0, 0, 0, 12] }, indexLine: { size: 10.5, margin: [0, 0, 0, 4] },
    tocLine: { size: 11.5, margin: [0, 0, 0, 6] }, navTitle: { size: 23, bold: true, margin: [0, 0, 0, 16] }
  };
  function biographyHeadingStyle(block) {
    if (block.style !== 'bioHeading') return block.style;

    const level = Number(block.level) || 2;

    if (level <= 2) return 'bioHeading';
    if (level === 3) return 'bioSubheading';

    return 'bioMinorHeading';
  }

  const asRun = b => b.runs ?? [{ text: b.text }];
  function biographyImageFlow(blocks, index, fontFamily = FONT) {
    const image = blocks[index];

    if (
      image?.type !== 'image' ||
      !['left', 'right'].includes(image.alignment) ||
      !image.data ||
      !image.pixelWidth ||
      !image.pixelHeight
    ) {
      return null;
    }

    const imageWidth = Math.min(
      (image.width || image.pixelWidth) * 0.75,
      180
    );

    const imageHeight = Math.min(
      imageWidth * image.pixelHeight / image.pixelWidth,
      420
    );

    const gap = 12;
    const textWidth = 504 - imageWidth - gap;

    const context = document.createElement('canvas').getContext('2d');

    function estimateHeight(block, width) {
      const style = bookStyles[block.style] || bookStyles.body;
      const [left, top, right, bottom] =
        style.margin || [0, 0, 0, 0];

      const available = Math.max(1, width - left - right);
      const runs = asRun(block);
      let lines = 1;
      let used = 0;

      for (const run of runs) {
        const size = style.size * (run.sup || run.sub ? 0.7 : 1);

        context.font = [
          run.italics || style.italics ? 'italic' : 'normal',
          run.bold || style.bold ? 'bold' : 'normal',
          size + 'px',
          '"' + fontFamily + '"'
        ].join(' ');

        const tokens = (run.text || '').match(/\n|[^\S\n]+|[^\s]+/g) || [];

        for (const token of tokens) {
          if (token === '\n') {
            lines++;
            used = 0;
            continue;
          }

          const tokenWidth = context.measureText(token).width;

          if (used + tokenWidth > available && used > 0) {
            lines++;
            used = 0;
          }

          if (!used && !token.trim()) continue;

          used += tokenWidth;

          while (used > available) {
            lines++;
            used -= available;
          }
        }
      }

      return lines * style.size * 1.12 + top + bottom;
    }

    const captionHeight = image.caption
      ? estimateHeight(
          para(image.caption, 'bioCaption'),
          imageWidth
        )
      : 0;

    const targetHeight = imageHeight + captionHeight;
    const paragraphs = [];
    let textHeight = 0;

    for (let i = index + 1; i < blocks.length; i++) {
      const block = blocks[i];

      if (
        block.type !== 'p' ||
        !['body', 'bioQuote', 'bioList'].includes(block.style)
      ) {
        break;
      }

      if (textHeight >= targetHeight) break;

      paragraphs.push(block);
      textHeight += estimateHeight(block, textWidth);
    }

    if (!paragraphs.length) return null;

    return {
      imageWidth,
      imageHeight,
      textWidth,
      gap,
      paragraphs,
      count: paragraphs.length
    };
  }

  const chartGrid = cols => {
    const size = 2 ** (cols.length - 1);
    return Array.from({ length: size }, (_, row) => cols.map((col, i) => {
      const span = size / (2 ** i);
      return row % span === 0 ? { card: col[row / span], span } : null;
    }));
  };
  const chartRuns = card => [{ text: card.n + ' · ' }, { text: card.name, url: card.url, person: card.person }];
  const coverSize = name => Math.max(24, Math.min(46, 1650 / Math.max(name.length, 1)));

  window.PublisherLayout = { PUBLISHER, FONT, LETTER, para, officialTitle, cover, about, bookStyles, biographyHeadingStyle, asRun, biographyImageFlow, chartGrid, chartRuns, coverSize };
})();
