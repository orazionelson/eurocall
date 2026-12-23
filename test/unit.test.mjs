// Prove unitarie: raccolta dei dati (sulle risposte reali salvate in fixtures/) e funzioni pure della pagina.
// Esecuzione: node --test test/unit.test.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { collectInto, fakeFetch, testSources, NOW, root } from './lib/fixtures.mjs';
import { run } from '../scripts/collect.mjs';
import { sanitizeHtml, toText, redact } from '../scripts/lib/sanitize.mjs';
import { wallToIso, utcToIso, deadlineEnd } from '../scripts/lib/dates.mjs';
import { timeFromText, normalize } from '../scripts/sources/ec-ft.mjs';
import { regionalTime, dedupe, slateToHtml } from '../scripts/sources/rer.mjs';
import { sources } from '../scripts/sources/index.mjs';

const html = fs.readFileSync(path.join(root, 'index.html'), 'utf8');
new Function(html.match(/<script id="core">([\s\S]*?)<\/script>/)[1])();
const E = globalThis.EUROCALL;

const { dir, calls, sources: meta } = await collectInto();
const byCode = code => calls.find(c => c.code === code);
const detail = id => JSON.parse(fs.readFileSync(path.join(dir, 'details', id + '.json'), 'utf8'));
const now = NOW.getTime();

test('HTML delle fonti: restano solo tag ammessi e link http o https', () => {
  const s = sanitizeHtml(`<p style="color:red" onclick="x()">Testo <b>forte</b><script>alert(1)</script></p>
    <a href="javascript:alert(1)">js</a> <a href="https://ec.europa.eu/x?a=1&amp;b=2" onmouseover="y()">ok</a>
    <img src=x onerror=alert(1)><iframe src="https://evil"></iframe><style>p{}</style><ul><li>uno<li>due</ul>
    <a href="//evil.example">relativo</a> <a href="data:text/html,x">data</a> <p>aperto`);
  assert.doesNotMatch(s, /script|style|onclick|onmouseover|onerror|iframe|img|javascript|data:|evil/i);
  assert.match(s, /<p>Testo <strong>forte<\/strong><\/p>/);
  assert.match(s, /<a href="https:\/\/ec\.europa\.eu\/x\?a=1&amp;b=2" rel="noopener noreferrer" target="_blank">ok<\/a>/);
  assert.match(s, /<ul><li>uno<\/li><li>due<\/li><\/ul>/, 'voci non chiuse dalla fonte');
  assert.match(s, /<\/p> js <a /, 'link javascript ridotto a testo');
  assert.match(s, /<\/ul> relativo data <p>aperto<\/p>$/, 'link non ammessi ridotti a testo, tag aperti chiusi');
  assert.equal(sanitizeHtml('a &lt;b&gt; &amp; &#x27;c&#39; &nbsp;d'), 'a &lt;b&gt; &amp; \'c\' d');
});

test('email e telefoni dei referenti non vengono salvati', () => {
  assert.equal(redact('Write to info@cerv.eu or call Tel: +32 2 299 11 11.'), 'Write to [email omessa] or call Tel: [numero omesso].');
  const it = redact('Telefonare al numero 051.41.51.866 entro il 09/03/2026; contributo di 250.000,00 euro; azione 1.3.1', { italianPhones: true });
  assert.match(it, /\[numero omesso\]/);
  assert.match(it, /09\/03\/2026/);
  assert.match(it, /250\.000,00/);
  assert.match(it, /1\.3\.1/);
  assert.doesNotMatch(sanitizeHtml('<p>mail <a href="mailto:a@b.it">a@b.it</a></p>'), /@/);
  assert.equal(sanitizeHtml('Slovenia - <a href="mailto:akcije.cerv2@cnvos.s">akcije.cerv2@cnvos.s</a><u>i</u>. These'), 'Slovenia - [email omessa]. These');
  assert.equal(redact('the HealthData@EU platform, Digital @online'), 'the HealthData@EU platform, Digital @online');
});

