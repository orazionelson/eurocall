// Date e orari nel fuso di Bruxelles e di Roma (stesse regole) senza librerie esterne.
// Una scadenza è una stringa: "AAAA-MM-GG" se l'ora non è nota, "AAAA-MM-GGTHH:MM+01:00" se è nota.

const fmtCache = new Map();
function offsetFormatter(tz) {
  if (!fmtCache.has(tz)) fmtCache.set(tz, new Intl.DateTimeFormat('en-US', { timeZone: tz, timeZoneName: 'longOffset' }));
  return fmtCache.get(tz);
}

/** scarto in minuti del fuso tz rispetto a UTC nell'istante ms */
export function zoneOffset(ms, tz = 'Europe/Brussels') {
  const s = offsetFormatter(tz).formatToParts(ms).find(p => p.type === 'timeZoneName').value;
  const m = s.match(/GMT([+-])(\d\d):(\d\d)/);
  return m ? (m[1] === '-' ? -1 : 1) * (Number(m[2]) * 60 + Number(m[3])) : 0;
}

const pad = n => String(n).padStart(2, '0');
export const fmtOffset = min => (min < 0 ? '-' : '+') + pad(Math.floor(Math.abs(min) / 60)) + ':' + pad(Math.abs(min) % 60);

/** "AAAA-MM-GGTHH:MM" letto come ora locale di tz → stessa ora con lo scarto esplicito */
export function wallToIso(wall, tz = 'Europe/Brussels') {
  const guess = Date.parse(wall.slice(0, 16) + ':00Z');
  if (Number.isNaN(guess)) return null;
  let off = zoneOffset(guess - 60 * 60e3, tz);
  off = zoneOffset(guess - off * 60e3, tz);
  return wall.slice(0, 16) + fmtOffset(off);
}

/** istante UTC → ora locale di tz con lo scarto esplicito */
export function utcToIso(ms, tz = 'Europe/Brussels') {
  if (Number.isNaN(ms)) return null;
  const off = zoneOffset(ms, tz);
  return new Date(ms + off * 60e3).toISOString().slice(0, 16) + fmtOffset(off);
}

/** data locale (AAAA-MM-GG) di un istante nel fuso tz */
export const utcToDate = (ms, tz = 'Europe/Brussels') => utcToIso(ms, tz)?.slice(0, 10) ?? null;

/** fine dell'intervallo coperto da una scadenza, in ms: per le sole date, la mezzanotte di Bruxelles successiva */
export function deadlineEnd(d) {
  if (d.length > 10) return Date.parse(d);
  const next = Date.parse(d + 'T00:00:00Z') + 24 * 3600e3;
  return next - zoneOffset(next - 2 * 3600e3) * 60e3;
}
