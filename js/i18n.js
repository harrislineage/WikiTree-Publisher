(() => {
  'use strict';

  const DEFAULT_LOCALE = 'en';
  const STORAGE_KEY = 'publisher.locale';

  let baseUrl = '';
  let availableLocales = [];
  let defaultMessages = {};
  let activeMessages = {};
  let activeLocale = DEFAULT_LOCALE;
  let languageMenuInitialized = false;

  function getValue(source, key) {
    if (!source || !key) {
      return undefined;
    }

    return key.split('.').reduce((value, part) => {
      if (
        value === null ||
        value === undefined ||
        typeof value !== 'object'
      ) {
        return undefined;
      }

      return value[part];
    }, source);
  }

  function interpolate(value, params = {}) {
    if (typeof value !== 'string') {
      return value;
    }

    return value.replace(/\{(\w+)\}/g, (match, name) =>
      Object.prototype.hasOwnProperty.call(params, name)
        ? String(params[name])
        : match
    );
  }

  function t(key, params = {}, fallback = '') {
    let value = getValue(activeMessages, key);

    if (typeof value !== 'string') {
      value = getValue(defaultMessages, key);
    }

    if (typeof value !== 'string') {
      value = fallback || key;
    }

    return interpolate(value, params);
  }

  async function fetchJson(path) {
    const response = await fetch(`${baseUrl}/${path}`, {
      cache: 'no-store'
    });

    if (!response.ok) {
      throw new Error(
        `Could not load ${path}: HTTP ${response.status}`
      );
    }

    return response.json();
  }

  function findLocale(code) {
    return availableLocales.find(
      locale => locale.code.toLowerCase() === String(code).toLowerCase()
    ) || null;
  }

  function normalizeLocale(code) {
    if (!code) {
      return null;
    }

    const exact = findLocale(code);

    if (exact) {
      return exact.code;
    }

    const language = String(code).split('-')[0].toLowerCase();

    const languageMatch = availableLocales.find(
      locale =>
        locale.code.toLowerCase() === language ||
        locale.code.toLowerCase().split('-')[0] === language
    );

    return languageMatch?.code || null;
  }

  function getPreferredLocale() {
    try {
      const stored = localStorage.getItem(STORAGE_KEY);
      const storedLocale = normalizeLocale(stored);

      if (storedLocale) {
        return storedLocale;
      }
    }
    catch {
      // Local storage is optional.
    }

    const browserLocales = Array.isArray(navigator.languages)
      ? navigator.languages
      : [navigator.language];

    for (const locale of browserLocales) {
      const match = normalizeLocale(locale);

      if (match) {
        return match;
      }
    }

    return DEFAULT_LOCALE;
  }

  function closeLanguageMenu() {
    if (typeof document === 'undefined') {
      return;
    }

    const button = document.getElementById('publisher-language-button');
    const menu = document.getElementById('publisher-language-menu');

    if (!button || !menu) {
      return;
    }

    menu.classList.remove('show');
    button.classList.remove('show');
    button.setAttribute('aria-expanded', 'false');
  }

  function toggleLanguageMenu() {
    if (typeof document === 'undefined') {
      return;
    }

    const button = document.getElementById('publisher-language-button');
    const menu = document.getElementById('publisher-language-menu');

    if (!button || !menu) {
      return;
    }

    const open = !menu.classList.contains('show');

    menu.classList.toggle('show', open);
    button.classList.toggle('show', open);
    button.setAttribute('aria-expanded', open ? 'true' : 'false');
  }

  function initializeLanguageMenu() {
    if (
      typeof document === 'undefined' ||
      languageMenuInitialized
    ) {
      return;
    }

    const button = document.getElementById('publisher-language-button');
    const menu = document.getElementById('publisher-language-menu');

    if (!button || !menu) {
      return;
    }

    button.addEventListener('click', event => {
      event.preventDefault();
      event.stopPropagation();
      toggleLanguageMenu();
    });

    menu.addEventListener('click', event => {
      event.stopPropagation();
    });

    document.addEventListener('click', () => {
      closeLanguageMenu();
    });

    document.addEventListener('keydown', event => {
      if (event.key === 'Escape') {
        closeLanguageMenu();
        button.focus();
      }
    });

    languageMenuInitialized = true;
  }

  function applyDocument() {
    if (typeof document === 'undefined') {
      return;
    }

    document.documentElement.lang = activeLocale;

    document.querySelectorAll('[data-i18n]').forEach(element => {
      const key = element.dataset.i18n;

      if (!key) {
        return;
      }

      const translated = t(key, {}, element.textContent);

      if (typeof translated === 'string') {
        element.textContent = translated;
      }
    });

    document
      .querySelectorAll('[data-i18n-aria-label]')
      .forEach(element => {
        const key = element.dataset.i18nAriaLabel;

        if (!key) {
          return;
        }

        const translated = t(
          key,
          {},
          element.getAttribute('aria-label') || ''
        );

        if (typeof translated === 'string') {
          element.setAttribute('aria-label', translated);
        }
      });

    document
      .querySelectorAll('[data-i18n-placeholder]')
      .forEach(element => {
        const key = element.dataset.i18nPlaceholder;

        if (!key) {
          return;
        }

        const translated = t(
          key,
          {},
          element.getAttribute('placeholder') || ''
        );

        if (typeof translated === 'string') {
          element.setAttribute('placeholder', translated);
        }
      });

    updateLanguageControl();
  }

  function updateLanguageControl() {
    if (typeof document === 'undefined') {
      return;
    }

    const locale = findLocale(activeLocale);
    const flag = document.getElementById('publisher-language-flag');
    const name = document.getElementById('publisher-language-name');

    if (flag) {
      flag.textContent = locale?.flag || '';
    }

    if (name) {
      name.textContent = locale?.name || activeLocale;
    }

    document
      .querySelectorAll('[data-publisher-locale]')
      .forEach(button => {
        const selected =
          button.dataset.publisherLocale === activeLocale;

        button.classList.toggle('active', selected);

        if (selected) {
          button.setAttribute('aria-current', 'true');
        }
        else {
          button.removeAttribute('aria-current');
        }
      });
  }

  function buildLanguageMenu() {
    if (typeof document === 'undefined') {
      return;
    }

    const menu = document.getElementById('publisher-language-menu');

    if (!menu) {
      return;
    }

    menu.replaceChildren();

    for (const locale of availableLocales) {
      const item = document.createElement('li');
      const button = document.createElement('button');

      button.type = 'button';
      button.className = 'dropdown-item d-flex align-items-center gap-2';
      button.dataset.publisherLocale = locale.code;

      const flag = document.createElement('span');
      flag.setAttribute('aria-hidden', 'true');
      flag.textContent = locale.flag;

      const name = document.createElement('span');
      name.textContent = locale.name;

      button.append(flag, name);

      button.addEventListener('click', () => {
        closeLanguageMenu();

        setLocale(locale.code).catch(error => {
          console.error('Could not change Publisher locale.', error);
        });
      });

      item.append(button);
      menu.append(item);
    }

    initializeLanguageMenu();
    updateLanguageControl();
  }

  async function loadLocale(code) {
    const normalized = normalizeLocale(code);

    if (!normalized) {
      throw new Error(`Unknown Publisher locale: ${code}`);
    }

    if (normalized === DEFAULT_LOCALE) {
      return defaultMessages;
    }

    return fetchJson(`locales/${normalized}.json`);
  }

  async function setLocale(code, options = {}) {
    const normalized = normalizeLocale(code) || DEFAULT_LOCALE;

    activeMessages = await loadLocale(normalized);
    activeLocale = normalized;

    if (options.persist !== false) {
      try {
        localStorage.setItem(STORAGE_KEY, activeLocale);
      }
      catch {
        // Local storage is optional.
      }
    }

    applyDocument();

    window.dispatchEvent(
      new CustomEvent('publisher:localechange', {
        detail: {
          locale: activeLocale
        }
      })
    );

    return activeLocale;
  }

  async function init(options = {}) {
    if (!options.baseUrl) {
      throw new Error('PublisherI18n.init requires baseUrl.');
    }

    baseUrl = String(options.baseUrl).replace(/\/+$/, '');

    availableLocales = await fetchJson('locales/locales.json');

    if (!Array.isArray(availableLocales)) {
      throw new Error('Invalid Publisher locale manifest.');
    }

    availableLocales = availableLocales.filter(locale =>
      locale &&
      typeof locale.code === 'string' &&
      typeof locale.name === 'string' &&
      typeof locale.flag === 'string'
    );

    if (!findLocale(DEFAULT_LOCALE)) {
      throw new Error(
        `Publisher locale manifest does not contain ${DEFAULT_LOCALE}.`
      );
    }

    defaultMessages = await fetchJson(
      `locales/${DEFAULT_LOCALE}.json`
    );

    activeMessages = defaultMessages;
    activeLocale = DEFAULT_LOCALE;

    buildLanguageMenu();

    await setLocale(getPreferredLocale(), {
      persist: false
    });

    return activeLocale;
  }

  function exportState() {
    return {
      locale: activeLocale,
      defaultMessages,
      activeMessages
    };
  }

  function importState(state) {
    if (!state || typeof state !== 'object') {
      return;
    }

    if (
      state.defaultMessages &&
      typeof state.defaultMessages === 'object'
    ) {
      defaultMessages = state.defaultMessages;
    }

    if (
      state.activeMessages &&
      typeof state.activeMessages === 'object'
    ) {
      activeMessages = state.activeMessages;
    }

    if (typeof state.locale === 'string') {
      activeLocale = state.locale;
    }
  }

  window.PublisherI18n = {
    init,
    t,
    setLocale,
    applyDocument,
    getLocale: () => activeLocale,
    getAvailableLocales: () => [...availableLocales],
    exportState,
    importState
  };
})();