test('date: ora di Bruxelles con il cambio dell\'ora legale', () => {
  assert.equal(wallToIso('2027-02-03T23:59'), '2027-02-03T23:59+01:00');
  assert.equal(wallToIso('2027-04-15T13:00'), '2027-04-15T13:00+02:00');
  assert.equal(wallToIso('2027-03-28T03:30'), '2027-03-28T03:30+02:00');
  assert.equal(utcToIso(Date.parse('2027-02-16T12:00:00Z'), 'Europe/Rome'), '2027-02-16T13:00+01:00');
  assert.equal(deadlineEnd('2027-03-17'), Date.parse('2027-03-17T23:00:00Z'));
  assert.equal(deadlineEnd('2027-07-01'), Date.parse('2027-06-30T22:00:00Z') + 864e5);
});

test('ora delle scadenze dei grant ricavata dal testo solo se giorno e mese coincidono', () => {
  assert.equal(timeFromText('Deadline for submitting applications: January, 14 2027 17:00 (Brussels time) .', '2027-01-14'), '17:00');
  assert.equal(timeFromText('Deadline: 27 January 2027 17:00:00 CET (Brussels time).', '2027-01-27'), '17:00');
  assert.equal(timeFromText('1st cut-off: January, 21 2027 17:00 (Brussels time). 2nd cut-off: July, 15 2027 12:00 (Brussels time).', '2027-07-15'), '12:00');
  assert.equal(timeFromText('Deadline: January, 24 2027 17:00 (Brussels time).', '2027-01-19'), null, 'giorno diverso');
  assert.equal(timeFromText('Deadline for submitting applications: Mach, 17 2026 17:00 (Brussels time).', '2027-03-17'), null, 'testo di CERV con il mese sbagliato');
  assert.equal(timeFromText('Publication: 2 February 2027. Something else 17:00 (Brussels time).', '2027-02-02'), null, 'ora lontana dalla data');
});

test('fonte europea: conteggi e metadati della stessa query del portale', () => {
  assert.deepEqual(meta['ec-ft'].portal, { total: 11, open: 8, forthcoming: 3 });
  assert.equal(meta['ec-ft'].count, 11);
  assert.equal(calls.filter(c => c.src === 'ec-ft').length, 11);
  assert.ok(calls.every(c => c.lang === (c.src === 'ec-ft' ? 'en' : 'it')));
  for (const c of calls) assert.ok(fs.existsSync(path.join(dir, 'details', c.id + '.json')), c.id);
});

test('call a due fasi: entrambe le scadenze, la prossima per prima; NEB dalle priorità', () => {
  const c = byCode('HORIZON-CL6-2027-01-CIRCBIO-02-two-stage');
  assert.deepEqual(c.deadlines, ['2027-04-08', '2027-09-16']);
  assert.equal(c.status, 'forthcoming');
  assert.deepEqual(c.progs, ['HORIZON', 'NEB']);
  assert.equal(E.nextDeadline(c, now), '2027-04-08');
  assert.equal(E.nextDeadline(c, Date.parse('2027-05-01')), '2027-09-16');
  const d = detail(c.id);
  assert.equal(d.deadlineModel, 'two-stage');
  assert.deepEqual(d.budget, { currency: 'EUR', total: 18000000, min: 6000000, max: 6000000, grants: 3 });
});

test('NEB anche dal codice HORIZON-NEB', () => {
  assert.ok(byCode('HORIZON-NEB-2027-02-NEB-SOIL-01').progs.includes('NEB'));
  assert.ok(!byCode('CERV-2027-CITIZENS-TOWN-NT').progs.includes('NEB'), 'una parola chiave NEB non basta');
});

test('CERV: senza ora nei dati strutturati resta la sola data; budget complessivo senza importo per progetto', () => {
  const c = byCode('CERV-2027-CITIZENS-TOWN-NT');
  assert.deepEqual(c.deadlines, ['2027-03-17']);
  assert.equal(c.action, 'CERV Lump Sum Grants');
  assert.equal(c.url, 'https://ec.europa.eu/info/funding-tenders/opportunities/portal/screen/opportunities/topic-details/CERV-2027-CITIZENS-TOWN-NT');
  assert.deepEqual(detail(c.id).budget, { currency: 'EUR', total: 13000000 });
  assert.match(detail(c.id).updates[0].html, /submission session is now available/);
});

