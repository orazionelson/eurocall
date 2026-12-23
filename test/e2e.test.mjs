// Prove end-to-end di index.html in Chromium con Playwright, sui dati prodotti dalla raccolta a partire dalle
// risposte reali salvate in fixtures/. L'orologio della pagina è fermo; nessuna richiesta esce da localhost.
// Esecuzione: node --test test/e2e.test.mjs   (variabili facoltative: CHROME_PATH, PLAYWRIGHT_MODULE)
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createRequire } from 'node:module';
import { collectInto } from './lib/fixtures.mjs';
import { startServer } from './lib/server.mjs';

const { chromium } = createRequire(import.meta.url)(process.env.PLAYWRIGHT_MODULE || 'playwright');
const CLOCK = new Date('2026-12-20T12:00:00+01:00');
const SKIPPED = { programs: [], keywords: [], theme: 'auto' };

let server, browser, base;
test.before(async () => {
  base = await collectInto();
  server = await startServer(base.dir);
  browser = await chromium.launch(process.env.CHROME_PATH ? { executablePath: process.env.CHROME_PATH } : {});
});
test.after(async () => { await browser?.close(); await server?.close() });

/** apre la pagina in un contesto nuovo; storage: valori iniziali di localStorage (solo alla prima apertura) */
async function open(t, { width = 1024, height = 800, hash = '', storage = {}, clock = CLOCK, dark = false, data = base.dir } = {}) {
  server.setData(data); server.setFailDetails(false);
  const ctx = await browser.newContext({ viewport: { width, height }, timezoneId: 'Europe/Rome', locale: 'it-IT', colorScheme: dark ? 'dark' : 'light', acceptDownloads: true });
  t.after(() => ctx.close());
  await ctx.clock.setFixedTime(clock);
  await ctx.addInitScript(s => { if (!sessionStorage.getItem('t')) { localStorage.clear(); for (const [k, v] of Object.entries(s)) localStorage.setItem('eurocall.' + k, JSON.stringify(v)); sessionStorage.setItem('t', '1') } }, storage);
  const external = [];
  await ctx.route(u => !/^http:\/\/localhost:\d+\//.test(u.href), r => { external.push(r.request().url()); r.abort() });
  const p = await ctx.newPage(), errors = [];
  p.on('pageerror', e => errors.push(e.message));
  t.after(() => { assert.deepEqual(errors, [], 'errori JavaScript nella pagina'); assert.deepEqual(external, [], 'richieste esterne') });
  await p.goto(server.url + hash);
  await p.waitForSelector('#updated strong');
  return p;
}
const texts = (p, sel) => p.$$eval(sel, n => n.map(x => x.textContent.replace(/\s+/g, ' ').trim()));
const codes = p => p.$$eval('#list .card', n => n.map(x => x.querySelector('.code')?.textContent || x.querySelector('h3').textContent.trim()));
const visible = (p, sel) => p.isVisible(sel);

test('primo avvio: elenco completo con l\'invito a scegliere i programmi; dalla seconda apertura l\'elenco filtrato compare subito', async t => {
  const p = await open(t);
  await p.waitForSelector('#list .card');
  assert.ok(await visible(p, '#hello'));
  assert.equal((await p.$$eval('h1', n => n.length)), 1);
  assert.equal((await codes(p)).length, 14);
  await p.click('#hello-prefs');
  await p.waitForSelector('#s-progs input');
  const labels = await texts(p, '#s-progs label');
  assert.ok(labels.includes('CERV (cittadini, uguaglianza, diritti e valori) (1)'), labels.join(' | '));
  assert.ok(!labels.some(l => /Regione|FESR/.test(l)) || labels.some(l => /PR FESR Emilia-Romagna \(7\)/.test(l)));
  await p.check('#s-progs input[value=CERV]');
  await p.check('#s-progs input[value=NEB]');
  await p.click('#s-save');
  await p.waitForFunction(() => location.hash === '#call');
  assert.ok(!(await visible(p, '#hello')));
  const expected = ['CERV-2027-CITIZENS-TOWN-NT', 'HORIZON-CL6-2027-01-CIRCBIO-02-two-stage', 'HORIZON-NEB-2027-02-NEB-SOIL-01'];
  assert.deepEqual(await codes(p), expected);
  assert.match(await p.textContent('#summary'), /^3 call, dalla scadenza più vicina · filtrate sulle tue preferenze · 2 nascoste perché già scadute$/);
  // seconda apertura: nessun tocco
  await p.goto(server.url);
  await p.waitForSelector('#list .card');
  assert.ok(!(await visible(p, '#hello')));
  assert.deepEqual(await codes(p), expected);
  assert.equal(await p.inputValue('#f-prog'), 'mine');
});

test('parole chiave scelte al primo avvio', async t => {
  const p = await open(t);
  await p.click('#tab-preferenze');
  await p.fill('#s-kw', 'municipalities, turismo');
  await p.click('#s-save');
  await p.waitForSelector('#list .card');
  assert.deepEqual(await codes(p), ['Sostegno degli investimenti nel settore del turismo - Anno 2026', 'CERV-2027-CITIZENS-TOWN-NT']);
  await p.click('#filters-btn');
  await p.uncheck('#f-kw');
  assert.equal((await codes(p)).length, 14);
});

test('chiudi il benvenuto: tutte le call dalla scadenza più vicina, senza scadenza a parte, filtri e ricerca', async t => {
  const p = await open(t);
  await p.click('#hello-close');
  assert.ok(!(await visible(p, '#hello')));
  assert.equal(await p.evaluate(() => document.activeElement.id), 'summary');
  await p.reload();
  await p.waitForSelector('#list .card');
  assert.ok(!(await visible(p, '#hello')), 'il benvenuto chiuso non torna');
  const c = await codes(p);
  assert.equal(c.length, 14);
  assert.equal(c[0], 'LIFE-2025-CET-EUCF');
  assert.ok(!c.includes('ERASMUS-EDU-2022-ECHE-CERT-FP'), 'call scaduta nascosta');
  assert.deepEqual(await texts(p, '#nodl-list h3'), ['Fondo di garanzia Minibond', "Fondo speciale di garanzia per l'accesso al credito"]);
  const eucf = await texts(p, '#list .card:first-child .facts dd');
  assert.equal(eucf[0], '21 dic 2026, ore 17:00 · scade domani');
  const dut = await p.textContent('.card[data-id="ec-cs-15122"] .facts dd');
  assert.match(dut, /^15 apr 2027, ore 13:00 · tra 116 giorni$/, 'la prima scadenza di DUT è passata: si mostra la seconda');
  const circ = await p.textContent('.card[data-id="ec-HORIZON-CL6-2027-01-CIRCBIO-02-two-stage"]');
  assert.match(circ, /8 apr 2027 · tra 109 giorni · \+1 altra scadenza/);
  assert.match(circ, /Apertura4 feb 2027/);
  await p.click('#filters-btn');
  await p.selectOption('#f-kind', 'cascade');
  assert.deepEqual(await codes(p), ['LIFE-2025-CET-EUCF', 'DIGITAL-2024-ADVANCED-DIGITAL-07-KEYCAPACITY', 'HORIZON-CL5-2021-D2-01-16']);
  assert.equal(await p.textContent('#filters-btn'), 'Filtri (1)');
  await p.selectOption('#f-kind', 'all');
  await p.selectOption('#f-month', '2027-03');
  assert.equal((await codes(p)).length, 5);
  await p.selectOption('#f-src', 'rer-fesr');
  assert.equal((await codes(p)).length, 2);
  await p.click('#f-reset');
  await p.fill('#q', 'urban transitions');
  assert.deepEqual(await codes(p), ['HORIZON-CL5-2021-D2-01-16']);
  await p.fill('#q', 'nessuna corrispondenza xyz');
  assert.match(await p.textContent('#list'), /Nessuna call corrisponde ai filtri/);
  // i filtri restano, il testo cercato no
  await p.fill('#q', '');
  await p.selectOption('#f-status', 'forthcoming');
  await p.reload();
  await p.waitForSelector('#list .card');
  assert.equal(await p.inputValue('#f-status'), 'forthcoming');
  assert.equal(await p.inputValue('#q'), '');
});

test('tastiera: schede con le frecce, dettaglio con Invio, ritorno con Esc sulla stessa call', async t => {
  const p = await open(t, { storage: { prefs: SKIPPED } });
  await p.focus('#tab-call');
  await p.keyboard.press('ArrowRight');
  await p.waitForSelector('#p-preferiti:not([hidden])');
  assert.equal(await p.evaluate(() => location.hash), '#preferiti');
  assert.equal(await p.evaluate(() => document.activeElement.id), 'tab-preferiti');
  await p.keyboard.press('End');
  await p.waitForFunction(() => location.hash === '#info');
  await p.keyboard.press('Home');
  await p.waitForSelector('#p-call:not([hidden])');
  let tag = '';
  for (let i = 0; i < 40 && !tag.startsWith('A#call/'); i++) {
    await p.keyboard.press('Tab');
    tag = await p.evaluate(() => document.activeElement.tagName + (document.activeElement.getAttribute('href') || ''));
  }
  assert.equal(tag, 'A#call/ec-cs-16821', 'la prima call si raggiunge con Tab');
  await p.keyboard.press('Tab');
  assert.equal(await p.evaluate(() => document.activeElement.className), 'fav');
  await p.keyboard.press('Enter');
  assert.equal(await p.getAttribute('[data-fav="ec-cs-16821"]', 'aria-pressed'), 'true');
  await p.keyboard.press('Shift+Tab');
  await p.keyboard.press('Enter');
  await p.waitForSelector('#p-dettaglio h2');
  await p.waitForFunction(() => document.activeElement.tagName === 'H2');
  await p.keyboard.press('Escape');
  await p.waitForSelector('#p-call:not([hidden])');
  await p.waitForFunction(() => document.activeElement.getAttribute('href') === '#call/ec-cs-16821');
  assert.equal(await p.evaluate(() => location.hash), '#call');
  // il link per saltare al contenuto è il primo elemento raggiungibile
  await p.reload();
  await p.waitForSelector('#list .card');
  await p.keyboard.press('Tab');
  assert.equal(await p.evaluate(() => document.activeElement.className), 'skip');
});

test('dettaglio: due fasi, ora non indicata, budget, link ufficiale, calendario', async t => {
  const p = await open(t, { hash: '#call/ec-HORIZON-CL6-2027-01-CIRCBIO-02-two-stage' });
  await p.waitForSelector('#p-dettaglio .prose');
  assert.ok(!(await visible(p, '#hello')), 'un link condiviso apre il dettaglio anche al primo avvio');
  const d = (await p.textContent('#p-dettaglio')).replace(/\s+/g, ' ');
  assert.match(d, /8 aprile 2027 \(1ª fase\) · tra 109 giorni/);
  assert.match(d, /16 settembre 2027 \(2ª fase\)/);
  assert.match(d, /La fonte non riporta l'ora: verificala sulla pagina ufficiale/);
  assert.match(d, /Budget18\.000\.000 € in totale · 6\.000\.000 € per progetto · 3 progetti previsti/);
  assert.match(d, /Testi nella versione originale in inglese/);
  assert.equal(await p.getAttribute('#p-dettaglio h2', 'lang'), 'en');
  assert.equal(await p.getAttribute('#p-dettaglio a.btn.primary', 'href'), 'https://ec.europa.eu/info/funding-tenders/opportunities/portal/screen/opportunities/topic-details/HORIZON-CL6-2027-01-CIRCBIO-02-two-stage');
  const [dl] = await Promise.all([p.waitForEvent('download'), p.click('#d-ics')]);
  assert.equal(dl.suggestedFilename(), 'HORIZON-CL6-2027-01-CIRCBIO-02-two-stage.ics');
  const ics = fs.readFileSync(await dl.path(), 'utf8');
  assert.equal((ics.match(/BEGIN:VEVENT/g) || []).length, 2);
  assert.match(ics, /DTSTART;VALUE=DATE:20270408/);
});

test('dettaglio: cascata con ora, CERV con budget complessivo, bando regionale con destinatari', async t => {
  const p = await open(t, { storage: { prefs: SKIPPED }, hash: '#call/ec-cs-12902' });
  await p.waitForSelector('#p-dettaglio .prose');
  let d = (await p.textContent('#p-dettaglio')).replace(/\s+/g, ' ');
  assert.match(d, /3 febbraio 2027, ore 23:59/);
  assert.match(d, /Ora di Bruxelles, uguale a quella italiana/);
  assert.match(d, /Progetto UEPHORTIFY – PHOtonics/);
  assert.match(d, /Budget91\.800 € in totale/);
  await p.evaluate(() => { location.hash = 'call/ec-CERV-2027-CITIZENS-TOWN-NT' });
  await p.waitForSelector('#p-dettaglio h2:text("Networks of Towns")');
  await p.waitForSelector('#p-dettaglio .prose');
  d = (await p.textContent('#p-dettaglio')).replace(/\s+/g, ' ');
  assert.match(d, /Budget13\.000\.000 € in totale Fonte/);
  assert.match(d, /Aggiornamenti \(1\)/);
  await p.evaluate(() => { location.hash = 'call/rer-0381581bddfc441f88b4898fb6a71737' });
  await p.waitForSelector('#p-dettaglio .prose');
  d = (await p.textContent('#p-dettaglio')).replace(/\s+/g, ' ');
  assert.match(d, /Apertura27 gennaio 2027, ore 10:00/);
  assert.match(d, /16 febbraio 2027, ore 13:00/);
  assert.match(d, /DestinatariMedie imprese, Micro imprese, Piccole imprese/);
  assert.match(d, /per la fonte: Programmato/);
  assert.match(d, /BudgetNon indicato/);
  assert.equal(await p.getAttribute('#p-dettaglio h2', 'lang'), null);
});

test('dettaglio: l\'HTML viene ricontrollato anche nel browser; errore di lettura gestito', async t => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'eurocall-'));
  fs.cpSync(base.dir, dir, { recursive: true });
  fs.writeFileSync(path.join(dir, 'details', 'ec-cs-15122.json'), JSON.stringify({ id: 'ec-cs-15122',
    description: '<p onclick="window.__x=1">testo</p><img src=x onerror="window.__x=2"><a href="javascript:window.__x=3">js</a><script>window.__x=4</script><a href="https://dut.example/">ok</a><style>body{display:none}</style>' }));
  const p = await open(t, { storage: { prefs: SKIPPED }, hash: '#call/ec-cs-15122', data: dir });
  await p.waitForSelector('#p-dettaglio .prose');
  assert.equal(await p.innerHTML('#p-dettaglio .prose'), '<p>testo</p>js<a href="https://dut.example/" rel="noopener noreferrer" target="_blank">ok</a>');
  assert.equal(await p.evaluate(() => window.__x), undefined);
  server.setFailDetails(true);
  await p.evaluate(() => { location.hash = 'call/ec-cs-16821' });
  await p.waitForSelector('#p-dettaglio .banner.err');
  assert.match(await p.textContent('#p-dettaglio'), /Non è stato possibile leggere la descrizione/);
  assert.ok(await visible(p, '#p-dettaglio a.btn.primary'));
});

