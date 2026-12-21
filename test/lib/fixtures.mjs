// fetch finto che risponde con le risposte reali salvate in fixtures/, e raccolta di prova in una cartella temporanea.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { run } from '../../scripts/collect.mjs';
import { ecSource } from '../../scripts/sources/ec-ft.mjs';
import { sources as allSources } from '../../scripts/sources/index.mjs';

export const here = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
export const root = path.resolve(here, '..');
const fx = (...p) => JSON.parse(fs.readFileSync(path.join(here, 'fixtures', ...p), 'utf8'));
export const NOW = new Date('2026-12-20T08:00:00Z');

const reply = (body, status = 200) => new Response(typeof body === 'string' ? body : JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });

/**
 * fail: elenco di id di fonte che rispondono 500; ecKeep: quanti risultati restituisce l'API europea;
 * calls: registro delle richieste.
 */
export function fakeFetch({ fail = [], ecKeep = null, calls = [] } = {}) {
  return async (url, opts = {}) => {
    const u = new URL(url);
    calls.push(`${opts.method || 'GET'} ${u.host}${u.pathname}`);
    if (u.host === 'api.tech.ec.europa.eu') {
      if (fail.includes('ec-ft')) return reply('{"error":"boom"}', 500);
      if (opts.method !== 'POST' || !(opts.body instanceof FormData)) return reply('{}', 405);
      for (const v of opts.body.values()) if (v.type !== 'application/json') return reply('{}', 500);
      if (u.pathname.endsWith('/facet')) return reply(fx('ec', 'facet.json'));
      const s = fx('ec', 'search.json');
      if (ecKeep != null) s.results = s.results.slice(0, ecKeep);
      const size = +u.searchParams.get('pageSize'), page = +u.searchParams.get('pageNumber');
      return reply({ ...s, totalResults: s.results.length, pageNumber: page, results: s.results.slice((page - 1) * size, page * size) });
    }
    const site = { 'fesr.regione.emilia-romagna.it': 'rer-fesr', 'www.regione.emilia-romagna.it': 'rer-portale' }[u.host];
    if (site) {
      if (fail.includes(site)) return reply('error', 503);
      if (u.pathname === '/++api++/@search') {
        const s = fx('rer', site === 'rer-fesr' ? 'fesr-search.json' : 'portale-search.json');
        return reply(+u.searchParams.get('b_start') > 0 ? { ...s, items: [] } : s);
      }
      const f = path.join(here, 'fixtures', 'rer', 'fesr-' + path.basename(u.pathname).slice(0, 60) + '.json');
      if (u.pathname.startsWith('/++api++/') && fs.existsSync(f)) return reply(fs.readFileSync(f, 'utf8'));
    }
    return reply('not found', 404);
  };
}

/** le fonti di produzione, con la soglia minima della fonte europea adatta al campione di 11 call */
export const testSources = () => allSources().map(s => (s.id === 'ec-ft' ? ecSource({ minTotal: 5 }) : s));

export async function collectInto(dir = fs.mkdtempSync(path.join(os.tmpdir(), 'eurocall-')), opts = {}) {
  const res = await run({ dataDir: dir, sources: testSources(), fetch: fakeFetch(opts), now: opts.now || NOW,
    includePrivate: opts.includePrivate ?? true, attempts: 1, log: () => {} });
  return { dir, ...res };
}