test('finanziamenti a cascata: chiave dal reference, link corretto, ora di Bruxelles', () => {
  const dut = calls.find(c => c.project === 'DUT');
  assert.equal(dut.id, 'ec-cs-15122');
  assert.equal(dut.kind, 'cascade');
  assert.equal(dut.title, 'Driving Urban Transitions (DUT) Call 2026');
  assert.equal(dut.url, 'https://ec.europa.eu/info/funding-tenders/opportunities/portal/screen/opportunities/competitive-calls-cs/15122');
  assert.deepEqual(dut.deadlines, ['2026-11-17T13:00+01:00', '2027-04-15T13:00+02:00']);
  assert.equal(E.nextDeadline(dut, now), '2027-04-15T13:00+02:00');
  const eucf = calls.find(c => c.code === 'LIFE-2025-CET-EUCF');
  assert.deepEqual(eucf.deadlines, ['2026-12-21T17:00+01:00']);
  assert.deepEqual(eucf.progs, ['LIFE']);
  const ph = byCode('DIGITAL-2024-ADVANCED-DIGITAL-07-KEYCAPACITY');
  assert.equal(ph.id, 'ec-cs-12902');
  assert.deepEqual(ph.deadlines, ['2027-02-03T23:59+01:00'], 'il portale mostra 23:59 (Brussels time)');
  const d = detail(ph.id);
  assert.equal(d.project.acronym, 'PHORTIFY');
  assert.deepEqual(d.budget, { total: 91800, currency: 'EUR' });
});

