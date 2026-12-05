'use strict';

const main = (() => {
  const { loadFamily, loadBiographies } = api; const { createBook, formats } = book; const { pdfPreview } = preview;
  function startPublisher(session, onSessionLost) {
    const $ = id => document.getElementById(id);
    const form = $('book-form'), key = $('profile-key'), direction = $('direction'), format = $('format'), count = $('generations');
    const error = $('error'), status = $('status'), result = $('result');
    let busy = false, downloads = [], controller;
    const preview = pdfPreview({
      pane: $('pdf-preview'), canvas: $('preview-canvas'), previous: $('preview-prev'),
      next: $('preview-next'), status: $('preview-status'), stage: $('preview-stage'), fallback: $('preview-fallback')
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
      for (const id of ['pdf-download', 'word-download']) $(id).removeAttribute('href');
    }
    form.addEventListener('input', () => { if (!busy) clearOutput(); });
    const cancel = $('cancel-book');
    cancel.addEventListener('click', () => { controller?.abort(); cancel.disabled = true; });
    form.addEventListener('submit', async ev => {
      ev.preventDefault();
      if (!session || busy || !form.reportValidity()) return;
      clearOutput(); showError();
      const formatKey = format.value, generations = count.value.trim() === '' ? null : Number(count.value);
      controller = new AbortController();
      const { signal } = controller;

      const options = {
        key: key.value, direction: direction.value, generations, session, signal,
        parentMode: direction.value === 'ancestors' ? $('parent-mode').value : 'primary',
        onProgress: (n, g, msg) => { status.textContent = msg || ('Retrieving generation ' + g + ' from WikiTree (' + n + ' profiles so far)…'); }
      };
      busy = true;
      cancel.hidden = false;
      cancel.disabled = false;
      $('controls').disabled = true;
      form.setAttribute('aria-busy', 'true');
      status.textContent = 'Retrieving family profiles from WikiTree…';
      try {
        const data = await loadFamily(options);
        const content = formatKey === 'pedigree'
          ? 'summaries'
          : ($('publication-content')?.value || 'summaries');

        let book = createBook(data, {
          format: formatKey,
          generations
        });

        if (content === 'biographies') {
          status.textContent = 'Retrieving biographies from WikiTree...';

          const biographies = await loadBiographies({
            ids: book.biographyIds,
            session,
            signal,
            onProgress: options.onProgress
          });

          signal.throwIfAborted();

          status.textContent = 'Preparing biography content...';

          book = createBook(data, {
            format: formatKey,
            generations,
            content,
            biographies
          });
        }
        if (content === 'biographies') {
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
          }

          signal.throwIfAborted();
        }

        book.font = document.getElementById('publication-font').value;
        status.textContent = 'Preparing PDF and Word files…';
        const { exportBook } = window.PublisherExport;
        signal.throwIfAborted();
        const outputs = await Promise.allSettled(exportBook(book));
        signal.throwIfAborted();
        const base = book.title.normalize('NFC').replace(/[^\p{L}\p{M}\p{N} ._-]/gu, ' ').trim().replace(/ +/g, '-').slice(0, 110) || 'WikiTree-Publisher';
        const specs = [['pdf-download', 'pdf'], ['word-download', 'docx']];
        outputs.forEach((out, i) => {
          const [id, ext] = specs[i], link = $(id);
          link.hidden = out.status !== 'fulfilled';
          if (!link.hidden) { link.href = URL.createObjectURL(out.value); link.download = base + '-' + formatKey + '.' + ext; downloads.push(link.href); }
        });
        outputs.forEach((out, i) => { if (out.status === 'rejected') console.error('Publisher ' + specs[i][1] + ' export failed:', out.reason); });
        if (outputs.every(out => out.status === 'rejected')) throw new Error('The book could not be exported. Reload to retry, or try fewer generations.');
        $('result-title').textContent = book.title;
        $('notices').replaceChildren(...book.warnings.map(w => { const li = document.createElement('li'); li.textContent = w; return li; }));
        $('notices').hidden = !book.warnings.length;
        result.hidden = false;
        $('result-title').focus();
        if (outputs[0].status === 'fulfilled') void preview.show(outputs[0].value, $('pdf-download').href);
        const missing = outputs.findIndex(out => out.status === 'rejected');
        if (missing >= 0) showError((missing === 0 ? 'PDF' : 'Word') + ' export failed. The other file is available.');
      } catch (err) {
        if (err?.name === 'AbortError') { showError('Generation cancelled.'); return; }
        console.error('Publisher generation failed:', err);
        showError(err?.message || 'Unable to generate the book.');
        if (err?.message?.includes('session')) { session = null; onSessionLost(); }
      } finally {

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

  return { startPublisher };
})();