test('preferiti salvati sul dispositivo, anche dopo che la call è uscita dai dati', async t => {
  const gone = { 'ec-SPARITA': { title: 'Old call', code: 'OLD-1', url: 'https://ec.europa.eu/old', lang: 'en', pl: 'LIFE' } };
  const p = await open(t, { storage: { prefs: SKIPPED, favs: gone } });
  await p.click('[data-fav="ec-cs-15122"]');
  assert.equal(await p.textContent('#fav-n'), '(2)');
  await p.reload();
  await p.waitForSelector('#list .card');
  assert.equal(await p.getAttribute('#list [data-fav="ec-cs-15122"]', 'aria-pressed'), 'true');
  await p.click('#tab-preferiti');
  await p.waitForSelector('#fav-list h3');
  assert.deepEqual(await texts(p, '#fav-list h3'), ['Driving Urban Transitions (DUT) Call 2026', 'Old call']);
  assert.match(await p.textContent('#fav-list'), /Non più nell'elenco/);
  await p.click('#fav-list [data-fav="ec-SPARITA"]');
  assert.deepEqual(await texts(p, '#fav-list h3'), ['Driving Urban Transitions (DUT) Call 2026']);
});

test('segno "nuova" sulle call comparse dopo l\'ultima visita', async t => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'eurocall-'));
  await collectInto(dir, { ecKeep: 9 });
  const p = await open(t, { storage: { prefs: SKIPPED }, data: dir });
  assert.equal(await p.$$eval('.chip.new', n => n.length), 0, 'primo avvio: nessuna call nuova');
  await collectInto(dir, { now: new Date('2026-12-21T08:00:00Z') });
  await p.clock.setFixedTime(new Date('2026-12-21T12:00:00+01:00'));
  await p.reload();
  await p.waitForSelector('#list .card');
  const fresh = await p.$$eval('.card:has(.chip.new)', n => n.map(x => x.dataset.id).sort());
  assert.deepEqual(fresh, ['ec-ERASMUS-EDU-2027-CB-VET-WB', 'ec-LIFE-2027-CET-ENERCOMFACILITY']);
  await p.reload();
  await p.waitForSelector('#list .card');
  assert.equal(await p.$$eval('.chip.new', n => n.length), 0, 'alla visita successiva il segno sparisce');
});