test('altri tipi: avvisi EuropeAid (solo data) e manifestazioni di interesse', () => {
  const t2 = calls.find(c => c.code?.startsWith('EuropeAid/'));
  assert.equal(t2.kind, 'call');
  assert.match(t2.deadlines[0], /^\d{4}-\d\d-\d\d$/);
  assert.match(t2.url, /^https:\/\/webgate\.ec\.europa\.eu\//);
  const eoi = byCode('EOI-ECCC-2027-DIGITAL-DEPLOY-CYBER-12-CEI-CBCH');
  assert.equal(eoi.kind, 'interest');
});

test('scadenze ripetute con e senza ora: resta la versione con l\'ora; call già scaduta', () => {
  const c = byCode('ERASMUS-EDU-2022-ECHE-CERT-FP');
  assert.equal(new Set(c.deadlines.map(d => d.slice(0, 10))).size, c.deadlines.length);
  assert.ok(E.isExpired(c, now));
});

test('budget assente o a zero: nessun budget nel dettaglio', () => {
  const r = { reference: 'X', metadata: { type: ['1'], identifier: ['T-1'], title: ['t'], status: ['31094502'], deadlineDate: ['2027-01-01T00:00:00.000+0000'],
    budgetOverview: [JSON.stringify({ budgetTopicActionMap: { 1: [{ action: 'T-1 - X', budgetYearMap: { 2027: '0' }, minContribution: 0, maxContribution: 0 }] } })] } };
  assert.equal(normalize(r).detail.budget, undefined);
});

test('nessuna email nei dettagli salvati e nessun tag pericoloso', () => {
  for (const f of fs.readdirSync(path.join(dir, 'details'))) {
    const s = fs.readFileSync(path.join(dir, 'details', f), 'utf8');
    assert.doesNotMatch(s, /[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/, f);
    assert.doesNotMatch(s, /<(script|style|iframe|img)|\son\w+=|javascript:/i, f);
  }
});

test('Regione: orari, bandi senza scadenza, destinatari, tipologie escluse', () => {
  const fesr = calls.filter(c => c.src === 'rer-fesr');
  assert.equal(fesr.length, 7);
  assert.equal(meta['rer-portale'].count, 0);
  const tur = fesr.find(c => /turismo/.test(c.title));
  assert.equal(tur.opens, '2027-01-27T10:00+01:00', 'apertura senza fuso letta come UTC: la pagina indica le 10.00');
  assert.deepEqual(tur.deadlines, ['2027-02-16T13:00+01:00'], 'la pagina indica le 13.00');
  assert.equal(tur.status, 'forthcoming');
  assert.deepEqual(detail(tur.id).recipients, ['Medie imprese', 'Micro imprese', 'Piccole imprese']);
  assert.equal(detail(tur.id).state, 'Programmato');
  assert.equal(fesr.find(c => c.title === 'Fondo Energia').opens, '2026-10-12T11:00+02:00', 'la pagina indica le ore 11');
  const nodl = fesr.filter(c => !c.deadlines.length).map(c => c.title).sort();
  assert.deepEqual(nodl, ['Fondo di garanzia Minibond', "Fondo speciale di garanzia per l'accesso al credito"]);
  assert.ok(fesr.every(c => c.url.startsWith('https://fesr.regione.emilia-romagna.it/')));
  assert.equal(regionalTime('2026-10-12T09:00:00'), '2026-10-12T11:00+02:00');
  assert.equal(regionalTime(null), null);
});

test('Regione: testo dei blocchi Slate senza contatti', () => {
  const html = slateToHtml({ blocks: { a: { '@type': 'slate', value: [{ type: 'p', children: [{ text: 'Info: ' }, { type: 'link', data: { url: 'https://x.it' }, children: [{ text: 'link' }] }, { text: ' tel. 051 527 1234 o ' }, { type: 'link', data: { url: 'mailto:a@b.it' }, children: [{ text: 'scrivi' }] }] }] }, b: { '@type': 'image' } }, blocks_layout: { items: ['a', 'b'] } });
  assert.equal(html, '<p>Info: <a href="https://x.it/" rel="noopener noreferrer" target="_blank">link</a> tel. [numero omesso] o scrivi</p>');
});

test('stesso bando sui due siti regionali: resta quello del sito FESR', () => {
  const mk = (src, title, d) => ({ call: { src, title, deadlines: [d] } });
  const out = dedupe([mk('rer-fesr', 'Sostegno alla produzione di opere cinematografiche e audiovisive - Anno 2024', '2024-07-31T16:00+02:00'),
    mk('rer-portale', 'Sostegno alla produzione di opere cinematografiche e audiovisive', '2024-07-31T16:00+02:00'),
    mk('rer-portale', 'Altro bando', '2024-07-31T16:00+02:00'), mk('rer-portale', 'Sostegno alla produzione di opere cinematografiche', '2024-08-31T16:00+02:00')]);
  assert.deepEqual(out.map(x => x.call.src + ':' + x.call.title.slice(0, 12)), ['rer-fesr:Sostegno all', 'rer-portale:Altro bando', 'rer-portale:Sostegno all']);
});

test('fonti pubbliche e fonti escluse dal sito pubblico', async () => {
  assert.deepEqual(sources().filter(s => s.public).map(s => s.id), ['ec-ft', 'rer-fesr', 'rer-portale']);
  let called = false;
  const riservata = { id: 'prova', label: 'Prova', short: 'Prova', home: 'https://example.invalid', lang: 'it',
    public: false, minTotal: 0, maxTotal: 10, async collect() { called = true; return { total: 0, items: [] }; } };
  const calls = [];
  const d = fs.mkdtempSync(path.join(os.tmpdir(), 'eurocall-'));
  const r = await run({ dataDir: d, sources: [...testSources(), riservata], fetch: fakeFetch({ calls }), now: NOW, attempts: 1, log: () => {} });
  assert.deepEqual(Object.keys(r.sources), ['ec-ft', 'rer-fesr', 'rer-portale']);
  assert.equal(called, false, 'la fonte non pubblica non viene letta senza --all');
});

test('guasto di una fonte: restano i suoi ultimi dati validi e la raccolta segnala l\'errore', async () => {
  const d = fs.mkdtempSync(path.join(os.tmpdir(), 'eurocall-'));
  await collectInto(d);
  const later = new Date('2026-12-21T08:00:00Z');
  const r = await collectInto(d, { fail: ['ec-ft'], now: later });
  assert.deepEqual(r.failures.map(f => f.id), ['ec-ft']);
  assert.equal(r.failures[0].error, "l'API di ricerca ha risposto HTTP 500");
  const j = JSON.parse(fs.readFileSync(path.join(d, 'calls.json'), 'utf8'));
  assert.equal(j.generated, '2026-12-21T08:00:00Z');
  assert.equal(j.sources['ec-ft'].ok, false);
  assert.equal(j.sources['ec-ft'].lastSuccess, '2026-12-20T08:00:00Z');
  assert.equal(j.sources['ec-ft'].portal.total, 11, 'i conteggi del portale restano quelli dell\'ultima lettura valida');
  assert.equal(j.calls.filter(c => c.src === 'ec-ft').length, 11);
  assert.equal(j.sources['rer-fesr'].ok, true);
  assert.equal(j.sources['rer-fesr'].lastSuccess, '2026-12-21T08:00:00Z');
  for (const c of j.calls) assert.ok(fs.existsSync(path.join(d, 'details', c.id + '.json')), 'dettaglio conservato: ' + c.id);
});

test('numero anomalo di risultati: la fonte viene trattata come guasta', async () => {
  const d = fs.mkdtempSync(path.join(os.tmpdir(), 'eurocall-'));
  await collectInto(d);
  const r = await collectInto(d, { ecKeep: 5, now: new Date('2026-12-21T08:00:00Z') });
  assert.match(r.failures[0].error, /numero anomalo.*5.*11/);
  assert.equal(r.calls.filter(c => c.src === 'ec-ft').length, 11);
  const r2 = await collectInto(fs.mkdtempSync(path.join(os.tmpdir(), 'eurocall-')), { ecKeep: 3 });
  assert.match(r2.failures[0].error, /numero anomalo di risultati: 3 \(atteso fra 5/);
  assert.equal(r2.calls.filter(c => c.src === 'ec-ft').length, 0);
});

test('data di prima comparsa conservata fra un aggiornamento e l\'altro; dettagli obsoleti rimossi', async () => {
  const d = fs.mkdtempSync(path.join(os.tmpdir(), 'eurocall-'));
  await collectInto(d, { ecKeep: 9 });
  fs.writeFileSync(path.join(d, 'details', 'ec-VECCHIA.json'), '{}');
  const r = await collectInto(d, { now: new Date('2026-12-21T08:00:00Z') });
  const seen = new Set(r.calls.filter(c => c.src === 'ec-ft').map(c => c.seen));
  assert.deepEqual([...seen].sort(), ['2026-12-20T08:00:00Z', '2026-12-21T08:00:00Z']);
  assert.equal(r.calls.filter(c => c.seen === '2026-12-21T08:00:00Z').length, 2);
  assert.ok(!fs.existsSync(path.join(d, 'details', 'ec-VECCHIA.json')));
});

test('pagina: filtri per programmi e parole chiave, scadute nascoste, ordine per scadenza', () => {
  const all = E.select(calls, { prog: 'all' }, {}, now);
  assert.equal(all.expired, 2, 'ECHE e l\'avviso EuropeAid del 2 dicembre');
  assert.equal(all.nodl.length, 2);
  const ends = all.list.map(c => E.deadlineEnd(E.nextDeadline(c, now)));
  assert.deepEqual(ends, [...ends].sort((a, b) => a - b));
  assert.equal(all.list[0].code, 'LIFE-2025-CET-EUCF');
  const mine = E.select(calls, { prog: 'mine', kwOnly: true }, { programs: ['CERV', 'NEB'], keywords: [] }, now);
  assert.deepEqual(mine.list.map(c => c.code), ['CERV-2027-CITIZENS-TOWN-NT', 'HORIZON-CL6-2027-01-CIRCBIO-02-two-stage', 'HORIZON-NEB-2027-02-NEB-SOIL-01']);
  const kw = E.select(calls, { prog: 'mine', kwOnly: true }, { programs: [], keywords: ['Municipalities', 'turìsmo'] }, now);
  assert.deepEqual(kw.list.map(c => c.code || c.title), ['Sostegno degli investimenti nel settore del turismo - Anno 2026', 'CERV-2027-CITIZENS-TOWN-NT']);
  assert.deepEqual(E.select(calls, { prog: 'all', kind: 'cascade' }, {}, now).list.map(c => c.id), ['ec-cs-16821', 'ec-cs-12902', 'ec-cs-15122']);
  assert.equal(E.select(calls, { prog: 'all', month: '2027-03' }, {}, now).list.length, 5);
  assert.equal(E.select(calls, { prog: 'all', status: 'forthcoming', src: 'rer-fesr' }, {}, now).list.length, 4);
  assert.deepEqual(E.select(calls, { prog: 'all', q: 'urban transitions' }, {}, now).list.map(c => c.id), ['ec-cs-15122']);
});

test('pagina: giorni rimanenti, date, novità, dati vecchi', () => {
  assert.equal(E.daysLeft('2026-12-21T17:00+01:00', now), 1);
  assert.equal(E.inDays('2026-12-20', now), 'scade oggi');
  assert.equal(E.inDays('2027-03-17', now), 'tra 87 giorni');
  assert.equal(E.fmtDeadline('2027-03-17'), '17 mar 2027');
  assert.equal(E.fmtDeadline('2027-02-03T23:59+01:00', true), '3 febbraio 2027, ore 23:59');
  assert.equal(E.fmtStamp('2026-12-20T08:00:00Z'), '20 dic 2026, 09:00');
  assert.ok(!E.isExpired({ deadlines: ['2026-12-20'] }, Date.parse('2026-12-20T22:59:00Z')));
  assert.ok(E.isExpired({ deadlines: ['2026-12-20'] }, Date.parse('2026-12-20T23:00:00Z')));
  assert.ok(E.isNew({ seen: '2026-12-21T08:00:00Z' }, '2026-12-20T09:15:00.123Z'));
  assert.ok(!E.isNew({ seen: '2026-12-20T08:00:00Z' }, '2026-12-20T08:00:00.500Z'));
  assert.ok(!E.isNew({ seen: '2026-12-21T08:00:00Z' }, null), 'al primo avvio nessuna call è nuova');
  assert.ok(!E.isStale('2026-12-17T09:00:00Z', now));
  assert.ok(E.isStale('2026-12-16T07:00:00Z', now));
});

test('pagina: file .ics con un evento per scadenza futura', () => {
  const c = byCode('HORIZON-CL6-2027-01-CIRCBIO-02-two-stage');
  const s = E.ics(c, now);
  assert.match(s, /^BEGIN:VCALENDAR\r\n/);
  assert.equal((s.match(/BEGIN:VEVENT/g) || []).length, 2);
  assert.match(s, /DTSTART;VALUE=DATE:20270408\r\nDTEND;VALUE=DATE:20270409/);
  assert.match(s, /SUMMARY:Scadenza 1\/2: Open topic: Using/);
  for (const l of s.split('\r\n')) assert.ok(new TextEncoder().encode(l).length <= 75, l);
  const t = E.ics(calls.find(x => x.id === 'ec-cs-12902'), now);
  assert.match(t, /DTSTART:20270203T225900Z/);
  assert.match(t.replace(/\r\n /g, ''), /DESCRIPTION:DIGITAL-2024-ADVANCED-DIGITAL-07-KEYCAPACITY\\nEuropa digitale\\nScadenza alle 23:59\\, ora di Bruxelles/);
  assert.equal((E.ics(byCode('ERASMUS-EDU-2022-ECHE-CERT-FP'), now).match(/BEGIN:VEVENT/g) || []).length, 0);
});

test('pagina: scadenze per settimana, da lunedì, a Bruxelles', () => {
  const now = Date.parse('2026-12-23T10:00:00Z'); // mercoledì
  const c = (...deadlines) => ({ deadlines });
  const r = E.weeks([c('2026-12-21T17:00+01:00'), c('2026-12-27'), c('2026-12-28T00:30+01:00'), c('2027-02-14'), c('2027-02-15'), c(), c('2026-12-24', '2027-01-20')], now);
  assert.equal(r.weeks.length, 8);
  assert.equal(r.weeks[0].start, '2026-12-21');
  assert.deepEqual(r.weeks.map(w => w.count), [2, 1, 0, 0, 0, 0, 0, 1]);
  assert.equal(r.weeks[7].start, '2027-02-08');
  assert.equal(r.later, 1);
});

test('pagina: aree di Horizon, mosaico, mesi e giorni', () => {
  const now = Date.parse('2026-12-23T10:00:00Z');
  const c = (code, progs, deadlines, kind = 'call') => ({ code, progs, deadlines, kind, title: code });
  const calls = [
    c('HORIZON-CL5-2027-01-D3-01', ['HORIZON'], ['2027-01-10']),
    c('HORIZON-CL5-2027-02-D3-02', ['HORIZON'], ['2027-03-10']),
    c('HORIZON-HLTH-2027-01', ['HORIZON'], ['2027-01-12']),
    c('HORIZON-NEB-2027-02-NEB-SOIL-01', ['HORIZON', 'NEB'], ['2027-01-12']),
    c('12902', ['HORIZON'], ['2027-02-03T23:59+01:00'], 'cascade'),
    c('ERASMUS-EDU-2027-CB-VET', ['ERASMUS'], ['2027-02-26']),
    c(null, ['FESR-ER'], []),
  ];
  assert.deepEqual(calls.map(E.areaOf), ['clima', 'clima', 'salute', 'neb', 'cascata', null, null]);
  const m = E.mosaic(calls, now);
  assert.deepEqual(m.map(g => g.id), ['horizon', 'eu', 'er']);
  assert.deepEqual(m[0].tiles.map(t => [t.area, t.n, t.soon]), [['clima', 2, 1], ['cascata', 1, 0], ['neb', 1, 1], ['salute', 1, 1]]);
  assert.deepEqual(m[1].tiles.map(t => [t.prog, t.label, t.n]), [['ERASMUS', 'Erasmus+', 1]]);
  assert.equal(m[2].tiles[0].prog, 'FESR-ER');
  const months = E.monthsFrom(now, 3);
  assert.deepEqual(months, ['2026-12', '2027-01', '2027-02']);
  const mx = E.matrix(calls, now, months);
  assert.deepEqual(mx.map(r => [r.prog, r.cells, r.total]), [['HORIZON', { '2027-01': 3, '2027-02': 1 }, 4], ['ERASMUS', { '2027-02': 1 }, 1]]);
  assert.deepEqual(E.dayCounts(calls, now), { '2027-01-10': 1, '2027-03-10': 1, '2027-01-12': 2, '2027-02-03': 1, '2027-02-26': 1 });
  const sel = E.select(calls, { prog: 'all', area: 'clima', q: '' }, {}, now);
  assert.deepEqual(sel.list.map(x => x.code), ['HORIZON-CL5-2027-01-D3-01', 'HORIZON-CL5-2027-02-D3-02']);
});

test('pagina: anteprima Open Graph con indirizzi assoluti e immagini presenti', () => {
  const meta = k => html.match(new RegExp(`<meta property="og:${k}" content="([^"]+)">`))?.[1];
  const base = 'https://orazionelson.github.io/eurocall/';
  assert.equal(meta('url'), base);
  assert.equal(meta('image'), base + 'img/og.png');
  assert.ok(meta('title') && meta('description') && meta('image:alt'));
  assert.match(html, /<meta name="twitter:card" content="summary_large_image">/);
  const png = fs.readFileSync(path.join(root, 'img/og.png'));
  assert.deepEqual([png.readUInt32BE(16), png.readUInt32BE(20)], [1200, 630]);
  for (const f of ['icona.svg', 'icona-32.png', 'icona-180.png']) assert.ok(fs.existsSync(path.join(root, 'img', f)), f);
  assert.match(fs.readFileSync(path.join(root, '.github/workflows/update.yml'), 'utf8'), /cp -r index\.html sitemap\.xml fonts img data _site\//);
  assert.match(fs.readFileSync(path.join(root, 'sitemap.xml'), 'utf8'), new RegExp(`<loc>${base}</loc>`));
  const ld = JSON.parse(html.match(/<script type="application\/ld\+json">([^<]+)<\/script>/)[1]);
  assert.deepEqual([ld['@type'], ld.name, ld.url, ld.inLanguage], ['WebSite', 'eurocall', base, 'it']);
  assert.equal(ld.description, html.match(/<meta name="description" content="([^"]+)">/)[1]);
  assert.equal(html.match(/<h1[ >]/g).length, 1, 'un solo h1');
});
