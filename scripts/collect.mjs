#!/usr/bin/env node
// Raccolta dei dati: legge le fonti e scrive data/calls.json (elenco leggero) e data/details/<id>.json.
// Se una fonte non risponde o dà un numero anomalo di risultati, restano i suoi ultimi dati validi
// e il processo termina con codice 2 dopo aver scritto i file.
// Uso: node scripts/collect.mjs [--data cartella] [--all] [--only id1,id2]
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { sources as defaultSources } from './sources/index.mjs';
import { dedupe } from './sources/rer.mjs';

export const SCHEMA = 1;

function readJson(file, fallback) {
  try { return JSON.parse(fs.readFileSync(file, 'utf8')) } catch { return fallback }
}
/** una chiamata per riga: diff leggibili nei commit */
function serialize(obj) {
  const { calls, ...head } = obj;
  const h = JSON.stringify(head, null, 1);
  return h.slice(0, -2) + ',\n "calls": [\n' + calls.map(c => JSON.stringify(c)).join(',\n') + '\n ]\n}\n';
}
function writeIfChanged(file, text) {
  if (fs.existsSync(file) && fs.readFileSync(file, 'utf8') === text) return false;
  fs.writeFileSync(file + '.tmp', text);
  fs.renameSync(file + '.tmp', file);
  return true;
}

export async function run({ dataDir, sources = defaultSources(), fetch = globalThis.fetch, now = new Date(),
  includePrivate = false, only = null, timeoutMs = 240000, attempts = 2, log = console.log } = {}) {
  const callsFile = path.join(dataDir, 'calls.json');
  const detailsDir = path.join(dataDir, 'details');
  fs.mkdirSync(detailsDir, { recursive: true });
  const prev = readJson(callsFile, { calls: [], sources: {} });
  const prevById = new Map((prev.calls || []).map(c => [c.id, c]));
  const generated = now.toISOString().replace(/\.\d+Z$/, 'Z');
  const active = sources.filter(s => (includePrivate || s.public) && (!only || only.includes(s.id)));

  const meta = {}, collected = [], failures = [];
  for (const s of active) {
    const old = prev.sources?.[s.id] || {};
    const m = { label: s.label, short: s.short, home: s.home, lang: s.lang };
    let result = null, error = null;
    for (let k = 1; k <= attempts && !result; k++) {
      try {
        const r = await s.collect({ fetch, signal: AbortSignal.timeout(timeoutMs), now, log });
        if (!(r.total >= s.minTotal && r.total <= s.maxTotal)) throw new Error(`numero anomalo di risultati: ${r.total} (atteso fra ${s.minTotal} e ${s.maxTotal})`);
        if (old.total && r.total < old.total * 0.5) throw new Error(`numero anomalo di risultati: ${r.total}, contro ${old.total} dell'ultima lettura valida`);
        result = r; error = null;
      } catch (e) {
        error = e.name === 'TimeoutError' ? 'la fonte non ha risposto in tempo' : e.message;
        log(`${s.id}: tentativo ${k} fallito: ${error}`);
      }
    }
    if (result) {
      Object.assign(m, { ok: true, error: null, lastSuccess: generated, total: result.total, count: result.items.length }, result.extra || {});
      collected.push(...result.items);
    } else {
      failures.push({ id: s.id, error });
      // ultimi dati validi: le schede già pubblicate di questa fonte, con i loro dettagli
      const kept = (prev.calls || []).filter(c => c.src === s.id);
      const { ok, error: _e, lastSuccess, ...rest } = old;
      Object.assign(m, rest, { label: s.label, short: s.short, home: s.home, lang: s.lang, ok: false, error, lastSuccess: lastSuccess || null, count: kept.length });
      collected.push(...kept.map(call => ({ call, detail: null })));
    }
    meta[s.id] = m;
  }

  const items = dedupe(collected);
  const calls = items.map(({ call }) => ({ ...call, seen: prevById.get(call.id)?.seen || generated }))
    .sort((a, b) => (a.deadlines[0] || '9999').localeCompare(b.deadlines[0] || '9999') || a.id.localeCompare(b.id));

  let written = 0;
  const keep = new Set(calls.map(c => c.id + '.json'));
  for (const { call, detail } of items) {
    if (detail && writeIfChanged(path.join(detailsDir, call.id + '.json'), JSON.stringify(detail, null, 1) + '\n')) written++;
  }
  let removed = 0;
  for (const f of fs.readdirSync(detailsDir)) if (f.endsWith('.json') && !keep.has(f)) { fs.unlinkSync(path.join(detailsDir, f)); removed++ }
  writeIfChanged(callsFile, serialize({ schema: SCHEMA, generated, sources: meta, calls }));
  log(`scritte ${calls.length} call; dettagli aggiornati ${written}, rimossi ${removed}`);
  for (const f of failures) log(`ERRORE ${f.id}: ${f.error}`);
  return { calls, failures, sources: meta };
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const args = process.argv.slice(2);
  const opt = n => { const i = args.indexOf(n); return i >= 0 ? args[i + 1] : null };
  const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
  const res = await run({
    dataDir: path.resolve(opt('--data') || path.join(root, 'data')),
    includePrivate: args.includes('--all'),
    only: opt('--only')?.split(','),
  });
  if (process.env.GITHUB_STEP_SUMMARY) {
    const lines = ['| Fonte | Esito | Risultati | Call |', '|---|---|---|---|',
      ...Object.entries(res.sources).map(([id, s]) => `| ${s.short} | ${s.ok ? 'ok' : 'ERRORE: ' + s.error} | ${s.total ?? ''} | ${s.count} |`)];
    fs.appendFileSync(process.env.GITHUB_STEP_SUMMARY, lines.join('\n') + '\n');
  }
  for (const f of res.failures) console.log(`::error title=Fonte ${f.id}::${f.error}`);
  process.exitCode = res.failures.length ? 2 : 0;
}