test('fonte guasta e dati vecchi: avvisi visibili, elenco non vuoto', async t => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'eurocall-'));
  await collectInto(dir);
  await collectInto(dir, { fail: ['ec-ft'], now: new Date('2026-12-21T08:00:00Z') });
  const p = await open(t, { storage: { prefs: SKIPPED }, data: dir, clock: new Date('2026-12-25T12:00:00+01:00') });
  const b = await texts(p, '#banners p');
  assert.equal(b.length, 2);
  assert.match(b[0], /I dati hanno più di tre giorni/);
  assert.match(b[1], /Ultimo aggiornamento non riuscito per Funding & Tenders: restano i dati del 20 dic 2026, 09:00/);
  assert.match(await p.textContent('#updated'), /Dati aggiornati al 21 dic 2026, 09:00/);
  assert.ok((await codes(p)).includes('HORIZON-CL5-2021-D2-01-16'));
  await p.click('#tab-info');
  assert.match(await p.textContent('#sources'), /Ultima lettura non riuscita \(l'API di ricerca ha risposto HTTP 500\); dati del 20 dic 2026, 09:00/);
});

test('informazioni: avvisi, fonti e conteggi del portale', async t => {
  const p = await open(t, { storage: { prefs: SKIPPED }, hash: '#info' });
  const s = (await p.textContent('#p-info')).replace(/\s+/g, ' ');
  assert.match(s, /non affiliato alla Commissione europea né alla Regione Emilia-Romagna/);
  assert.match(s, /La stessa ricerca del portale restituisce 11 risultati \(8 aperti, 3 in arrivo\); qui ne compaiono 9, perché 2 hanno tutte le scadenze già passate/);
  assert.ok(await visible(p, '#updated strong'));
});

