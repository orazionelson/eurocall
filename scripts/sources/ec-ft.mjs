// Fonte 1: portale europeo Funding & Tenders (API di ricerca SEDIA).
// Stessa query della pagina "Calls for proposals" del portale: tipi 1 (grant), 2 (calls for proposals),
// 8 (finanziamento a cascata), 17 (manifestazione di interesse); stato aperto o in arrivo.
import { sanitizeHtml, toText, safeUrl } from '../lib/sanitize.mjs';
import { wallToIso, utcToDate } from '../lib/dates.mjs';

const API = 'https://api.tech.ec.europa.eu/search-api/prod/rest';
const PORTAL = 'https://ec.europa.eu/info/funding-tenders/opportunities/portal/screen/opportunities';
export const QUERY = { bool: { must: [
  { terms: { type: ['1', '2', '8', '17'] } },
  { terms: { status: ['31094501', '31094502'] } },
  { terms: { DATASOURCE: ['SEDIA'] } },
  { terms: { language: ['en'] } },
] } };
const PAGE = 100;   // l'API non restituisce più di 100 risultati per pagina

// codici frameworkProgramme → codice interno ed etichetta breve
export const PROGRAMMES = {
  43108390: ['HORIZON', 'Horizon Europe'],
  43152860: ['DIGITAL', 'Europa digitale'],
  43353764: ['ERASMUS', 'Erasmus+'],
  43251814: ['CREA', 'Europa creativa'],
  43251589: ['CERV', 'CERV'],
  43252405: ['LIFE', 'LIFE'],
  43332642: ['EU4H', 'EU4Health'],
  43089234: ['INNOVFUND', 'Innovation Fund'],
  43252476: ['SMP', 'Mercato unico (SMP)'],
  43251567: ['CEF', 'Meccanismo per collegare l\'Europa (CEF)'],
  44181033: ['EDF', 'Fondo europeo per la difesa (EDF)'],
  43298916: ['EURATOM', 'Euratom'],
  43254037: ['ESC', 'Corpo europeo di solidarietà'],
};
const STATUS = { 31094501: 'forthcoming', 31094502: 'open' };
const KIND = { 1: 'call', 2: 'call', 8: 'cascade', 17: 'interest' };
const MONTHS = ['january', 'february', 'march', 'april', 'may', 'june', 'july', 'august', 'september', 'october', 'november', 'december'];

const first = (m, k) => (Array.isArray(m[k]) ? m[k][0] : m[k]) ?? null;
const all = (m, k) => (Array.isArray(m[k]) ? m[k] : m[k] == null ? [] : [m[k]]);
const json = s => { try { return typeof s === 'string' ? JSON.parse(s) : s } catch { return null } };
const clean = s => (s == null ? '' : String(s).replace(/\s+/g, ' ').trim());
export const fileId = s => s.replace(/[^A-Za-z0-9._-]+/g, '_').slice(0, 120);

function form(parts) {
  const fd = new FormData();
  // ogni parte deve dichiarare application/json, altrimenti l'API risponde 500
  for (const [k, v] of Object.entries(parts)) fd.append(k, new Blob([JSON.stringify(v)], { type: 'application/json' }));
  return fd;
}
async function post(fetch, path, parts, signal) {
  const r = await fetch(`${API}/${path}`, { method: 'POST', body: form(parts), signal });
  if (!r.ok) throw new Error(`l'API di ricerca ha risposto HTTP ${r.status}`);
  return r.json();
}

/**
 * Ora della scadenza dei grant: deadlineDate riporta sempre 00:00. Se il testo delle condizioni indica
 * un'ora di Bruxelles subito dopo il giorno e il mese della scadenza (anno facoltativo), la si usa.
 */
