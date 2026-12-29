import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const envPath = path.join(root, '.env.local');
if (!fs.existsSync(envPath)) throw new Error('.env.local absent : configuration Supabase locale requise.');
const env = Object.fromEntries(fs.readFileSync(envPath, 'utf8').split(/\r?\n/).filter(Boolean).map(line => {
  const i = line.indexOf('=');
  return i < 0 ? [line, ''] : [line.slice(0, i), line.slice(i + 1)];
}));
const supabaseUrl = env.SUPABASE_URL || '';
const anonKey = env.SUPABASE_ANON_KEY || '';
if (!/^https:\/\/[a-z0-9-]+\.supabase\.co$/i.test(supabaseUrl) || !anonKey) {
  throw new Error('Configuration Supabase locale invalide.');
}
const types = { '.html':'text/html; charset=utf-8', '.js':'text/javascript; charset=utf-8', '.css':'text/css; charset=utf-8', '.json':'application/json; charset=utf-8', '.webmanifest':'application/manifest+json; charset=utf-8', '.svg':'image/svg+xml', '.png':'image/png', '.jpg':'image/jpeg', '.jpeg':'image/jpeg', '.webp':'image/webp', '.ico':'image/x-icon', '.pdf':'application/pdf', '.woff2':'font/woff2', '.txt':'text/plain; charset=utf-8', '.xml':'application/xml; charset=utf-8' };
const server = http.createServer((req, res) => {
  const url = new URL(req.url || '/', 'http://localhost');
  if (url.pathname === '/api/supabase-config.js') {
    res.writeHead(200, { 'Content-Type':'application/javascript; charset=utf-8', 'Cache-Control':'no-store' });
    res.end('window.HES_SUPABASE_URL = ' + JSON.stringify(supabaseUrl) + ';\nwindow.HES_SUPABASE_ANON_KEY = ' + JSON.stringify(anonKey) + ';\n');
    return;
  }
  let pathname;
  try { pathname = decodeURIComponent(url.pathname); } catch { res.writeHead(400); res.end('Bad Request'); return; }
  if (pathname === '/') pathname = '/index.html';
  const file = path.resolve(root, '.' + pathname);
  if (!file.startsWith(root + path.sep) || file === root) { res.writeHead(403); res.end('Forbidden'); return; }
  fs.stat(file, (err, stat) => {
    if (err || !stat.isFile()) { res.writeHead(404); res.end('Not Found'); return; }
    res.writeHead(200, { 'Content-Type':types[path.extname(file).toLowerCase()] || 'application/octet-stream', 'Content-Length':stat.size, 'Cache-Control':'no-store' });
    if (req.method === 'HEAD') return res.end();
    fs.createReadStream(file).pipe(res);
  });
});
const port = Number(process.env.PORT || 8080);
server.listen(port, '0.0.0.0', () => console.log('Hesed local preview ready on http://localhost:' + port));