test('tema scuro dal pulsante, conservato alla riapertura; preferenze cancellabili', async t => {
  const p = await open(t, { storage: { prefs: SKIPPED } });
  assert.equal(await p.getAttribute('html', 'data-theme'), 'light');
  await p.click('#theme-btn');
  assert.equal(await p.getAttribute('html', 'data-theme'), 'dark');
  await p.reload();
  await p.waitForSelector('#list .card');
  assert.equal(await p.getAttribute('html', 'data-theme'), 'dark');
  await p.click('#tab-preferenze');
  assert.ok(await p.isChecked('input[name=theme][value=dark]'));
  await p.click('#s-clear');
  await p.goto(server.url + '#call');
  await p.waitForSelector('#updated strong');
  assert.ok(await visible(p, '#hello'));
});

/** elementi visibili con testo proprio il cui contrasto è sotto la soglia AA; campi con bordo sotto 3:1 */
async function contrastIssues(p) {
  return p.evaluate(() => {
    const parse = s => { const m = s.match(/rgba?\(([^)]+)\)/); if (!m) return null; const v = m[1].split(/[\s,/]+/).filter(Boolean).map(Number); return { rgb: v.slice(0, 3), a: v.length > 3 ? v[3] : 1 } };
    const lum = rgb => { const [r, g, b] = rgb.map(v => { v /= 255; return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4 }); return 0.2126 * r + 0.7152 * g + 0.0722 * b };
    const ratio = (a, b) => { const [x, y] = [lum(a), lum(b)].sort((m, n) => n - m); return (x + 0.05) / (y + 0.05) };
    const bgOf = el => {
      const layers = [];
      for (let e = el; e; e = e.parentElement) { const c = parse(getComputedStyle(e).backgroundColor); if (c && c.a > 0) { layers.push(c); if (c.a >= 1) break } }
      let rgb = [255, 255, 255];
      for (const l of layers.reverse()) rgb = rgb.map((v, i) => l.rgb[i] * l.a + v * (1 - l.a));
      return rgb;
    };
    const out = [];
    for (const el of document.body.querySelectorAll('*')) {
      if (!el.getClientRects().length || getComputedStyle(el).visibility === 'hidden') continue;
      const own = [...el.childNodes].some(n => n.nodeType === 3 && n.textContent.trim());
      const cs = getComputedStyle(el);
      if (own) {
        const fg = parse(cs.color), bg = bgOf(el), size = parseFloat(cs.fontSize), large = size >= 24 || (size >= 18.6 && +cs.fontWeight >= 700);
        const r = ratio(fg.rgb, bg);
        if (r < (large ? 3 : 4.5)) out.push(`${el.tagName}.${el.className} «${el.textContent.trim().slice(0, 30)}» ${r.toFixed(2)}`);
      }
      if (/^(INPUT|SELECT)$/.test(el.tagName) && !/checkbox|radio/.test(el.type)) {
        const r = ratio(parse(cs.borderTopColor).rgb, bgOf(el.parentElement));
        if (r < 3) out.push(`bordo ${el.tagName}#${el.id} ${r.toFixed(2)}`);
      }
    }
    return out;
  });
}

