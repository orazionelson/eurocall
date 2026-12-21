// Server di prova: serve index.html e i caratteri dalla cartella del progetto, e i dati da una cartella scelta dalla prova.
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { root } from './fixtures.mjs';

const TYPES = { '.html': 'text/html; charset=utf-8', '.json': 'application/json', '.woff2': 'font/woff2' };

export async function startServer(dataDir) {
  let dir = dataDir, failDetails = false;
  const server = http.createServer((req, res) => {
    const p = decodeURIComponent(new URL(req.url, 'http://x').pathname);
    let file = null;
    if (p === '/' || p === '/index.html') file = path.join(root, 'index.html');
    else if (p.startsWith('/fonts/')) file = path.join(root, 'fonts', path.basename(p));
    else if (p.startsWith('/data/')) {
      if (failDetails && p.startsWith('/data/details/')) { res.writeHead(500); return res.end() }
      file = path.join(dir, p.slice(6));
      if (!file.startsWith(dir)) file = null;
    }
    if (!file || !fs.existsSync(file) || fs.statSync(file).isDirectory()) { res.writeHead(404); return res.end() }
    res.writeHead(200, { 'content-type': TYPES[path.extname(file)] || 'application/octet-stream', 'cache-control': 'no-store' });
    res.end(fs.readFileSync(file));
  });
  await new Promise(r => server.listen(0, '127.0.0.1', r));
  return {
    url: `http://localhost:${server.address().port}/`,
    setData: d => { dir = d },
    setFailDetails: on => { failDetails = on },
    close: () => new Promise(r => server.close(r)),
  };
}
