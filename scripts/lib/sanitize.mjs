// Riduce l'HTML delle fonti a testo e a pochi tag ammessi, senza stili né script,
// con i soli link http o https. Toglie indirizzi email e numeri di telefono.

const ALLOWED = new Set(['p', 'br', 'ul', 'ol', 'li', 'strong', 'em', 'a', 'h4', 'h5', 'table', 'thead', 'tbody', 'tr', 'th', 'td']);
const RENAME = { b: 'strong', i: 'em', h1: 'h4', h2: 'h4', h3: 'h4', h6: 'h5', div: 'p', section: 'p' };
const DROP = new Set(['script', 'style', 'iframe', 'object', 'embed', 'template', 'svg', 'math', 'noscript', 'head', 'title', 'select', 'textarea', 'button', 'form']);
const VOID = new Set(['br', 'img', 'hr', 'input', 'meta', 'link', 'source', 'wbr', 'col', 'area', 'base']);
const BLOCK = new Set(['p', 'ul', 'ol', 'li', 'h4', 'h5', 'table', 'thead', 'tbody', 'tr', 'th', 'td']);

const NAMED = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ', ndash: '–', mdash: '—', hellip: '…', rsquo: '’', lsquo: '‘', rdquo: '”', ldquo: '“', laquo: '«', raquo: '»', euro: '€', eacute: 'é', egrave: 'è', agrave: 'à', ograve: 'ò', ugrave: 'ù', igrave: 'ì', deg: '°', middot: '·', bull: '•', shy: '' };
export function decodeEntities(s) {
  return s.replace(/&(#x[0-9a-f]+|#\d+|[a-z]+);/gi, (m, e) => {
    if (e[0] === '#') {
      const n = e[1] === 'x' || e[1] === 'X' ? parseInt(e.slice(2), 16) : parseInt(e.slice(1), 10);
      return n > 0 && n < 0x110000 && !(n >= 0xd800 && n < 0xe000) ? String.fromCodePoint(n) : '';
    }
    return NAMED[e.toLowerCase()] ?? m;
  });
}
export const escapeHtml = s => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

// basta un punto nel dominio: le fonti spezzano a volte l'indirizzo con un tag (es. «…@cnvos.s<u>i</u>»)
const EMAIL = /[A-Za-z0-9._%+-]+@[A-Za-z0-9-]+(?:\.[A-Za-z0-9-]+)+/g;
// numeri preceduti da una parola che li indica come telefono, in inglese e in italiano
const PHONE_LABEL = /\b(tel(?:\.|ephone|efono)?|phone|fax|cell(?:\.|ulare)?|mobile|numero(?: verde)?)(\s*[:.]?\s*(?:al numero\s*)?)(\+?\d[\d\s./()-]{6,}\d)/gi;
// numeri italiani: prefisso +39, fisso che inizia con 0, cellulare che inizia con 3, separati da spazi, punti o trattini
const PHONE_IT = /(?:\+39[\s.-]?)?\b(?:0\d{1,3}|3\d{2})(?:[\s.-]?\d{2,4}){2,3}\b/g;

export function redact(text, { italianPhones = false } = {}) {
  let t = text.replace(EMAIL, '[email omessa]').replace(PHONE_LABEL, (m, a, b) => a + b + '[numero omesso]');
  if (italianPhones) t = t.replace(PHONE_IT, m => (m.replace(/\D/g, '').length >= 8 ? '[numero omesso]' : m));
  return t;
}

export function safeUrl(u) {
  const s = decodeEntities(String(u || '')).trim();
  if (!/^https?:\/\/[^\s<>"']+$/i.test(s)) return null;
  try { const x = new URL(s); return x.protocol === 'http:' || x.protocol === 'https:' ? x.href : null } catch { return null }
}

/** HTML della fonte → HTML ridotto ai tag ammessi */
export function sanitizeHtml(html, opts = {}) {
  if (!html) return '';
  const src = String(html).replace(/<!--[\s\S]*?-->/g, '').replace(/<!\[CDATA\[[\s\S]*?\]\]>/g, '');
  const out = [], stack = [];
  let drop = null;
  const re = /<\/?([a-zA-Z][a-zA-Z0-9-]*)((?:\s+[^\s=>\/]+(?:\s*=\s*(?:"[^"]*"|'[^']*'|[^\s>]+))?)*)\s*\/?>|<|[^<]+/g;
  let m;
  while ((m = re.exec(src))) {
    const tok = m[0];
    if (!m[1]) {
      if (drop) continue;
      const txt = tok === '<' ? '<' : decodeEntities(tok);
      out.push(escapeHtml(txt));
      continue;
    }
    const closing = tok[1] === '/';
    let name = m[1].toLowerCase();
    if (drop) { if (closing && name === drop) drop = null; continue }
    if (DROP.has(name)) { if (!closing && !tok.endsWith('/>')) drop = name; continue }
    name = RENAME[name] || name;
    if (!ALLOWED.has(name)) continue;
    if (name === 'br') { out.push('<br>'); continue }
    if (closing) {
      const i = stack.lastIndexOf(name);
      if (i < 0) continue;
      while (stack.length > i) out.push('</' + stack.pop() + '>');
      continue;
    }
    if (VOID.has(name)) continue;
    if (name === 'a') {
      const href = (m[2].match(/\bhref\s*=\s*("([^"]*)"|'([^']*)'|([^\s>]+))/i) || [])
      const url = safeUrl(href[2] ?? href[3] ?? href[4]);
      if (!url) continue;
      if (stack.includes('a')) continue;
      out.push('<a href="' + escapeHtml(url) + '" rel="noopener noreferrer" target="_blank">');
      stack.push('a');
      continue;
    }
    // un blocco aperto dentro un paragrafo lo chiude, come farebbe il browser; così una voce aperta chiude la precedente
    if (BLOCK.has(name) && name !== 'li' && stack.at(-1) === 'p') out.push('</' + stack.pop() + '>');
    if (name === 'li') {
      const li = stack.lastIndexOf('li'), list = Math.max(stack.lastIndexOf('ul'), stack.lastIndexOf('ol'));
      if (li > list) while (stack.length > li) out.push('</' + stack.pop() + '>');
    }
    out.push('<' + name + '>');
    stack.push(name);
  }
  while (stack.length) out.push('</' + stack.pop() + '>');
  // contatti tolti sul testo ricomposto, così si trovano anche gli indirizzi spezzati da tag rimossi
  let s = out.join('').replace(/(^|>)([^<]+)/g, (m, a, t) => a + redact(t, opts));
  // le ancore rimaste senza href si chiudono vuote: nessun problema. Tolgo paragrafi e voci vuoti.
  for (let k = 0; k < 3; k++) s = s.replace(/<(p|li|strong|em|h4|h5)>(\s|&nbsp;|<br>)*<\/\1>/g, '');
  return s.replace(/\s{2,}/g, ' ').trim();
}

/** testo semplice, per le ricerche e per i campi brevi */
export function toText(html, opts = {}) {
  return decodeEntities(String(html || '')
    .replace(/<(script|style)[\s\S]*?<\/\1>/gi, ' ')
    .replace(/<br\s*\/?>|<\/(p|li|h\d|tr|div)>/gi, '\n')
    .replace(/<[^>]*>/g, ' '))
    .replace(/[ \t\u00a0]+/g, ' ').replace(/\s*\n\s*/g, '\n').trim()
    .split('\n').map(l => redact(l, opts)).join('\n');
}