for (const dark of [false, true]) {
  test(`contrasto WCAG AA nel tema ${dark ? 'scuro' : 'chiaro'}`, async t => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'eurocall-'));
    await collectInto(dir);
    await collectInto(dir, { fail: ['ec-ft'], now: new Date('2026-12-21T08:00:00Z') });
    const storage = { prefs: { ...SKIPPED, keywords: ['energy'] }, visit: '2026-01-01T00:00:00Z', filters: { kwOnly: false } };
    const p = await open(t, { storage, dark, data: dir, clock: new Date('2026-12-28T12:00:00+01:00') });
    assert.equal(await p.getAttribute('html', 'data-theme'), dark ? 'dark' : 'light');
    await p.click('#filters-btn');
    assert.ok(await p.$('.chip.new') && await p.$('.chip.forthcoming') && await p.$('.chip.open') && await p.$('.banner.warn') && await p.$('.banner.err'));
    const issues = [...await contrastIssues(p)];
    for (const v of ['mosaico', 'mesi', 'calendario']) {
      await p.click(`.views [data-view=${v}]`); await p.waitForSelector(`#v-${v}:not([hidden])`);
      if (v === 'calendario') await p.click('#calendar button[data-day]');
      issues.push(...await contrastIssues(p));
    }
    await p.click('.views [data-view=elenco]');
    await p.click('.card[data-id="ec-HORIZON-CL6-2027-01-CIRCBIO-02-two-stage"] h3 a');
    await p.waitForSelector('#p-dettaglio .prose');
    await p.click('details.block summary');
    issues.push(...await contrastIssues(p));
    for (const tab of ['preferiti', 'info', 'preferenze']) { await p.click('#tab-' + tab); await p.waitForSelector(`#p-${tab}:not([hidden])`); issues.push(...await contrastIssues(p)) }
    await p.click('#s-clear');
    await p.goto(server.url);
    await p.waitForSelector('#hello:not([hidden])');
    issues.push(...await contrastIssues(p));
    assert.deepEqual(issues, []);
  });
}

