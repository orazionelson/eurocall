// Fonte 2: bandi della Regione Emilia-Romagna, dall'API REST di Plone/Volto (++api++).
// Due siti con lo stesso formato: il sito del PR FESR e il portale della Regione.
import { sanitizeHtml, escapeHtml, safeUrl } from '../lib/sanitize.mjs';
import { utcToIso } from '../lib/dates.mjs';
import { fileId } from './ec-ft.mjs';

const FIELDS = ['scadenza_bando', 'apertura_bando', 'destinatari_bando', 'tipologia_bando'];
export const KEEP = { 'Agevolazioni, finanziamenti, contributi': 'call', 'Manifestazioni di interesse': 'interest' };
const clean = s => (s == null ? '' : String(s).replace(/\s+/g, ' ').trim());
const tok = v => clean(typeof v === 'object' && v ? v.title ?? v.token : v);

/**
 * Le date dell'API: scadenza_bando ha lo scarto (+00:00) ed è corretta; apertura_bando non lo ha
 * ma è comunque in UTC (verificato: 09:00 nell'API, "ore 10.00" sulla pagina del bando).
 */
export function regionalTime(s) {
  if (!s) return null;
  const iso = /[zZ]|[+-]\d\d:?\d\d$/.test(s) ? s : s + 'Z';
  return utcToIso(Date.parse(iso), 'Europe/Rome');
}

/** blocchi Slate di Volto → HTML, poi ridotto dal sanificatore */
export function slateToHtml(field) {
  if (!field || typeof field !== 'object') return '';
  const blocks = field.blocks || {};
  const order = field.blocks_layout?.items || Object.keys(blocks);
  const node = n => {
    if (!n || typeof n !== 'object') return '';
    if (typeof n.text === 'string' && !n.type) {
      let t = escapeHtml(n.text).replace(/\n/g, '<br>');
      if (n.bold || n.strong) t = `<strong>${t}</strong>`;
      if (n.italic) t = `<em>${t}</em>`;
      return t;
    }
    const inner = (n.children || []).map(node).join('');
    switch (n.type) {
      case 'p': case 'paragraph': return `<p>${inner}</p>`;
      case 'h2': case 'h3': case 'h4': return `<h4>${inner}</h4>`;
      case 'h5': case 'h6': return `<h5>${inner}</h5>`;
      case 'ul': case 'ol': case 'li': return `<${n.type}>${inner}</${n.type}>`;
      case 'strong': case 'b': return `<strong>${inner}</strong>`;
      case 'em': case 'i': return `<em>${inner}</em>`;
      case 'link': case 'a': {
        const u = safeUrl(n.data?.url || n.data?.link?.external?.external_link || n.url);
        return u ? `<a href="${escapeHtml(u)}">${inner}</a>` : inner;
      }
      default: return inner;
    }
  };
  const html = order.map(id => blocks[id]).filter(b => b && b['@type'] === 'slate')
    .map(b => (Array.isArray(b.value) ? b.value.map(node).join('') : b.plaintext ? `<p>${escapeHtml(b.plaintext)}</p>` : '')).join('');
  return sanitizeHtml(html, { italianPhones: true });
}

const norm = s => clean(s).toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[^a-z0-9]+/g, ' ').trim();

/** lo stesso bando sui due siti: stessa scadenza e un titolo che contiene l'altro. Resta il primo. */
export function dedupe(items) {
  const out = [];
  for (const x of items) {
    const t = norm(x.call.title), d = x.call.deadlines.join();
    const dup = out.find(y => y.call.src !== x.call.src && y.call.deadlines.join() === d && d &&
      (norm(y.call.title).includes(t) || t.includes(norm(y.call.title))));
    if (!dup) out.push(x);
  }
  return out;
}

export function rerSource({ id, label, short, base, prog, plabel, minTotal = 20, maxTotal = 2000 }) {
  return {
    id, label, short, home: base, lang: 'it',
    // dati regionali senza condizioni di riuso esplicite: esclusi dal sito pubblico finché non confermate
    public: false,
    minTotal, maxTotal,
    async collect({ fetch, signal, now, log = () => {} }) {
      const list = [];
      let total = Infinity;
      for (let start = 0; start < total && start < 5000; start += 200) {
        const q = new URLSearchParams({ portal_type: 'Bando', b_size: '200', b_start: String(start) });
        for (const f of FIELDS) q.append('metadata_fields', f);
        const r = await fetch(`${base}/++api++/@search?${q}`, { headers: { accept: 'application/json' }, signal });
        if (!r.ok) throw new Error(`${id}: HTTP ${r.status}`);
        const j = await r.json();
        total = Number(j.items_total) || 0;
        list.push(...(j.items || []));
        if (!(j.items || []).length) break;
      }
      log(`${id}: ${list.length} bandi su ${total}`);
      const nowMs = now.getTime();
      const candidates = list.filter(it => KEEP[tok(it.tipologia_bando)] &&
        (!it.scadenza_bando || Date.parse(it.scadenza_bando) > nowMs - 2 * 86400e3));
      const items = [];
      for (const it of candidates) {
        const page = safeUrl(it['@id']);
        if (!page) continue;
        const u = new URL(page);
        const r = await fetch(`${u.origin}/++api++${u.pathname}`, { headers: { accept: 'application/json' }, signal });
        if (!r.ok) throw new Error(`${id}: dettaglio HTTP ${r.status}`);
        const d = await r.json();
        const state = Array.isArray(d.bando_state) ? d.bando_state : [];
        const deadline = regionalTime(d.scadenza_bando ?? it.scadenza_bando);
        // senza scadenza: solo i bandi che la fonte dichiara ancora attivi
        if (!deadline && state[0] !== 'open') continue;
        const opens = regionalTime(d.apertura_bando ?? it.apertura_bando);
        const forthcoming = state[0] === 'scheduled' || (opens && Date.parse(opens) > nowMs);
        const who = (d.destinatari || it.destinatari_bando || []).map(tok).filter(Boolean);
        const call = {
          id: 'rer-' + fileId(it.UID || d.UID || it.id),
          src: id,
          code: null,
          title: clean(d.title || it.title),
          lang: 'it',
          progs: [prog],
          pl: plabel,
          kind: KEEP[tok(d.tipologia_bando || it.tipologia_bando)] || 'call',
          status: forthcoming ? 'forthcoming' : 'open',
          opens,
          deadlines: deadline ? [deadline] : [],
          action: tok(d.tipologia_bando || it.tipologia_bando) || null,
          url: page,
        };
        const detail = {
          id: call.id,
          summary: clean(d.description || it.description) || undefined,
          description: slateToHtml(d.text),
          recipients: who.length ? who : undefined,
          state: state[1] || undefined,
        };
        for (const k of Object.keys(detail)) if (detail[k] === undefined || detail[k] === '') delete detail[k];
        items.push({ call, detail });
      }
      return { total, items };
    },
  };
}
