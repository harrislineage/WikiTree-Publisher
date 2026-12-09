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

    const dialog = $('generation-dialog');
    const action = $('generation-action');
    const stepList = $('generation-steps');
    const message = $('generation-message');
    let timer, currentStep, rows, finished;
    let progressStart, stageTimes;

    function formatDuration(ms) {
      const seconds = Math.floor(Math.max(0, ms) / 1000);
      const hours = Math.floor(seconds / 3600);
      const minutes = Math.floor(seconds / 60) % 60;
      const remaining = seconds % 60;

      if (hours) return hours + 'h ' + minutes + 'm ' + remaining + 's';
      if (minutes) return minutes + 'm ' + remaining + 's';

      return remaining + 's';
    }

    function updateProgressTimers() {
      const now = performance.now();

      $('generation-elapsed').textContent =
        'Elapsed: ' + formatDuration(now - progressStart);

      if (!currentStep) return;

      const row = rows.get(currentStep);
      const timing = stageTimes.get(currentStep);

      if (row?.dataset.state === 'active' && timing) {
        row.lastElementChild.textContent =
          formatDuration(now - timing.start);
      }
    }
    const labels = {
      family_retrieval: 'Retrieving family profiles',
      relationships: 'Retrieving marriage and spouse information',
      book_creation: 'Compiling publication content',
      biography_retrieval: 'Retrieving biographies and sources',
      biography_processing: 'Preparing biography content',
      image_processing: 'Processing biography images',
      export: 'Preparing publication export',
      fonts: 'Loading publication fonts',
      layout: 'Calculating pagination',
      index: 'Building table of contents and index',
      pdf: 'Generating PDF document',
      word: 'Generating Word document',
      result_preparation: 'Preparing publication results'
    };

    function paintStep(id, state) {
      const row = rows?.get(id);
      if (!row) return;

      const icon = row.firstElementChild;
      const text = row.children[1];
      const duration = row.lastElementChild;
      const now = performance.now();

      if (state === 'active') {
        if (!stageTimes.has(id)) {
          stageTimes.set(id, {
            start: now,
            end: null
          });
        }

        const timing = stageTimes.get(id);
        duration.textContent = formatDuration(now - timing.start);

      } else if (['done', 'failed', 'cancelled'].includes(state)) {
        const timing = stageTimes.get(id);

        if (timing) {
          timing.end ??= now;

          duration.textContent =
            formatDuration(timing.end - timing.start);
        }

      } else if (state === 'pending') {
        duration.textContent = '';
      }

      icon.className =
        state === 'active' ? 'spinner-border spinner-border-sm text-primary' :
          state === 'done' ? 'text-success fw-bold' :
            state === 'failed' ? 'text-danger fw-bold' :
              'text-secondary';

      icon.textContent = {
        done: '✓',
        failed: '✕',
        cancelled: '⊘',
        pending: '○',
        active: ''
      }[state];

      row.dataset.state = state;

      text.className = state === 'pending' ?
        'flex-grow-1 text-secondary' :
        'flex-grow-1';

      row.setAttribute('aria-label', labels[id] + ': ' + state);
    }

    function advance(id) {
      if (currentStep === id) return;
      if (currentStep && rows.get(currentStep)?.dataset.state === 'active') paintStep(currentStep, 'done');
      currentStep = id;
      paintStep(id, 'active');
      message.textContent = '';
    }

    function openProgress(content) {
      clearInterval(timer);

      finished = false;
      currentStep = null;
      progressStart = performance.now();
      stageTimes = new Map();

      message.textContent = '';
      rows = new Map();

      stepList.replaceChildren();

      for (const [id, label] of Object.entries(labels)) {
        if (content !== 'biographies' &&
          /^(biography_|image_)/.test(id)) continue;

        const row = document.createElement('li');
        row.className = 'd-flex align-items-center gap-3 py-1';

        const icon = document.createElement('span');
        icon.style.minWidth = '1rem';
        icon.className = 'flex-shrink-0';
        icon.setAttribute('aria-hidden', 'true');

        const text = document.createElement('span');
        text.className = 'flex-grow-1';
        text.textContent = label;

        const duration = document.createElement('span');
        duration.className =
          'small text-secondary text-end flex-shrink-0 ms-auto';

        duration.style.minWidth = '4.5rem';
        duration.style.whiteSpace = 'nowrap';
        duration.style.fontVariantNumeric = 'tabular-nums';

        row.append(icon, text, duration);

        rows.set(id, row);
        stepList.append(row);

        paintStep(id, 'pending');
      }

      $('generation-title').textContent = 'Generating Publication';

      action.textContent = 'Cancel';
      action.className = 'btn btn-secondary';
      action.disabled = false;

      updateProgressTimers();

      timer = setInterval(updateProgressTimers, 1000);

      dialog.showModal();
    }

    function finishProgress(title, detail, success) {
      clearInterval(timer);

      updateProgressTimers();

      finished = true;

      $('generation-title').textContent = title;

      message.textContent = detail;

      action.textContent = success ?
        'View Publication' :
        'Close';

      action.className = success ?
        'btn btn-primary' :
        'btn btn-secondary';

      action.disabled = false;
    }

    action.addEventListener('click', () => {
      if (!finished) {
        controller?.abort();
        action.disabled = true;
        message.textContent = 'Cancelling…';
      } else {
        dialog.close();
        if (!result.hidden) {
          $('result-title').focus({ preventScroll: true });
          result.scrollIntoView({ behavior: 'smooth', block: 'start' });
        }
      }
    });
    dialog.addEventListener('cancel', event => {
      event.preventDefault();
      if (finished) action.click();
    });
    const yieldUI = () => new Promise(resolve => setTimeout(resolve, 0));

    const statusObserver = new MutationObserver(() => {
      if (!dialog.open || finished || action.disabled) return;

      const detail = status.textContent.trim();
      if (detail) message.textContent = detail;
    });

    statusObserver.observe(status, {
      childList: true,
      characterData: true,
      subtree: true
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
        advance(stage);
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

        onProgress: (n, g, msg, step) => {
          if (step) advance(step);
          status.textContent = msg ||
            ('Retrieving generation ' + g + ' from WikiTree (' + n + ' profiles so far)…');

          message.textContent = status.textContent;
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
      cancel.hidden = true;
      openProgress(content);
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

        await yieldUI();
        signal.throwIfAborted();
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

          await yieldUI();
          signal.throwIfAborted();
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

        const outputs = await Promise.allSettled(exportBook(book, {
          signal,
          onProgress: (stage, state) => {
            if (state === 'active') advance(stage);
            else paintStep(stage, state);
          }
        }));

        signal.throwIfAborted();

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

        // Focus moves to the result when the member closes the modal.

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
        paintStep('result_preparation', 'done');
        finishProgress(missing >= 0 ? 'Publication Partially Complete' : 'Done!',
          missing >= 0 ? 'One document could not be generated. The other is available.' : 'Your publication is ready.', true);

        report(
          missing >= 0 ?
            'generation_partial_success' :
            'generation_success'
        );

      } catch (err) {
        if (err?.name === 'AbortError') {
          report('generation_cancelled');

          paintStep(currentStep, 'cancelled');
          finishProgress('Generation Cancelled', 'Publication generation was cancelled.', false);
          showError('Generation cancelled.');
          return;
        }

        report('generation_failed', {
          errorName: err?.name || 'UnknownError'
        });

        paintStep(currentStep, 'failed');
        finishProgress('Generation Failed', err?.message || 'Unable to generate the book.', false);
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