test('telefono a 375 px: niente scorrimento orizzontale, controlli alti almeno 44 px', async t => {
  const p = await open(t, { width: 375, height: 740 });
  const check = async where => {
    const r = await p.evaluate(() => {
      const small = [...document.querySelectorAll('button, select, input:not([type=checkbox]):not([type=radio]), a.btn, .tab, label.check, summary, .fav')]
        .filter(e => e.getClientRects().length && getComputedStyle(e).visibility !== 'hidden')
        .map(e => [e.id || e.className || e.tagName, Math.round(e.getBoundingClientRect().height), Math.round(e.getBoundingClientRect().width)])
        .filter(([, h, w]) => h < 44 || w < 44);
      return { overflow: document.documentElement.scrollWidth - innerWidth, small };
    });
    assert.equal(r.overflow, 0, `${where}: scorrimento orizzontale`);
    assert.deepEqual(r.small, [], `${where}: controlli piccoli`);
  };
  await p.waitForSelector('#list .card');
  await check('primo avvio');
  await p.click('#hello-close');
  await p.waitForSelector('#list .card');
  await p.click('#filters-btn');
  await check('elenco con filtri');
  for (const v of ['mosaico', 'mesi', 'calendario']) { await p.click(`.views [data-view=${v}]`); await check('vista ' + v) }
  await p.click('.views [data-view=elenco]');
  for (const id of ['ec-HORIZON-CL6-2027-01-CIRCBIO-02-two-stage', 'ec-EuropeAid_187639_DD_ACT_US', 'ec-cs-15122']) {
    await p.evaluate(i => { location.hash = 'call/' + i }, id);
    await p.waitForSelector(`#p-dettaglio h2`);
    await p.waitForSelector('#p-dettaglio .hint:last-child, #p-dettaglio .banner');
    await p.$$eval('details.block', d => d.forEach(x => { x.open = true }));
    await check('dettaglio ' + id);
  }
  for (const tab of ['preferiti', 'preferenze', 'info']) { await p.click('#tab-' + tab); await check(tab) }
});

