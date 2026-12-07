/**
 * WikiTree Publisher: Publisher form and generation flow
 *
 * Connects the publication form to profile retrieval, book assembly, and
 * export. Updates progress and makes the finished downloads and preview
 * available to the member.
 *
 * Copyright © 2026 Steve Harris - https://github.com/harrislineage
 * SPDX-License-Identifier: Apache-2.0
 */

'use strict';

const main = (() => {
  const {
    loadFamily,
    loadBiographies
  } = api;
  const {
    createBook,
    formats
  } = book;
  const {
    pdfPreview
  } = preview;

  function startPublisher(session, onSessionLost) {
    const $ = id => document.getElementById(id);
    const form = $('book-form'),
      key = $('profile-key'),
      direction = $('direction'),
      format = $('format'),
      count = $('generations');
    const error = $('error'),
      status = $('status'),
      result = $('result');
    let busy = false,
      downloads = [],
      controller;

    const preview = pdfPreview({
      pane: $('pdf-preview'),
      canvas: $('preview-canvas'),
      previous: $('preview-prev'),
      next: $('preview-next'),
      status: $('preview-status'),
      stage: $('preview-stage'),
      fallback: $('preview-fallback')
    });

    function options(reset = true) {
      const previous = format.value;
      const ancestors = direction.value === 'ancestors';
      $('parent-relationships').hidden = !ancestors;
      $('parent-mode').disabled = !ancestors;

      const choices = Object.entries(formats).filter(([, item]) => item.direction === direction.value);
      format.replaceChildren(...choices.map(([id, item]) => new Option(item.label, id)));

      if (!reset && choices.some(([id]) => id === previous)) format.value = previous;

      $('generation-help').textContent = 'Leave blank for all available generations. The starting profile counts as generation 1.';
    }

    function updateContentOptions() {
      const pedigree = format.value === 'pedigree';

      $('publication-content-options').hidden = pedigree;
      $('publication-content').disabled = pedigree;
    }

    format.addEventListener('change', updateContentOptions);

    direction.addEventListener('change', () => {
      options();
      updateContentOptions();
    });

    options();
    updateContentOptions();

    function showError(message = '') {
      error.textContent = message;
      error.hidden = !message;
    }

    function clearOutput() {
      result.hidden = true;
      preview.clear();

      for (const url of downloads) URL.revokeObjectURL(url);

      downloads = [];

      for (const id of ['pdf-download', 'word-download']) {
        $(id).removeAttribute('href');
      }
    }

    form.addEventListener('input', () => {
      if (!busy) clearOutput();
    });

    const cancel = $('cancel-book');

    cancel.addEventListener('click', () => {
      controller?.abort();
      cancel.disabled = true;
    });

    form.addEventListener('submit', async ev => {
      ev.preventDefault();

      if (!session || busy || !form.reportValidity()) return;

      clearOutput();
      showError();

      const formatKey = format.value;
      const generations = count.value.trim() === '' ? null : Number(count.value);

      controller = new AbortController();

      const {
        signal
      } = controller;
      const generationStart = performance.now();

      let diagnosticStage = 'family_retrieval';
      let retrievedProfiles = 0;
      let lastReportedGeneration = null;
      let stageStart = performance.now();

      const content = formatKey === 'pedigree' ?
        'summaries' :
        ($('publication-content')?.value || 'summaries');

      const diagnosticSettings = {
        format: formatKey,
        generations: generations ?? 'all',
        content,
        font: $('publication-font').value
      };

      function report(event, details = {}) {
        try {
          window.PublisherDiagnostics?.log(event, {
            ...diagnosticSettings,
            stage: diagnosticStage,
            profiles: retrievedProfiles,
            ...details
          });
        } catch (_) {
          // Diagnostics must never interrupt generation.
        }
      }

      function beginStage(stage) {
        diagnosticStage = stage;
        stageStart = performance.now();

        report('generation_stage_started');
      }

      function completeStage() {
        report('generation_stage_completed', {
          message: 'Elapsed milliseconds: ' +
            Math.round(performance.now() - stageStart)
        });
      }

      const options = {
        key: key.value,
        direction: direction.value,
        generations,
        session,
        signal,
        parentMode: direction.value === 'ancestors' ?
          $('parent-mode').value :
          'primary',

        onProgress: (n, g, msg) => {
          status.textContent = msg ||
            ('Retrieving generation ' + g + ' from WikiTree (' + n + ' profiles so far)…');

          if (diagnosticStage === 'family_retrieval') {
            if (Number.isFinite(n)) retrievedProfiles = n;

            if (g !== lastReportedGeneration) {
              lastReportedGeneration = g;

              report('retrieval_progress', {
                message: 'Generation ' +
                  (Number.isFinite(g) ? g : 'unknown')
              });
            }
          }
        }
      };

      busy = true;
      cancel.hidden = false;
      cancel.disabled = false;
      $('controls').disabled = true;
      form.setAttribute('aria-busy', 'true');

      status.textContent = 'Retrieving family profiles from WikiTree…';

      try {
        report('generation_started');
        beginStage('family_retrieval');

        const data = await loadFamily(options);

        completeStage();
        beginStage('book_creation');

        let book = createBook(data, {
          format: formatKey,
          generations
        });

        if (content === 'biographies') {
          completeStage();
          beginStage('biography_retrieval');

          status.textContent = 'Retrieving biographies from WikiTree...';

          const biographies = await loadBiographies({
            ids: book.biographyIds,
            session,
            signal,
            onProgress: options.onProgress
          });

          signal.throwIfAborted();

          completeStage();
          beginStage('biography_processing');

          status.textContent = 'Preparing biography content...';

          book = createBook(data, {
            format: formatKey,
            generations,
            content,
            biographies
          });
        }

        if (content === 'biographies') {
          completeStage();
          beginStage('image_processing');

          status.textContent = 'Preparing biography images...';

          const unavailableImages =
            await window.PublisherBiography.prepareImages(book.blocks, {
              signal,
              onProgress: options.onProgress
            });

          if (unavailableImages > 0) {
            book.warnings.push(
              unavailableImages + ' biography image(s) could not be retrieved.'
            );

            report('biography_images_unavailable', {
              message: unavailableImages + ' images unavailable'
            });
          }

          signal.throwIfAborted();
        }

        completeStage();
        beginStage('export');

        book.font = document.getElementById('publication-font').value;

        let compiler = data.people.get(session.id);

        if (!compiler) {
          try {
            const response = await api.request('getPeople', {
              keys: String(session.id),
              fields: 'Id,Name,FirstName,RealName,MiddleName,LastNameCurrent,LastNameAtBirth,Suffix'
            }, signal);

            compiler = Object.values(response?.people || {})
              .find(person => Number(person.Id) === session.id);

          } catch (error) {
            if (signal.aborted) throw error;
          }
        }

        book.compilerName = [
          compiler?.FirstName || compiler?.RealName,
          compiler?.MiddleName,
          compiler?.LastNameCurrent || compiler?.LastNameAtBirth,
          compiler?.Suffix
        ].filter(Boolean).join(' ') || session.name;

        book.compilerURL = 'https://www.wikitree.com/wiki/' +
          encodeURIComponent(compiler?.Name || session.name);

        status.textContent = 'Preparing PDF and Word files…';

        const {
          exportBook
        } = window.PublisherExport;

        signal.throwIfAborted();

        const outputs = await Promise.allSettled(exportBook(book));

        report('export_results', {
          message: 'PDF: ' + outputs[0].status +
            '; Word: ' + outputs[1].status
        });

        signal.throwIfAborted();

        const base = book.title.normalize('NFC')
          .replace(/[^\p{L}\p{M}\p{N} ._-]/gu, ' ')
          .trim()
          .replace(/ +/g, '-')
          .slice(0, 110) || 'WikiTree-Publisher';

        const specs = [
          ['pdf-download', 'pdf'],
          ['word-download', 'docx']
        ];

        outputs.forEach((out, i) => {
          const [id, ext] = specs[i], link = $(id);

          link.hidden = out.status !== 'fulfilled';

          if (!link.hidden) {
            link.href = URL.createObjectURL(out.value);
            link.download = base + '-' + formatKey + '.' + ext;
            downloads.push(link.href);
          }
        });

        outputs.forEach((out, i) => {
          if (out.status === 'rejected') {
            console.error(
              'Publisher ' + specs[i][1] + ' export failed:',
              out.reason
            );
          }
        });

        if (outputs.every(out => out.status === 'rejected')) {
          throw new Error(
            'The book could not be exported. Reload to retry, or try fewer generations.'
          );
        }

        completeStage();
        beginStage('result_preparation');

        $('result-title').textContent = book.title;

        $('notices').replaceChildren(
          ...book.warnings.map(w => {
            const li = document.createElement('li');
            li.textContent = w;
            return li;
          })
        );

        $('notices').hidden = !book.warnings.length;
        result.hidden = false;

        $('result-title').focus();

        if (outputs[0].status === 'fulfilled') {
          void preview.show(
            outputs[0].value,
            $('pdf-download').href
          );
        }

        const missing = outputs.findIndex(
          out => out.status === 'rejected'
        );

        if (missing >= 0) {
          showError(
            (missing === 0 ? 'PDF' : 'Word') +
            ' export failed. The other file is available.'
          );
        }

        completeStage();

        report(
          missing >= 0 ?
            'generation_partial_success' :
            'generation_success'
        );

      } catch (err) {
        if (err?.name === 'AbortError') {
          report('generation_cancelled');

          showError('Generation cancelled.');
          return;
        }

        report('generation_failed', {
          errorName: err?.name || 'UnknownError'
        });

        console.error('Publisher generation failed:', err);

        showError(
          err?.message || 'Unable to generate the book.'
        );

        if (err?.message?.includes('session')) {
          session = null;
          onSessionLost();
        }

      } finally {
        report('generation_finished', {
          message: 'Elapsed milliseconds: ' +
            Math.round(performance.now() - generationStart)
        });

        status.textContent = '';
        busy = false;
        controller = null;
        cancel.hidden = true;
        $('controls').disabled = false;
        form.removeAttribute('aria-busy');
      }
    });

    if (!key.value) key.value = session.name;

    form.hidden = false;
  }

  return {
    startPublisher
  };
})();