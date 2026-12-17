/**
 * WikiTree Publisher: Publication font picker
 *
 * Builds the font selection menu and shows how each typeface looks.
 * Keeps the menu and the publication's selected font in sync.
 *
 * Copyright © 2026 Steve Harris - https://github.com/harrislineage
 * SPDX-License-Identifier: Apache-2.0
 */

(function () {
  'use strict';

  const t = (key, fallback, params = {}) => window.PublisherI18n?.t(key, params, fallback) ?? fallback.replace(/\{(\w+)\}/g, (match, name) => params[name] ?? match);

  const fonts = window.PublisherFonts;
  const select = document.getElementById('publication-font');

  if (!select) return;

  const initial = fonts.get(select.value).id;

  select.replaceChildren();

  for (const family of fonts.families) {
    const option = document.createElement('option');
    option.value = family.id;
    option.textContent = family.name;
    select.appendChild(option);
  }

  select.value = initial;

  const picker = document.createElement('div');
  picker.className = 'publisher-font-picker';

  const trigger = document.createElement('button');
  trigger.type = 'button';
  trigger.id = 'publication-font-trigger';
  trigger.className = 'form-select font-trigger';
  trigger.setAttribute('aria-haspopup', 'listbox');
  trigger.setAttribute('aria-expanded', 'false');
  trigger.setAttribute('aria-controls', 'publication-font-menu');
  trigger.setAttribute('aria-label', t('ui.publicationFont', 'Publication Font'));

  const menu = document.createElement('div');
  menu.id = 'publication-font-menu';
  menu.className = 'font-menu';
  menu.setAttribute('role', 'listbox');
  menu.setAttribute('aria-label', t('ui.publicationFont', 'Publication Font'));
  menu.hidden = true;

  const options = [];

  function applyFont(element, family) {
    element.style.fontFamily =
      '"Publisher-' + family.id + '", ' +
      (family.type === 'serif' ? 'serif' : 'sans-serif');
  }

  function refresh() {
    const family = fonts.get(select.value);

    trigger.textContent = family.name;
    trigger.setAttribute(
      'aria-label',
      t('fontPicker.selectedFont', 'Publication Font: {name}', {
        name: family.name
      })
    );

    applyFont(trigger, family);

    for (const option of options) {
      option.setAttribute(
        'aria-selected',
        String(option.dataset.font === family.id)
      );
    }
  }

  function closeMenu(restoreFocus = false) {
    menu.hidden = true;
    trigger.setAttribute('aria-expanded', 'false');

    if (restoreFocus) trigger.focus();
  }

  function openMenu() {
    menu.hidden = false;
    trigger.setAttribute('aria-expanded', 'true');

    const selected = options.find(
      option => option.dataset.font === select.value
    );

    (selected || options[0])?.focus();
  }

  function choose(id) {
    select.value = id;
    select.dispatchEvent(new Event('change', {
      bubbles: true
    }));
    closeMenu(true);
  }

  for (const type of ['serif', 'sans']) {
    const groupLabel = type === 'serif' ?
      t('fontPicker.serif', 'Serif') :
      t('fontPicker.sansSerif', 'Sans-serif');

    const group = document.createElement('div');
    group.setAttribute('role', 'group');
    group.setAttribute(
      'aria-label',
      groupLabel
    );

    const heading = document.createElement('div');
    heading.className = 'font-group';
    heading.textContent = groupLabel;
    heading.setAttribute('aria-hidden', 'true');

    group.appendChild(heading);

    for (const family of fonts.families.filter(f => f.type === type)) {
      const option = document.createElement('button');

      option.type = 'button';
      option.className = 'font-option';
      option.dataset.font = family.id;
      option.textContent = family.name;
      option.tabIndex = -1;
      option.setAttribute('role', 'option');
      option.setAttribute('aria-selected', 'false');

      applyFont(option, family);

      option.addEventListener('click', () => choose(family.id));

      options.push(option);
      group.appendChild(option);
    }

    menu.appendChild(group);
  }

  trigger.addEventListener('click', () => {
    if (menu.hidden) {
      openMenu();
    } else {
      closeMenu(true);
    }
  });

  trigger.addEventListener('keydown', event => {
    if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
      event.preventDefault();
      openMenu();
    }
  });

  menu.addEventListener('keydown', event => {
    const index = options.indexOf(document.activeElement);

    switch (event.key) {
      case 'ArrowDown':
        event.preventDefault();
        options[(index + 1) % options.length].focus();
        break;

      case 'ArrowUp':
        event.preventDefault();
        options[(index - 1 + options.length) % options.length].focus();
        break;

      case 'Home':
        event.preventDefault();
        options[0].focus();
        break;

      case 'End':
        event.preventDefault();
        options[options.length - 1].focus();
        break;

      case 'Escape':
        event.preventDefault();
        closeMenu(true);
        break;

      case 'Tab':
        closeMenu(true);
        break;
    }
  });

  document.addEventListener('click', event => {
    if (!picker.contains(event.target)) {
      closeMenu();
    }
  });

  select.addEventListener('change', refresh);

  select.form?.addEventListener('reset', () => {
    setTimeout(refresh, 0);
  });

  select.options[select.selectedIndex].defaultSelected = true;

  picker.append(trigger, menu);
  select.after(picker);

  const label = document.querySelector(
    'label[for="publication-font"]'
  );

  if (label) label.htmlFor = trigger.id;

  select.hidden = true;

  refresh();
})();