test('viste: mosaico, mesi e calendario portano all\'elenco filtrato; la vista scelta resta', async t => {
  const p = await open(t, { storage: { prefs: SKIPPED } });
  await p.click('.views [data-view=mosaico]');
  await p.waitForSelector('#v-mosaico:not([hidden]) .mt');
  assert.ok(await visible(p, '#v-elenco[hidden]') === false && !(await visible(p, '#list')));
  const groups = await texts(p, '.mgroup h2');
  assert.deepEqual(groups, ['Horizon Europe, per area', 'Altri programmi europei', 'Emilia-Romagna']);
  assert.match(await p.getAttribute('.mt[data-area=cibo]', 'aria-label'), /^Cibo, bioeconomia e ambiente: 1 call, /);
  await p.reload(); await p.waitForSelector('#v-mosaico:not([hidden]) .mt');
  await p.click('.mt[data-area=cibo]');
  await p.waitForSelector('#v-elenco:not([hidden])');
  assert.deepEqual(await codes(p), ['HORIZON-CL6-2027-01-CIRCBIO-02-two-stage']);
  assert.equal(await p.inputValue('#f-area'), 'cibo');
  assert.equal(await p.inputValue('#f-prog'), 'HORIZON');
  assert.equal(await p.getAttribute('.views [data-view=elenco]', 'aria-pressed'), 'true');
  await p.click('#filters-btn'); await p.click('#f-reset');
  await p.click('.views [data-view=mesi]');
  await p.waitForSelector('#matrix table');
  const cell = p.locator('#matrix button[data-prog=CERV]').first();
  const month = await cell.getAttribute('data-month');
  await cell.click();
  await p.waitForSelector('#v-elenco:not([hidden])');
  assert.equal(await p.inputValue('#f-month'), month);
  assert.deepEqual(await codes(p), ['CERV-2027-CITIZENS-TOWN-NT']);
  await p.click('#f-reset');
  await p.click('.views [data-view=calendario]');
  const day = p.locator('#calendar button[data-day]').first();
  const k = await day.getAttribute('data-day');
  await day.click();
  await p.waitForSelector('#cal-day:not([hidden]) .card');
  assert.equal(await p.getAttribute(`#calendar button[data-day="${k}"]`, 'aria-pressed'), 'true');
  const n = Number((await p.getAttribute(`#calendar button[data-day="${k}"]`, 'aria-label')).match(/: (\d+) scadenz/)[1]);
  assert.equal(await p.locator('#cal-day .card').count(), n);
});

