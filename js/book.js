/**
 * WikiTree Publisher: Genealogy book assembly
 *
 * Turns a starting profile and its family relationships into a numbered
 * ancestor or descendant book. Builds each format's entries and selects
 * generated summaries or profile biographies and sources.
 *
 * Copyright © 2026 Steve Harris - https://github.com/harrislineage
 * SPDX-License-Identifier: Apache-2.0
 */

'use strict';

const book = (() => {
  const {
    parentId
  } = api;

  const t = (key, fallback, params = {}) => window.PublisherI18n?.t('book.' + key, params, fallback) ?? fallback.replace(/\{(\w+)\}/g, (match, name) => params[name] ?? match);

  const formats = {
    ahnentafel: {
      direction: 'ancestors',
      get label() {
        return t('formatAhnentafel', 'Ahnentafel');
      }
    },
    pedigree: {
      direction: 'ancestors',
      get label() {
        return t('formatPedigree', 'Pedigree / Lineage Chart');
      }
    },
    register: {
      direction: 'descendants',
      get label() {
        return t('formatRegister', 'Register (NEHGS)');
      }
    },
    ngsq: {
      direction: 'descendants',
      get label() {
        return t('formatNGSQ', 'Modified Register (NGSQ)');
      }
    },
    henry: {
      direction: 'descendants',
      get label() {
        return t('formatHenry', 'Henry');
      }
    },
    aboville: {
      direction: 'descendants',
      get label() {
        return t('formatAboville', 'd’Aboville');
      }
    }
  };

  const months = 'January February March April May June July August September October November December'.split(' ');
  const shortMonths = 'Jan. Feb. March April May June July Aug. Sept. Oct. Nov. Dec.'.split(' ');
  const val = x => typeof x === 'string' ? x.trim() : '';
  const join = (...a) => a.filter(Boolean).join(' ');

  function monthName(number, short = false) {
    const names = short ? shortMonths : months;
    const name = names[number - 1];

    return name ? t(
      (short ? 'shortMonth' : 'month') + number,
      name
    ) : '';
  }

  function dateInfo(raw, qual, decade, short = false) {
    const m = /^(\d{4})(?:-(\d{2})(?:-(\d{2}))?)?$/.exec(val(raw));

    if (!m || m[1] === '0000') {
      const decadeMatch = /^(\d{3}0)s$/.exec(val(decade));

      return {
        value: decadeMatch ? t('dateDecade', '{year}s', {
          year: decadeMatch[1]
        }) : '',
        day: false,
        qualified: false
      };
    }

    const month = monthName(Number(m[2]), short),
      day = Number(m[3]),
      year = m[1];

    const hasDay = Boolean(month && day >= 1 && day <= 31);

    let value = hasDay ?
      t('dateFull', '{day} {month} {year}', { day, month, year }) :
      month ?
      t('dateMonthYear', '{month} {year}', { month, year }) :
      year;

    const qualifiers = {
      about: ['dateAbout', 'about {date}'],
      before: ['dateBefore', 'before {date}'],
      after: ['dateAfter', 'after {date}'],
      guess: ['dateProbably', 'probably {date}'],
      uncertain: ['datePossibly', 'possibly {date}']
    };

    const qualifier = qualifiers[val(qual).toLowerCase()];

    if (qualifier) {
      value = t(qualifier[0], qualifier[1], {
        date: value
      });
    }

    return {
      value,
      day: hasDay,
      qualified: Boolean(qualifier)
    };
  }

  function date(raw, qual, decade, short = false) {
    return dateInfo(raw, qual, decade, short).value;
  }

  function dateAndPlace(d, place) {
    if (d && place) {
      return t('dateAndPlace', '{date} in {place}', {
        date: d,
        place
      });
    }

    if (place) {
      return t('placeOnly', 'in {place}', {
        place
      });
    }

    return d;
  }

  function life(p, kind, short = false) {
    const d = date(
      p[kind + 'Date'],
      p.DataStatus?.[kind + 'Date'],
      p[kind + 'DateDecade'],
      short
    );
    const place = val(p[kind + 'Location']);
    return dateAndPlace(d, place);
  }

  const display = p => p ? join(p.FirstName || p.RealName, p.MiddleName, p.LastNameAtBirth || p.LastNameCurrent, p.Suffix) : '';
  const name = p => display(p) || t('detailsNotAvailable', 'Details not available');
  const keyOf = (p) => val(p?.Name);
  const profileURL = p => keyOf(p) ? 'https://www.wikitree.com/wiki/' + encodeURIComponent(keyOf(p)) : '';

  function vitals(p) {
    const b = life(p, 'Birth'),
      d = life(p, 'Death');

    const birth = b ? t('bornSentence', 'Born {event}.', {
      event: b
    }) : '';

    const death = d ? t('diedSentence', 'Died {event}.', {
      event: d
    }) : '';

    return birth && death ?
      t('vitalsBoth', '{birth} {death}', { birth, death }) :
      birth || death;
  }

  const hasDetails = p => Boolean(display(p));
  const values = p => p && typeof p === 'object' ? Object.entries(p) : [];
  const validId = id => Number.isSafeInteger(Number(id)) && Number(id) !== 0;
  const safeNumber = n => n <= BigInt(Number.MAX_SAFE_INTEGER) ? Number(n) : String(n);

  function collectAsc(rootId, people, max, parentMode = 'primary', crossReference = false) {
    const list = [];
    const seen = new Map();
    const queue = [{
      id: rootId,
      n: 1n,
      g: 1,
      path: null
    }];
    for (let i = 0; i < queue.length; i++) {
      const {
        id,
        n,
        g,
        path
      } = queue[i];
      if (g > max || !people.has(id)) continue;
      let cycle = false;
      for (let step = path; step; step = step.parent) {
        if (step.id === id) {
          cycle = true;
          break;
        }
      }
      if (cycle) continue;
      const p = people.get(id);
      if (crossReference && seen.has(id)) {
        list.push({
          p,
          n,
          g,
          reference: seen.get(id)
        });
        continue;
      }
      if (crossReference) seen.set(id, n);
      list.push({
        p,
        n,
        g
      });
      if (g === max) continue;
      const step = {
        id,
        parent: path
      };
      const father = parentId(p, 'Father', parentMode);
      if (validId(father) && people.has(father)) {
        queue.push({
          id: father,
          n: n * 2n,
          g: g + 1,
          path: step
        });
      }
      const mother = parentId(p, 'Mother', parentMode);
      if (validId(mother) && people.has(mother)) {
        queue.push({
          id: mother,
          n: n * 2n + 1n,
          g: g + 1,
          path: step
        });
      }
    }
    return list;
  }

  const yearOf = p => /^\d{4}/.exec(val(p.BirthDate))?.[0] || '0000';
  const orderKey = p => {
    const y = yearOf(p),
      q = val(p.DataStatus?.BirthDate);
    if (y === '0000' || ['before', 'after'].includes(q)) return null;
    const parts = p.BirthDate.split('-');
    const min = y + (parts[1] && parts[1] !== '00' ? parts[1] : '01') + (parts[2] && parts[2] !== '00' ? parts[2] : '01');
    const max = y + (parts[1] && parts[1] !== '00' ? parts[1] : '12') + (parts[2] && parts[2] !== '00' ? parts[2] : '31');
    return {
      min,
      max,
      q
    };
  };

  function pathHas(row, id) {
    for (let r = row; r; r = r.previous)
      if (r.p.Id === id) return true;
    return false;
  }

  function collectDesc(rootId, people, max, lineageIds, childEdges) {
    const children = new Map();
    for (const [id, p] of people)
      if (!lineageIds || lineageIds.has(id)) {
        for (const pid of new Set([Number(p.Father), Number(p.Mother)].filter(validId))) {
          if (id === pid) continue;
          if (!children.has(pid)) children.set(pid, []);
          children.get(pid).push(id);
        }
      }
    for (const [parent, ids] of childEdges ?? []) {
      const known = new Set(children.get(parent) || []);
      for (const id of ids)
        if (id !== parent && people.has(id)) known.add(id);
      children.set(parent, [...known]);
    }
    const list = [],
      byId = new Map();
    let orderUncertain = false,
      overlaps = false;
    const queue = [{
      id: rootId,
      g: 1,
      path: [],
      previous: null
    }];
    for (let index = 0; index < queue.length; index++) {
      const {
        id,
        g,
        path,
        previous
      } = queue[index];
      if (g > max || !people.has(id)) continue;
      if (byId.has(id)) {
        overlaps = true;
        continue;
      }
      const p = people.get(id);
      const row = {
        p,
        g,
        path,
        previous,
        kids: [],
        byId
      };
      byId.set(id, row);
      list.push(row);
      if (g === max) continue;
      const siblings = (children.get(id) || []).map(id => ({
        id,
        k: orderKey(people.get(id))
      }));
      siblings.sort((a, b) => (a.k?.min || '99999999').localeCompare(b.k?.min || '99999999') || a.id - b.id);
      if (siblings.length > 1 && siblings.some(({
        k
      }, i) => !k || ['guess', 'about', 'uncertain'].includes(k.q) || (i > 0 && siblings[i - 1].k?.max >= k.min)))
        orderUncertain = true;
      siblings.forEach(({
        id: kid
      }, i) => {
        if (kid === rootId || pathHas(row, kid)) {
          overlaps = true;
          return;
        }
        row.kids.push({
          kid,
          seq: i + 1
        });
        queue.push({
          id: kid,
          g: g + 1,
          path: [...path, i + 1],
          previous: row
        });
      });
    }
    return {
      list,
      orderUncertain,
      overlaps
    };
  }

  const roman = n => {
    let out = '';
    for (const [v, k] of [
      [1000, 'm'],
      [900, 'cm'],
      [500, 'd'],
      [400, 'cd'],
      [100, 'c'],
      [90, 'xc'],
      [50, 'l'],
      [40, 'xl'],
      [10, 'x'],
      [9, 'ix'],
      [5, 'v'],
      [4, 'iv'],
      [1, 'i']
    ])
      while (n >= v) {
        n -= v;
        out += k;
      }
    return out;
  };

  const henry = i => i < 10 ? String(i) : i === 10 ? 'X' : i <= 35 ? 'ABCDEFGHIJKLMNOPQRSTUVWYZ'[i - 11] : '(' + i + ')';
  const pathNumber = (row, format) => format === 'henry' ? '1' + row.path.map(henry).join('') : [1, ...row.path].join('.');
  const p = (text, style = 'body') => ({
    type: 'p',
    text,
    style
  });
  const plain = text => ({
    text
  });

  function templateRuns(key, fallback, params = {}) {
    const placeholders = Object.fromEntries(
      Object.keys(params).map(name => [name, '{' + name + '}'])
    );

    const template = t(key, fallback, placeholders);
    const runs = [];
    const pattern = /\{(\w+)\}/g;

    let offset = 0;

    for (const match of template.matchAll(pattern)) {
      if (match.index > offset) {
        runs.push(plain(template.slice(offset, match.index)));
      }

      if (Object.prototype.hasOwnProperty.call(params, match[1])) {
        const value = params[match[1]];

        if (Array.isArray(value)) {
          runs.push(...value);
        } else if (value !== undefined && value !== null && value !== '') {
          runs.push(plain(String(value)));
        }
      } else {
        runs.push(plain(match[0]));
      }

      offset = match.index + match[0].length;
    }

    if (offset < template.length) {
      runs.push(plain(template.slice(offset)));
    }

    return runs;
  }

  const identity = x => ({
    id: String(x.Id),
    name: name(x),
    surname: val(x.LastNameAtBirth) || val(x.LastNameCurrent),
    given: join(x.FirstName || x.RealName, x.MiddleName, x.Suffix),
    lifespan: [yearOf(x) === '0000' ? '' : yearOf(x), /^\d{4}/.exec(val(x.DeathDate))?.[0]].filter(y => y && y !== '0000').join('–'),
    key: keyOf(x)
  });
  const personRun = (x, skip, styling = {}) => skip(x) ?
    plain(t('nameNotAvailable', 'Name not available')) : {
      text: name(x),
      url: profileURL(x) || undefined,
      person: identity(x),
      ...styling
    };
  const line = (runs, style = 'body') => ({
    ...p(runs.map(r => r.text).join(''), style),
    runs
  });
  const punctuate = (runs, tail) => [...runs, plain(tail)];

  const joinedPeople = (people, skip) => people.reduce((runs, x) => {
    const person = [personRun(x, skip)];

    return runs.length ?
      templateRuns('joinedPeople', '{first} and {second}', {
        first: runs,
        second: person
      }) :
      person;
  }, []);

  const titledEntry = (prefix, person, skip) => line([plain(prefix), personRun(person, skip)], 'subheading');
  const h = text => p(text, 'heading');
  const sub = text => p(text, 'subheading');
  const related = (person, people, skip) => values(person.Spouses).flatMap(([id, relation]) => {
    const spouse = people.get(Number(relation?.Id ?? relation?.id ?? id));
    if (!spouse || skip(spouse)) return [];

    const marriageDate = dateInfo(
      relation?.MarriageDate ?? relation?.marriage_date,
      relation?.DataStatus?.MarriageDate ?? relation?.data_status?.marriage_date
    );

    const d = marriageDate.value;

    const where = val(
      relation?.MarriageLocation ?? relation?.marriage_location
    ); const marriageEnd = dateInfo(
      relation?.MarriageEndDate ?? relation?.marriage_end_date,
      relation?.DataStatus?.MarriageEndDate ?? relation?.data_status?.marriage_end_date
    );

    const end = marriageEnd.value;

    return [{
      spouse,
      detail: dateAndPlace(d, where),
      d,
      where,
      end,
      marriageDate,
      marriageEnd,
      sortDate: val(relation?.MarriageDate ?? relation?.marriage_date)
        .replace(/^0000.*$/, '')
    }];
  }).sort((a, b) => {
    const aDate = a.sortDate || '9999-99-99';
    const bDate = b.sortDate || '9999-99-99';

    return aDate.localeCompare(bDate);
  });

  function marriageEndSentence(end, info) {
    if (!end) return '';

    if (info.qualified) {
      return t('marriageEndedQualified', ' The marriage ended {date}.', {
        date: end
      });
    }

    if (info.day) {
      return t('marriageEndedOn', ' The marriage ended on {date}.', {
        date: end
      });
    }

    return t('marriageEndedIn', ' The marriage ended in {date}.', {
      date: end
    });
  }

  function entry(who, people, skip, options = {}) {
    if (!who) return [];
    const out = [];
    const basics = vitals(who);
    if (basics) out.push(p(basics));
    if (options.parents) {
      const parents = [people.get(+who.Father), people.get(+who.Mother)].filter(x => x && !skip(x));

      if (parents.length) {
        out.push(line(templateRuns('childOf', 'Child of {parents}.', {
          parents: joinedPeople(parents, skip)
        })));
      }
    }
    for (const {
      spouse,
      detail,
      end,
      marriageEnd
    }
      of related(who, people, skip)) {
      out.push(line(templateRuns(
        detail ? 'marriedWithDetail' : 'married',
        detail ? 'Married {spouse} {detail}.{end}' : 'Married {spouse}.{end}',
        {
          spouse: [personRun(spouse, skip)],
          detail,
          end: marriageEndSentence(end, marriageEnd)
        }
      )));

      if (options.spouseVitals && vitals(spouse)) {
        out.push(line(templateRuns('spouseVitals', '{spouse}: {vitals}', {
          spouse: [personRun(spouse, skip)],
          vitals: vitals(spouse)
        }), 'spouse'));
      }
    }
    return out;
  }

  function namedGeneration(who, skip, g, {
    smallCaps = true,
    italics = false,
    short = false
  } = {}) {
    if (skip(who)) return [plain(t('nameNotAvailable', 'Name not available'))];
    const ref = personRun(who, skip, {
      smallCaps,
      italics
    });
    const given = join(who.FirstName || who.RealName, short ? '' : who.MiddleName);
    const rest = join(who.LastNameAtBirth || who.LastNameCurrent, who.Suffix);
    return given ? [{
      ...ref,
      text: given
    }, {
      text: String(g),
      sup: true
    }, ...(!short && rest ? [plain(' '), {
      ...ref,
      text: rest
    }] : [])] : [ref, {
      text: String(g),
      sup: true
    }];
  }

  const event = (x, kind, short = false) => life(x, kind, short);

  const declaration = (x, short = false) => {
    const b = event(x, 'Birth', short),
      d = event(x, 'Death', short);

    return [
      b && t(
        short ? 'birthAbbreviated' : 'wasBorn',
        short ? 'b. {event}' : 'was born {event}',
        { event: b }
      ),
      d && t(
        short ? 'deathAbbreviated' : 'died',
        short ? 'd. {event}' : 'died {event}',
        { event: d }
      )
    ].filter(Boolean);
  };

  function joinedFacts(facts, short = false) {
    if (facts.length < 2) return facts[0] || '';

    return facts.slice(1).reduce((first, second) => t(
      short ? 'factsSemicolon' : 'joinedPeople',
      short ? '{first}; {second}' : '{first} and {second}',
      { first, second }
    ), facts[0]);
  }

  function biographyContent(person, biographies, skip) {
    const html = !skip(person) && biographies?.get(person.Id);

    if (html) {
      const blocks = window.PublisherBiography.convert(html);
      if (blocks.length) return blocks;
    }

    return [p(t('biographyNotAvailable', 'Biography not available.'))];
  }

  function registerSketch(row, num, people, skip, biographyMode = false) {
    const who = row.p;
    const visible = !skip(who);
    const runs = [plain(num + '. '), ...namedGeneration(who, skip, row.g)];
    const lineage = [];
    for (let parent = row.previous; parent; parent = parent.previous) {
      if (!skip(parent.p)) lineage.push(namedGeneration(parent.p, skip, parent.g, {
        smallCaps: false,
        italics: true,
        short: true
      }));
    }
    if (lineage.length) runs.push(plain(' ('), ...lineage.flatMap((a, i) => [...(i ? [plain(', ')] : []), ...a]), plain(')'));
    if (biographyMode) return [line(runs, 'registerMain')];

    const facts = declaration(who);
    if (facts.length) {
      runs.push(plain(visible ?
        t('registerFacts', ' {facts}.', {
          facts: joinedFacts(facts)
        }) :
        t('registerHiddenFacts', '. {vitals}', {
          vitals: vitals(who)
        })
      ));
    }

    const marriages = related(who, people, skip);
    const given = visible ? (join(who.FirstName || who.RealName) || name(who)) : t('thisPerson', 'This person');

    const marriage = (relation, i, inFirst = false) => {
      const marriageDate = relation.d;
      const day = relation.marriageDate.day && !relation.marriageDate.qualified;

      const datePart = marriageDate ? t(
        day ? 'marriageDateOn' : 'marriageDateIn',
        day ? 'on {date}' : 'in {date}',
        { date: marriageDate }
      ) : '';

      const place = relation.where ? t('placeOnly', 'in {place}', {
        place: relation.where
      }) : '';

      const location = place && datePart ?
        t('marriagePlaceDate', '{place} {date}', {
          place,
          date: datePart
        }) :
        place || datePart;

      const spouseFacts = declaration(relation.spouse);

      const params = {
        subject: [{
          ...personRun(who, skip),
          text: given
        }],
        spouse: [personRun(relation.spouse, skip, {
          smallCaps: true
        })],
        location: location ? t('registerMarriageLocation', ' {location}', {
          location
        }) : '',
        spouseFacts: spouseFacts.length ? t('registerSpouseFacts', ', who {facts}', {
          facts: joinedFacts(spouseFacts)
        }) : '',
        end: marriageEndSentence(relation.end, relation.marriageEnd)
      };

      if (inFirst && !facts.length) {
        return templateRuns(
          'registerMarriageNoFacts',
          ' married {spouse}{location}{spouseFacts}.{end}',
          params
        );
      }

      return [
        ...(inFirst ? [plain(' ')] : []),
        ...templateRuns(
          i ? 'registerAlsoMarried' : 'registerMarried',
          i ?
            '{subject} also married {spouse}{location}{spouseFacts}.{end}' :
            '{subject} married {spouse}{location}{spouseFacts}.{end}',
          params
        )
      ];
    };

    if (marriages.length) runs.push(...marriage(marriages[0], 0, true));
    return [line(runs, 'registerMain'), ...marriages.slice(1).map((x, i) => line(marriage(x, i + 1), 'registerMore'))];
  }

  function createBook({
    rootId,
    people,
    lineageIds,
    childEdges,
    parentMode = 'primary'
  }, {
    format,
    generations,
    content = 'summaries',
    biographies = new Map()
  }) {
    const config = formats[format];

    const root = people.get(rootId);
    if (!config || !root) throw new Error(t('invalidBookSelection', 'Choose a book format and a starting profile available through the WikiTree API.'));
    // Missing names are not a reason to suppress other fields the API returned.
    const skip = x => !hasDetails(x);
    const biographyMode = content === 'biographies' && format !== 'pedigree';
    const biographyIds = new Set();
    const hideName = x => skip(x) ? t('nameNotAvailable', 'Name not available') : name(x);
    const rootName = display(root);
    const title = rootName ? t('genealogyOf', 'The Genealogy of {name}', {
      name: rootName
    }) : t('familyGenealogy', 'Family Genealogy');

    const maximum = generations ?? Infinity;
    let covered = 1;
    const blocks = [],
      warnings = [];
    if (config.direction === 'ancestors') {
      const rows = collectAsc(
        rootId,
        people,
        maximum,
        parentMode,
        format === 'ahnentafel'
      );
      covered = rows.at(-1)?.g ?? 1;
      if (rows.some(({
        p
      }) => skip(p))) warnings.push(t('missingProfileNames', 'WikiTree did not return a name for some profiles.'));
      if (format === 'pedigree') {
        const byNumber = new Map(rows.map(x => [x.n, x]));

        // Cache by ancestral couple, not by profile ID.
        const pedigreeMarriages = new Map();

        const marriageBetween = (person, spouse) => {
          if (!person || !spouse || skip(person) || skip(spouse)) {
            return '';
          }

          if (!person.Id || !spouse.Id || person.Id === spouse.Id) {
            return '';
          }

          for (const [id, relation] of values(person.Spouses)) {
            const spouseId = Number(
              relation?.Id ?? relation?.id ?? id
            );

            if (spouseId !== Number(spouse.Id)) continue;

            const marriageDate = date(
              relation?.MarriageDate ?? relation?.marriage_date,
              relation?.DataStatus?.MarriageDate ??
                relation?.data_status?.marriage_date
            );

            if (marriageDate) return marriageDate;
          }

          return '';
        };

        const pedigreeMarriage = number => {
          // The original starting profile has no relevant spouse.
          if (number === 1n) return '';

          // Even and odd Ahnentafel numbers form parental pairs.
          const fatherNumber = number - number % 2n;

          if (pedigreeMarriages.has(fatherNumber)) {
            return pedigreeMarriages.get(fatherNumber);
          }

          const father = byNumber.get(fatherNumber)?.p;
          const mother = byNumber.get(fatherNumber + 1n)?.p;

          // Use the same marriage date for both parents.
          // Check both relationship records if necessary.
          const marriageDate =
            marriageBetween(father, mother) ||
            marriageBetween(mother, father);

          pedigreeMarriages.set(fatherNumber, marriageDate);

          return marriageDate;
        };

        for (const {
          n,
          g,
          p: person
        }
          of rows.filter(({
            n,
            g
          }) => (g - 1) % 3 === 0 && (g === 1 || (g < covered && (byNumber.has(n * 2n) || byNumber.has(n * 2n + 1n)))))) {
          const depth = Math.min(4, covered - g + 1);
          const cols = [];
          for (let j = 0; j < depth; j++) {
            const group = [];
            for (let i = 0; i < 2 ** j; i++) {
              const number = n * 2n ** BigInt(j) + BigInt(i),
                row = byNumber.get(number),
                who = row?.p;
              const b = who ? date(who.BirthDate, who.DataStatus?.BirthDate, who.BirthDateDecade) : '';
              const d = who ? date(who.DeathDate, who.DataStatus?.DeathDate, who.DeathDateDecade) : '';
              const marriage = pedigreeMarriage(number);

              group.push({
                n: safeNumber(number),
                name: who ? hideName(who) : t('notAvailable', 'Not available'),
                dates: [
                  b ? t('birthAbbreviated', 'b. {event}', {
                    event: b
                  }) : '',
                  marriage ? t('marriageAbbreviated', 'm. {event}', {
                    event: marriage
                  }) : '',
                  d ? t('deathAbbreviated', 'd. {event}', {
                    event: d
                  }) : ''
                ].filter(Boolean).join('\n'),
                url: who && !skip(who) ? profileURL(who) : '',
                person: who && !skip(who) ? identity(who) : undefined
              });
            }
            cols.push(group);
          }
          blocks.push({
            type: 'chart',
            title: skip(person) ?
              t('pedigreeChart', 'Pedigree Chart') :
              t('pedigreeOf', 'Pedigree of {name}', {
                name: name(person)
              }),
            chartNumber: safeNumber(n),
            cols
          });
        }
      } else {
        let g = 0;
        for (const row of rows) {
          if (g !== row.g) {
            blocks.push({
              ...h(t('generationHeading', 'Generation {number}', {
                number: (g = row.g)
              })),
              generation: g
            });
          }

          if (row.reference !== undefined) {
            blocks.push(
              line([
                plain(row.n + '. '),
                personRun(row.p, skip),
                plain('. ' + t('seeNumber', 'See No. {number}.', {
                  number: row.reference
                }))
              ], 'subheading')
            );

            continue;
          }

          if (!skip(row.p) && row.p.Id > 0) {
            biographyIds.add(row.p.Id);
          }

          blocks.push(
            titledEntry(row.n + '. ', row.p, skip),
            ...(biographyMode ?
              biographyContent(row.p, biographies, skip) :
              entry(row.p, people, skip, {
                parents: false
              }))
          );
        }
      }
    } else {
      const {
        list,
        orderUncertain,
        overlaps
      } = collectDesc(rootId, people, maximum, lineageIds, childEdges);
      covered = list.at(-1)?.g ?? 1;
      if (list.some(({
        p
      }) => skip(p))) warnings.push(t('missingProfileNames', 'WikiTree did not return a name for some profiles.'));
      if (orderUncertain) warnings.push(t('siblingOrderUncertain', 'Some sibling birth order could not be verified. Numbering follows the displayed order for those families.'));
      if (overlaps) warnings.push(t('descendantOverlaps', 'A descendant appears in more than one branch; the book cross-references their first entry rather than repeating it.'));
      const formal = format === 'register' || format === 'ngsq';
      const numbers = new Map();
      if (formal) {
        let counter = 1;
        for (const row of list)
          if (format === 'ngsq' || !row.previous || row.kids.length) numbers.set(row.p.Id, counter++);
      } else
        for (const row of list) numbers.set(row.p.Id, pathNumber(row, format));
      let g = 0;
      for (const row of list) {
        if (formal && !row.kids.length && row.previous) continue;
        if (g !== row.g) blocks.push({
          ...h(t('generationHeading', 'Generation {number}', {
            number: (g = row.g)
          })),
          generation: g
        });
        const n = numbers.get(row.p.Id);
        if (!skip(row.p) && row.p.Id > 0) biographyIds.add(row.p.Id);

        if (biographyMode) {
          if (format === 'register') {
            blocks.push(...registerSketch(row, n, people, skip, true));
          } else {
            blocks.push(titledEntry(n + '. ', row.p, skip));
          }

          blocks.push(...biographyContent(row.p, biographies, skip));

        } else if (format === 'register') {
          blocks.push(...registerSketch(row, n, people, skip));
        } else {
          blocks.push(
            titledEntry(n + '. ', row.p, skip),
            ...entry(row.p, people, skip, {
              parents: formal,
              spouseVitals: formal
            })
          );
        }
        if (!formal) {
          for (const {
            kid,
            seq
          }
            of row.kids) {
            const other = row.byId.get(kid);
            if (other?.previous === row) continue;
            const alias = pathNumber({
              path: [...row.path, seq]
            }, format);
            const destination = numbers.get(kid);
            if (destination) blocks.push(line([
              plain(alias + '. '),
              personRun(people.get(kid), skip),
              plain('. ' + t('seeEntry', 'See entry {number}.', {
                number: destination
              }))
            ], 'child'));
          }
          continue;
        }
        if (!row.kids.length) continue;
        // Only group children under a spouse if that shared parentage and marriage are both returned.
        const marriages = related(row.p, people, skip);
        const grouped = new Map();
        const matches = new Map(marriages.map(({
          spouse
        }) => [spouse.Id, spouse]));
        for (const item of row.kids) {
          const child = people.get(item.kid);
          const other = [+child.Father, +child.Mother].find(id => id > 0 && id !== row.p.Id);
          const group = matches.has(other) ? other : 0;
          if (!grouped.has(group)) grouped.set(group, []);
          grouped.get(group).push(item);
        }
        for (const [id, kids] of grouped) {
          const style = format === 'register' ? 'registerKidsIntro' : 'label';
          blocks.push(id ?
            line(templateRuns('childrenOf', 'Children of {parents}:', {
              parents: joinedPeople([row.p, matches.get(id)], skip)
            }), style) :
            p(t('children', 'Children:'), style));
          for (const {
            kid,
            seq
          }
            of kids) {
            const child = people.get(kid),
              match = row.byId.get(kid),
              num = numbers.get(kid);
            const forward = Boolean(match?.kids.length),
              cross = match?.previous !== row;
            const marker = (format === 'ngsq' && forward ? '+' : '') + (num || '');
            const tail = join(vitals(child), cross && num ? t('seeEntry', 'See entry {number}.', {
              number: num
            }) : '');
            if (format === 'register') {
              const childFacts = declaration(child, true);
              const crossRef = cross && num ? ' ' + t('seeEntry', 'See entry {number}.', {
                number: num
              }) : '';
              const runs = [personRun(child, skip, {
                smallCaps: true
              }), plain((childFacts.length ?
                t('registerChildFacts', ', {facts}.', {
                  facts: joinedFacts(childFacts, true)
                }) :
                skip(child) ? '' : '.') + crossRef)];
              blocks.push({
                ...line(runs, 'registerChild'),
                carry: marker,
                roman: roman(seq) + '.',
                listedGeneration: match?.g ?? row.g + 1
              });
            } else blocks.push({
              ...line([plain(join(marker, roman(seq) + '.') + ' '), personRun(child, skip),
              plain('.' + (tail ? ' ' + tail : ''))
              ], 'child'),
              listedGeneration: match?.g ?? row.g + 1
            });
          }
        }
      }
    }
    if (!blocks.length) throw new Error(t('noBookEntries', 'No book entries were available for that starting profile.'));

    const now = new Date();

    const subtitle = config.direction === 'ancestors' ?
      t(
        covered === 1 ? 'ancestorSubtitleSingle' : 'ancestorSubtitlePlural',
        covered === 1 ? '{count} Generation of Ancestors' : '{count} Generations of Ancestors',
        { count: covered }
      ) :
      t(
        covered === 1 ? 'descendantSubtitleSingle' : 'descendantSubtitlePlural',
        covered === 1 ? '{count} Generation of Descendants' : '{count} Generations of Descendants',
        { count: covered }
      );

    const publicationDay = now.getUTCDate();
    const publicationMonth = monthName(now.getUTCMonth() + 1);
    const publicationYear = now.getUTCFullYear();

    return {
      biographyIds,
      content,
      title,
      rootName,
      rootURL: skip(root) ? '' : profileURL(root),
      subtitle,
      format: config.label,
      formatKey: format,
      generations: covered,
      blocks,
      warnings,
      date: t('publicationDate', '{month} {day}, {year}', {
        day: publicationDay,
        month: publicationMonth,
        year: publicationYear
      }),
      month: t('dateMonthYear', '{month} {year}', {
        month: publicationMonth,
        year: publicationYear
      })
    };
  }

  return {
    formats,
    date,
    createBook
  };
})();