/**
 * WikiTree Publisher: WikiTree API client
 *
 * Signs in to WikiTree and loads the profiles, family relationships, and
 * biographies needed for a publication. Handles batching and cancellation.
 *
 * Copyright © 2026 Steve Harris - https://github.com/harrislineage
 * SPDX-License-Identifier: Apache-2.0
 */

'use strict';

const api = (() => {

  const endpoint = 'https://api.wikitree.com/api.php';
  const appId = 'WikiTreePublisher';
  const fields = 'Id,Name,FirstName,RealName,MiddleName,LastNameAtBirth,LastNameCurrent,Suffix,BirthDate,BirthDateDecade,BirthLocation,DeathDate,DeathDateDecade,DeathLocation,Father,Mother,BioFather,BioMother,Spouses,DataStatus,Privacy';

  const t = (key, fallback, params = {}) => {
    const text = typeof window.PublisherI18n?.t === 'function'
      ? window.PublisherI18n.t(key, params, fallback)
      : fallback;

    return (typeof text === 'string' && text !== key ? text : fallback)
      .replace(/\{(\w+)\}/g, (match, name) =>
        Object.prototype.hasOwnProperty.call(params, name)
          ? String(params[name])
          : match
      );
  };

  const localizedError = (key, fallback, params = {}) => {
    const error = new Error(fallback.replace(/\{(\w+)\}/g, (match, name) =>
      Object.prototype.hasOwnProperty.call(params, name)
        ? String(params[name])
        : match
    ));
    error.localizedMessage = t(key, fallback, params);
    return error;
  };

  async function request(action, params = {}, signal) {
    const response = await fetch(endpoint, {
      method: 'POST',
      credentials: 'include',
      cache: 'no-store',
      signal,
      referrerPolicy: 'no-referrer',
      body: new URLSearchParams({
        action,
        appId,
        ...params
      })
    });

    if (!response.ok) {
      const error = localizedError('api.httpError', 'WikiTree API returned HTTP {status}.', { status: response.status });
      error.status = response.status;
      const raw = response.headers.get('Retry-After');
      if (raw) error.retryAfter = /^\d+$/.test(raw) ? Number(raw) * 1000 : Math.max(0, Date.parse(raw) - Date.now());
      throw error;
    }

    let result;

    try {
      result = await response.json();
    } catch (error) {
      if (error?.name === 'AbortError' || error?.name === 'TimeoutError') throw error;
      throw localizedError('api.noProfileData', 'WikiTree did not return profile data. Please try again.');
    }

    return Array.isArray(result) ? result[0] : result;
  }
  const loginURL = (returnURL, logout = false) => endpoint + '?' + new URLSearchParams({
    action: 'clientLogin',
    appId,
    returnURL,
    ...(logout ? {
      doLogout: '1'
    } : {})
  });
  async function confirmLogin({
    authcode,
    uid
  }, signal, api = request) {
    const answer = (await api('clientLogin', authcode ? {
      authcode
    } : {
      checkLogin: uid
    }, signal))?.clientLogin;
    if (!answer) return null;
    const outcome = String(answer.result).toLowerCase();
    if (authcode) {
      const id = Number(answer.userid ?? answer.user_id),
        name = answer.username ?? answer.user_name;
      return outcome === 'success' && Number.isSafeInteger(id) && id > 0 && typeof name === 'string' && name ? {
        id,
        name
      } : null;
    }
    return outcome === 'ok' && Number(uid) > 0 && (!answer.checkLogin || Number(answer.checkLogin) === Number(uid)) ? {
      id: Number(uid)
    } : null;
  }
  const decodeKey = key => {
    try {
      const cleaned = String(key).trim();
      if (/^https?:/i.test(cleaned)) {
        const url = new URL(cleaned);
        if (!['wikitree.com', 'www.wikitree.com'].includes(url.hostname) || !/^\/wiki\/[^/]+$/.test(url.pathname)) return '';
        return decodeURIComponent(url.pathname.slice(6));
      }
      return decodeURIComponent(cleaned);
    } catch {
      return '';
    }
  };

  function profileKey(input) {
    const key = decodeKey(input);
    if (!/^[\p{L}\p{M}\p{N}_.’'()-]+-[0-9]+$/u.test(key) || key.length > 150)
      throw localizedError('api.invalidProfileKey', 'Enter a WikiTree ID such as Volčík-24, or paste its profile URL.');
    return key;
  }
  const PEOPLE_BATCH = 100;
  const RELATIVES_BATCH = 25;
  const idOf = value => {
    const n = Number(value);
    return Number.isSafeInteger(n) && n !== 0 ? n : 0;
  };

  function parentId(person, field, mode = 'primary') {
    if (!person) return 0;

    if (mode === 'biological') {
      const biological = idOf(person['Bio' + field]);

      if (biological) return biological;
      if (Number(person.DataStatus?.[field]) === 5) return 0;
    }

    return idOf(person[field]);
  }

  function* chunks(values, size) {
    const list = [...values];
    for (let i = 0; i < list.length; i += size) yield list.slice(i, i + size);
  }
  class WikiTreeStatus extends Error {
    constructor(status) {
      super('WikiTree could not return the requested profiles: ' + String(status).slice(0, 220));
      this.localizedMessage = t('api.profileStatusError', 'WikiTree could not return the requested profiles: {status}', { status: String(status).slice(0, 220) });
      this.name = 'WikiTreeStatus';
    }
  }

  function pause(ms, signal) {
    return new Promise((resolve, reject) => {
      if (signal?.aborted) {
        reject(signal.reason);
        return;
      }
      const done = () => {
        signal?.removeEventListener('abort', cancel);
        resolve();
      };
      const timer = setTimeout(done, ms);

      function cancel() {
        clearTimeout(timer);
        reject(signal.reason);
      }
      signal?.addEventListener('abort', cancel, {
        once: true
      });
    });
  }
  const ceiling = /maximum number of profiles|too many profiles|profile limit/i;
  const limited = /rate.limit|too many requests/i;
  async function loadFamily({
    key,
    direction,
    generations,
    parentMode = 'primary',
    session,
    signal,
    onProgress = () => { },
    api = request
  }) {
    if (!['ancestors', 'descendants'].includes(direction) ||
      (generations !== null && (!Number.isSafeInteger(generations) || generations < 1)))
      throw localizedError('api.invalidGenerations', 'Enter a positive whole number of generations, or leave it blank for all available generations.');
    if (!session?.id || !await confirmLogin({
      uid: session.id
    }, signal, api))
      throw localizedError('api.sessionExpiredGenerate', 'Your WikiTree session is no longer active. Log in again to generate a book.');
    key = profileKey(key);
    const people = new Map(),
      childEdges = new Map();
    const allowed = new Set(fields.split(','));
    let nextPrivate = -1;
    const scope = () => new Map();
    const resolveId = (raw, local) => {
      const id = idOf(raw);
      if (id >= 0) return id;
      if (!local.has(id)) local.set(id, nextPrivate--);
      return local.get(id);
    };
    const add = (raw, local) => {
      const id = resolveId(raw?.Id, local);
      if (!id) return 0;

      const p = Object.fromEntries(Object.entries(raw).filter(([name]) => allowed.has(name)));
      for (const field of ['Father', 'Mother', 'BioFather', 'BioMother'])
        if (field in p) p[field] = resolveId(p[field], local);
      if (p.Spouses && typeof p.Spouses === 'object') {
        p.Spouses = Object.fromEntries(Object.entries(p.Spouses).map(([key, value]) => {
          const spouseId = resolveId(value?.Id ?? value?.id ?? key, local);
          return [spouseId, {
            ...value,
            Id: spouseId
          }];
        }).filter(([id]) => id));
      }
      people.set(id, {
        ...people.get(id),
        ...p,
        Id: id
      });
      return id;
    };
    async function read(action, params) {
      for (let attempt = 0; ; attempt++) {
        signal?.throwIfAborted();
        try {
          const out = await api(action, {
            fields,
            ...params
          }, signal);
          if (out?.status && out.status !== '0') throw new WikiTreeStatus(out.status);
          return out;
        } catch (error) {
          if (attempt >= 2 || !(error?.status === 429 || limited.test(error?.message))) throw error;
          const wait = Number.isFinite(error.retryAfter) ? Math.max(error.retryAfter, 1000) : 1000 * 2 ** attempt;
          if (wait > 30000) throw localizedError('api.rateLimited', 'WikiTree has rate-limited this request. Please try again later.');
          onProgress(people.size, 0, t('api.rateLimitWaiting', 'WikiTree asked Publisher to slow down. Waiting before resuming…'));
          await pause(wait, signal);
        }
      }
    }
    async function getPeople(keys) {
      const out = await read('getPeople', {
        keys: keys.join(',')
      });
      if (!out?.people) throw localizedError('api.noProfileList', 'WikiTree did not return a profile list.');
      const local = scope();
      const ids = Object.values(out.people).map(p => add(p, local)).filter(Boolean);
      return {
        out,
        local,
        ids
      };
    }
    async function getChildren(keys) {
      let out;
      try {
        out = await read('getRelatives', {
          keys: keys.join(','),
          getChildren: 1,
          getSpouses: 1
        });
        const capped = Array.isArray(out?.items) ? out.items.find(item => ceiling.test(String(item.status ?? ''))) : null;
        if (capped) throw new WikiTreeStatus(capped.status);
      } catch (error) {
        if (keys.length > 1 && ceiling.test(error?.message)) {
          const half = Math.ceil(keys.length / 2);
          return [...await getChildren(keys.slice(0, half)), ...await getChildren(keys.slice(half))];
        }
        throw error;
      }
      if (!Array.isArray(out?.items)) throw localizedError('api.noChildrenList', 'WikiTree did not return a children list.');
      const target = new Set(keys),
        next = new Set(),
        seen = new Set(),
        local = scope();
      for (const item of out.items) {
        if (item.status && item.status !== '0') throw new WikiTreeStatus(item.status);
        const parent = Number(item.user_id ?? item.person?.Id ?? item.key);
        if (!target.has(parent)) continue;
        seen.add(parent);
        if (item.person) add(item.person, local);
        if (!people.has(parent)) continue;
        for (const raw of Object.values(item.person?.Children ?? item.Children ?? {})) {
          const child = add(raw, local);
          if (!child || child === parent) continue;
          if (!childEdges.has(parent)) childEdges.set(parent, new Set());
          childEdges.get(parent).add(child);
          next.add(child);
        }
      }
      if (seen.size !== target.size) throw localizedError('api.incompleteChildrenList', 'WikiTree did not finish returning children for this branch.');
      return [...next];
    }
    const initial = await getPeople([key]);
    const rootResult = initial.out.resultByKey ?? initial.out.resultsByKey ?? {};
    const rootId = resolveId(rootResult[key]?.Id ?? Object.values(rootResult)[0]?.Id, initial.local) ||
      initial.ids.find(id => people.get(id)?.Name?.toLowerCase() === key.toLowerCase());
    if (!rootId || !people.has(rootId)) throw localizedError('api.noStartingProfile', 'WikiTree did not return that starting profile.');
    let frontier = [rootId],
      level = 1;
    const seen = new Set();
    const requested = generations ?? Infinity;
    onProgress(people.size, level);
    while (frontier.length && level < requested) {
      signal?.throwIfAborted();
      const next = new Set();
      if (direction === 'ancestors') {
        const parents = new Set();
        for (const id of frontier) {
          const p = people.get(id);
          for (const parent of [parentId(p, 'Father', parentMode), parentId(p, 'Mother', parentMode)])
            if (parent && !seen.has(parent) && parent !== rootId) parents.add(parent);
        }
        const missing = [...parents].filter(id => id > 0 && !people.has(id));
        for (const batch of chunks(missing, PEOPLE_BATCH)) {
          await getPeople(batch);
          onProgress(people.size, level + 1);
        }
        for (const id of parents) {
          seen.add(id);
          if (people.has(id)) next.add(id);
        }
      } else {
        for (const batch of chunks(frontier.filter(id => id > 0 && !seen.has(id)), RELATIVES_BATCH)) {
          for (const id of batch) seen.add(id);
          for (const child of await getChildren(batch))
            if (!seen.has(child)) next.add(child);
          onProgress(people.size, level + 1);
        }
        // Even a child who was already visited can still have another valid parent;
        // the separately stored edges preserve those links without re-requesting them.
      }
      if (!next.size) break;
      frontier = [...next];
      level++;
      onProgress(people.size, level);
    }
    const lineageIds = new Set(people.keys());
    onProgress(people.size, level, t('api.retrievingRelationships', 'Retrieving marriage and spouse information…'), 'relationships');
    // Per-person children responses need not include a child’s own marriages.
    // Refresh missing relationship fields from the same authenticated API before export.
    if (direction === 'descendants') {
      const unresolved = [...lineageIds].filter(id => id > 0 && !Object.hasOwn(people.get(id), 'Spouses'));
      for (const batch of chunks(unresolved, PEOPLE_BATCH)) {
        await getPeople(batch);
        onProgress(people.size, level, t('api.retrievingMarriages', 'Retrieving marriage information…'), 'relationships');
      }
    }
    const spouseIds = new Set([...people.values()].flatMap(p => Object.keys(p.Spouses ?? {}).map(idOf))
      .filter(id => id > 0 && !people.has(id)));
    for (const batch of chunks(spouseIds, PEOPLE_BATCH)) {
      await getPeople(batch);
      onProgress(people.size, level, t('api.retrievingSpouses', 'Retrieving spouse information ({count} profiles)…', { count: people.size }), 'relationships');
    }
    if (!await confirmLogin({
      uid: session.id
    }, signal, api)) throw localizedError('api.sessionEndedFamily', 'Your WikiTree session ended while loading the family. No book was generated.');
    return {
      people,
      rootId,
      lineageIds,
      childEdges,
      parentMode
    };
  }

  async function loadBiographies({
    ids,
    session,
    signal,
    onProgress = () => { },
    api = request
  }) {
    if (!session?.id || !await confirmLogin({
      uid: session.id
    }, signal, api)) {
      throw localizedError('api.sessionExpired', 'Your WikiTree session is no longer active.');
    }

    const keys = [...new Set(Array.from(ids, idOf))]
      .filter(id => id > 0);

    const biographies = new Map();
    let completed = 0;

    for (const batch of chunks(keys, 25)) {
      signal?.throwIfAborted();

      let result;

      for (let attempt = 0; ; attempt++) {
        try {
          result = await api('getPeople', {
            keys: batch.join(','),
            fields: 'Id,Name,Privacy,Bio',
            bioFormat: 'html'
          }, signal);

          if (result?.status && String(result.status) !== '0') {
            throw new WikiTreeStatus(result.status);
          }

          break;

        } catch (error) {
          if (
            attempt >= 2 ||
            !(error?.status === 429 || limited.test(error?.message))
          ) {
            throw error;
          }

          const wait = Number.isFinite(error.retryAfter) ?
            Math.max(error.retryAfter, 1000) :
            1000 * 2 ** attempt;

          if (wait > 30000) {
            throw localizedError(
              'api.biographyRateLimited',
              'WikiTree has rate-limited biography retrieval. Please try again later.'
            );
          }

          onProgress(
            completed,
            keys.length,
            t('api.biographyRateLimitWaiting', 'WikiTree asked Publisher to slow down. Waiting before resuming...')
          );

          await pause(wait, signal);
        }
      }

      if (!result?.people || typeof result.people !== 'object') {
        throw localizedError(
          'api.noBiographyData',
          'WikiTree did not return biography data.'
        );
      }

      const requested = new Set(batch);

      for (const person of Object.values(result.people)) {
        const id = idOf(person?.Id);

        if (!requested.has(id)) continue;

        if (typeof person.bioHTML === 'string' && person.bioHTML.trim()) {
          biographies.set(id, person.bioHTML);
        }
      }

      completed += batch.length;

      onProgress(
        completed,
        keys.length,
        t('api.retrievingBiographies', 'Retrieving biographies from WikiTree ({completed} of {total} profiles)...',
          { completed, total: keys.length })
      );
    }

    signal?.throwIfAborted();

    if (!await confirmLogin({
      uid: session.id
    }, signal, api)) {
      throw localizedError(
        'api.sessionEndedBiographies',
        'Your WikiTree session ended while retrieving biographies.'
      );
    }

    return biographies;
  }

  return {
    endpoint,
    appId,
    fields,
    request,
    loginURL,
    confirmLogin,
    profileKey,
    parentId,
    loadFamily,
    loadBiographies
  };
})();