test('schermo largo: filtri sempre visibili, call su due colonne, schede in testata, dettaglio su due colonne', async t => {
  const p = await open(t, { width: 1440, height: 900, storage: { prefs: SKIPPED } });
  await p.waitForSelector('#list .card');
  assert.ok(await visible(p, '#filters'));
  assert.ok(!(await visible(p, '#filters-btn')));
  const r = await p.evaluate(() => {
    const c = [...document.querySelectorAll('#list .card')].slice(0, 2).map(e => e.getBoundingClientRect());
    return { overflow: document.documentElement.scrollWidth - innerWidth, sameRow: Math.abs(c[0].top - c[1].top) < 2, tabTop: document.querySelector('#tab-call').getBoundingClientRect().top, bars: document.querySelectorAll('#bars li').length };
  });
  assert.deepEqual(r, { overflow: 0, sameRow: true, tabTop: r.tabTop, bars: 16 });
  assert.ok(r.tabTop < 80, 'schede in testata');
  await p.click('#list .card h3 a');
  await p.waitForSelector('#p-dettaglio .d-body');
  const cols = await p.evaluate(() => [document.querySelector('.d-side').getBoundingClientRect(), document.querySelector('.d-body').getBoundingClientRect()].map(b => Math.round(b.left)));
  assert.ok(cols[1] > cols[0] + 300, 'dati e descrizione affiancati');
});

test('testata: collegamento al repository GitHub in una nuova scheda', async t => {
  const p = await open(t, { storage: { prefs: SKIPPED } });
  const a = await p.$eval('#gh-link', e => ({ href: e.href, target: e.target, rel: e.rel, label: e.getAttribute('aria-label'), w: e.getBoundingClientRect().width, h: e.getBoundingClientRect().height }));
  assert.deepEqual(a, { href: 'https://github.com/orazionelson/eurocall', target: '_blank', rel: 'noopener noreferrer', label: 'Codice sorgente su GitHub (si apre in una nuova scheda)', w: 44, h: 44 });
});