export function timeFromText(text, date) {
  if (!text) return null;
  const [, mm, dd] = date.split('-').map(Number);
  const month = MONTHS[mm - 1];
  const d = `0?${dd}(?:st|nd|rd|th)?`;
  const dateRe = new RegExp(`(?<!\\d)${d}\\s+(?:of\\s+)?${month}\\b|\\b${month},?\\s+${d}(?!\\d)`, 'gi');
  const timeRe = /^[\s,]*(?:\d{4})?[\s,]*(?:at\s+|-\s*)?([01]?\d|2[0-3])[:.h]([0-5]\d)(?::00)?\s*(?:hrs?\.?|h\.?)?\s*[(,]?\s*(?:CET|CEST|Brussels(?: local)? time|Brussels)\b/i;
  let m;
  while ((m = dateRe.exec(text))) {
    const t = timeRe.exec(text.slice(m.index + m[0].length, m.index + m[0].length + 60));
    if (t) return t[1].padStart(2, '0') + ':' + t[2];
  }
  return null;
}

function deadlinesOf(m, type, condText) {
  const raw = [...new Set(all(m, 'deadlineDate'))].sort();
  const list = raw.map(d => {
    const wall = d.slice(0, 16), date = d.slice(0, 10), hm = d.slice(11, 16);
    if (type === '8') return hm === '00:00' ? date : wallToIso(wall);        // ora di Bruxelles, anche se marcata +0000
    if (type === '2') return utcToDate(Date.parse(d));                        // ora non verificata: solo la data
    if (hm !== '00:00') return wallToIso(wall);                               // grant con ora esplicita (es. 17:00)
    const t = timeFromText(condText, date);
    return t ? wallToIso(date + 'T' + t) : date;
  }).filter(Boolean);
  // la stessa data compare a volte due volte, a 00:00 e con l'ora: resta la versione con l'ora
  const byDate = new Map();
  for (const d of list) if (!byDate.has(d.slice(0, 10)) || d.length > byDate.get(d.slice(0, 10)).length) byDate.set(d.slice(0, 10), d);
  return [...byDate.values()].sort();
}

function budgetOf(m, type, identifier) {
  if (type === '8' || type === '2') {
    const total = Number(first(m, 'budget')) || 0;
    return total > 0 ? { total, currency: first(m, 'currency') || 'EUR' } : null;
  }
  const bo = json(first(m, 'budgetOverview'));
  const acts = Object.values(bo?.budgetTopicActionMap || {}).flat()
    .filter(a => String(a.action || '').startsWith(identifier + ' '));
  if (!acts.length) return null;
  let total = 0, min = 0, max = 0, grants = 0;
  for (const a of acts) {
    for (const v of Object.values(a.budgetYearMap || {})) total += Number(v) || 0;
    min = Math.max(min, Number(a.minContribution) || 0);
    max = Math.max(max, Number(a.maxContribution) || 0);
    grants += Number(a.expectedGrants) || 0;
  }
  if (!total && !min && !max) return null;
  const b = { currency: 'EUR' };
  if (total) b.total = total;
  if (min) b.min = Math.min(...acts.map(a => Number(a.minContribution) || Infinity));
  if (max) b.max = max;
  if (grants) b.grants = grants;
  return b;
}

function updatesOf(m) {
  const list = all(m, 'latestInfos').flatMap(x => json(x) || []);
  return list.map(u => ({ date: String(u.lastChangeDate || u.approvalDate || '').slice(0, 10), html: sanitizeHtml(u.content) }))
    .filter(u => u.html).sort((a, b) => (a.date < b.date ? 1 : -1)).slice(0, 10);
}

/** un risultato dell'API → { call, detail } */
export function normalize(r, labels = {}) {
  const m = r.metadata || {};
  const type = String(first(m, 'type'));
  const identifier = clean(first(m, 'identifier'));
  const isCascade = type === '8';
  const key = isCascade ? 'cs-' + parseInt(r.reference, 10) : identifier;
  if (!key || key === 'cs-NaN') return null;
  const fp = String(first(m, 'frameworkProgramme') || '');
  const [prog, plabel] = PROGRAMMES[fp] || ['ALTRI', labels[fp] || 'Altro programma UE'];
  const progs = [prog];
  const ccp = all(m, 'crossCuttingPriorities');
  if (ccp.includes('NEB') || /^HORIZON-NEB/.test(identifier)) progs.push('NEB');
  const condHtml = isCascade ? first(m, 'beneficiaryAdministration') : first(m, 'topicConditions');
  const condText = toText(condHtml);
  const url = isCascade ? `${PORTAL}/competitive-calls-cs/${parseInt(r.reference, 10)}`
    : type === '2' ? (safeUrl(r.url) || safeUrl(first(m, 'url')))
    : `${PORTAL}/topic-details/${encodeURIComponent(identifier)}`;
  const kw = [...new Set([...all(m, 'tags'), ...all(m, 'keywords')].map(s => clean(s).toLowerCase())
    .filter(s => s && s !== identifier.toLowerCase() && !/^[a-z0-9]+(-[a-z0-9]+){2,}$/.test(s)))].join(' · ');
  const call = {
    id: 'ec-' + fileId(key),
    src: 'ec-ft',
    code: identifier || null,
    title: clean(isCascade ? first(m, 'caName') || first(m, 'title') : first(m, 'title')) || clean(r.summary),
    lang: 'en',
    progs,
    pl: plabel,
    kind: KIND[type] || 'call',
    status: STATUS[String(first(m, 'status'))] || 'open',
    opens: first(m, 'startDate') ? String(first(m, 'startDate')).slice(0, 10) : null,
    deadlines: deadlinesOf(m, type, condText),
    action: clean(first(m, 'typesOfAction')) || (type === '2' ? clean(first(m, 'contractType')) : '') || null,
    url,
  };
  if (kw) call.kw = kw.length > 400 ? kw.slice(0, kw.lastIndexOf(' · ', 400)) : kw;
  if (isCascade && first(m, 'projectAcronym')) call.project = clean(first(m, 'projectAcronym'));
  const detail = {
    id: call.id,
    description: sanitizeHtml(first(m, isCascade ? 'description' : 'descriptionByte')),
    conditions: sanitizeHtml(condHtml),
    budget: budgetOf(m, type, identifier),
    deadlineModel: clean(first(m, 'deadlineModel')) || null,
    updates: updatesOf(m),
  };
  if (isCascade) detail.project = { acronym: clean(first(m, 'projectAcronym')) || null, name: clean(first(m, 'projectName')) || null, topic: identifier || null };
  if (type !== '8' && first(m, 'callIdentifier')) detail.callIdentifier = clean(first(m, 'callIdentifier'));
  if (first(m, 'callTitle')) detail.callTitle = clean(first(m, 'callTitle'));
  const docs = (json(first(m, 'publicationDocuments')) || []).map(d => ({ name: clean(d.nameDoc), url: safeUrl(d.docUrl) })).filter(d => d.url && d.name);
  if (docs.length) detail.documents = docs.slice(0, 20);
  for (const k of Object.keys(detail)) if (detail[k] == null || detail[k] === '' || (Array.isArray(detail[k]) && !detail[k].length)) delete detail[k];
  return { call, detail };
}

export function ecSource({ minTotal = 100, maxTotal = 5000 } = {}) {
  return {
    id: 'ec-ft',
    label: 'Portale Funding & Tenders della Commissione europea',
    short: 'Funding & Tenders',
    home: `${PORTAL}/calls-for-proposals`,
    lang: 'en',
    public: true,
    minTotal, maxTotal,
    async collect({ fetch, signal, log = () => {} }) {
      const facet = await post(fetch, 'facet?apiKey=SEDIA&text=***', { query: QUERY, languages: ['en'] }, signal);
      const labels = {}, statusCount = {};
      for (const f of facet.facets || []) {
        if (f.name === 'frameworkProgramme') for (const v of f.values || []) labels[v.rawValue] = clean(v.value);
        if (f.name === 'status') for (const v of f.values || []) statusCount[STATUS[v.rawValue] || v.rawValue] = v.count;
      }
      const byRef = new Map();
      let total = Infinity;
      for (let page = 1; (page - 1) * PAGE < total && page <= 60; page++) {
        const j = await post(fetch, `search?apiKey=SEDIA&text=***&pageSize=${PAGE}&pageNumber=${page}`,
          { query: QUERY, languages: ['en'], sort: { order: 'ASC', field: 'deadlineDate' } }, signal);
        total = Number(j.totalResults) || 0;
        const res = j.results || [];
        for (const r of res) byRef.set(r.reference, r);
        log(`ec-ft: pagina ${page}, ${res.length} risultati (totale ${total})`);
        if (!res.length) break;
      }
      if (byRef.size !== total) throw new Error(`ec-ft: letti ${byRef.size} risultati diversi su ${total}`);
      const items = new Map();
      for (const r of byRef.values()) {
        const x = normalize(r, labels);
        if (!x) continue;
        const prev = items.get(x.call.id);
        // stesso identificativo due volte: tengo la versione con la scadenza più lontana
        if (!prev || (x.call.deadlines.at(-1) || '') > (prev.call.deadlines.at(-1) || '')) items.set(x.call.id, x);
      }
      return { total, items: [...items.values()], extra: { portal: { total, ...statusCount } } };
    },
  };
}
