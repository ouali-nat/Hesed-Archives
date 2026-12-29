import https from 'node:https';
import fs from 'node:fs';
import fsp from 'node:fs/promises';
import path from 'node:path';
import crypto from 'node:crypto';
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
const certDir = path.join(root, '.local-preview');
const keyPath = path.join(certDir, 'localhost-key.pem');
const certPath = path.join(certDir, 'localhost-cert.pem');
if (!fs.existsSync(keyPath) || !fs.existsSync(certPath)) throw new Error('Certificat HTTPS local absent (.local-preview).');

const dataRoot = path.resolve(process.env.HESED_LOCAL_PREVIEW_DATA_DIR || path.join(root, '.local-preview', 'library-cards'));
const assetRoot = path.join(dataRoot, 'assets');
const dataFile = path.join(dataRoot, 'cards.json');
const MAX_COVER = 8 * 1024 * 1024;
const MAX_FILE = 60 * 1024 * 1024;
const coverTypes = { 'image/jpeg':['.jpg','.jpeg'], 'image/png':['.png'], 'image/webp':['.webp'], 'image/gif':['.gif'] };
const fileTypes = {
  ...coverTypes,
  'application/pdf':['.pdf'],
  'application/msword':['.doc'],
  'application/vnd.openxmlformats-officedocument.wordprocessingml.document':['.docx'],
  'application/vnd.ms-powerpoint':['.ppt'],
  'application/vnd.openxmlformats-officedocument.presentationml.presentation':['.pptx'],
  'application/vnd.ms-excel':['.xls'],
  'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet':['.xlsx'],
  'application/zip':['.zip']
};
const mimeTypes = { '.jpg':'image/jpeg','.jpeg':'image/jpeg','.png':'image/png','.webp':'image/webp','.gif':'image/gif','.pdf':'application/pdf','.doc':'application/msword','.docx':'application/vnd.openxmlformats-officedocument.wordprocessingml.document','.ppt':'application/vnd.ms-powerpoint','.pptx':'application/vnd.openxmlformats-officedocument.presentationml.presentation','.xls':'application/vnd.ms-excel','.xlsx':'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet','.zip':'application/zip' };

function json(res, status, value) {
  const body = Buffer.from(JSON.stringify(value));
  res.writeHead(status, { 'Content-Type':'application/json; charset=utf-8', 'Content-Length':body.length, 'Cache-Control':'no-store' });
  res.end(body);
}
function safeName(value) {
  const name = String(value || '');
  return !!name && name !== '.' && name !== '..' && name.length <= 180 && /^[A-Za-z0-9][A-Za-z0-9._-]*$/.test(name);
}
function sameOriginAdmin(req) {
  if (req.headers['x-hesed-local-admin'] !== 'true') return false;
  const host = String(req.headers.host || '').toLowerCase();
  const fetchSite = String(req.headers['sec-fetch-site'] || '').toLowerCase();
  if (fetchSite && !['same-origin', 'none'].includes(fetchSite)) return false;
  if (!req.headers.origin) return !fetchSite || fetchSite === 'same-origin' || fetchSite === 'none';
  try {
    const origin = new URL(req.headers.origin);
    return origin.protocol === 'https:' && origin.host.toLowerCase() === host;
  } catch { return false; }
}
async function readJson(req, max = 4 * 1024 * 1024, allowArray = false) {
  const chunks = []; let size = 0;
  for await (const chunk of req) {
    size += chunk.length;
    if (size > max) throw new Error('Corps JSON trop volumineux.');
    chunks.push(chunk);
  }
  if (!size) throw new Error('Corps JSON vide.');
  const value = JSON.parse(Buffer.concat(chunks).toString('utf8'));
  if (!value || typeof value !== 'object' || (!allowArray && Array.isArray(value))) throw new Error('Objet JSON attendu.');
  return value;
}
async function readCards() {
  try { const rows = JSON.parse(await fsp.readFile(dataFile, 'utf8')); return Array.isArray(rows) ? rows : []; }
  catch (error) { if (error.code === 'ENOENT') return []; throw error; }
}
async function writeCards(rows) {
  await fsp.mkdir(dataRoot, { recursive:true });
  const temporary = dataFile + '.tmp';
  await fsp.writeFile(temporary, JSON.stringify(rows, null, 2), 'utf8');
  await fsp.rename(temporary, dataFile);
}
function assetKey(url) {
  let parsed;
  try { parsed = new URL(String(url || ''), 'https://localhost'); } catch { return ''; }
  const prefix = '/__local_library_cards/';
  if (!parsed.pathname.startsWith(prefix)) return '';
  const key = decodeURIComponent(parsed.pathname.slice(prefix.length));
  return safeName(key) ? key : '';
}
function validateCard(payload, existing, requireAssets = true) {
  const value = { ...(existing || {}), ...(payload || {}) };
  const title = String(value.title || '').trim();
  const description = String(value.description || '').trim();
  const coverUrl = String(value.cover_url || '').trim();
  const fileUrl = String(value.file_url || '').trim();
  const coverKey = assetKey(coverUrl), fileKey = assetKey(fileUrl);
  const fileName = String(value.file_name || '').trim();
  const fileType = String(value.file_type || '').toLowerCase().trim();
  const size = Number(value.file_size), order = Number(value.sort_order || 0);
  const status = String(value.status || 'draft');
  if (title.length < 3 || title.length > 140) throw new Error('Le titre doit contenir entre 3 et 140 caractères.');
  if (description.length > 1200) throw new Error('La description dépasse 1 200 caractères.');
  if (!coverKey || !fileKey || coverKey !== fileKey || !fileName || fileName.length > 180 || /[\r\n]/.test(fileName)) throw new Error('Chaque diapositive doit référencer une seule image à afficher et à télécharger.');
  if (!coverTypes[fileType] || !coverTypes[fileType].includes(path.extname(fileName).toLowerCase())) throw new Error('Format non autorisé : les cartes acceptent uniquement JPG, PNG, WEBP ou GIF.');
  if (!Number.isSafeInteger(size) || size < 1 || size > MAX_COVER) throw new Error('Chaque image doit peser au maximum 8 Mo.');
  if (!Number.isInteger(order) || order < 0 || order > 1000000) throw new Error('Ordre d’affichage invalide.');
  if (!['draft','published','archived'].includes(status)) throw new Error('Statut invalide.');
  if (requireAssets) {
    const coverPath = path.join(assetRoot, coverKey), filePath = path.join(assetRoot, fileKey);
    if (!fs.existsSync(coverPath) || !fs.existsSync(filePath)) throw new Error('Une ressource locale est introuvable.');
    if (fs.statSync(filePath).size !== size) throw new Error('La taille déclarée ne correspond pas au fichier téléversé.');
  }
  const now = new Date().toISOString();
  const publishedAt = status === 'published' ? (value.published_at || now) : null;
  return {
    id: value.id || crypto.randomUUID(), title, description: description || null,
    cover_url:coverUrl, cover_key:coverKey, file_url:fileUrl, file_key:fileKey,
    file_name:fileName, file_type:fileType, file_size:size, status, sort_order:order,
    published_at:publishedAt, created_at:value.created_at || now, updated_at:now
  };
}
async function sendAsset(req, res, url) {
  const prefix = '/__local_library_cards/';
  const key = decodeURIComponent(url.pathname.slice(prefix.length));
  if (!safeName(key)) { json(res,404,{error:'NOT_FOUND'}); return; }
  const file = path.join(assetRoot,key);
  try {
    const stat = await fsp.stat(file);
    if (!stat.isFile()) throw new Error('not-file');
    const download = url.searchParams.get('download') === '1';
    let filename = String(url.searchParams.get('filename') || key).replace(/[\r\n]/g,'').slice(0,180);
    filename = path.basename(filename) || key;
    const ascii = filename.replace(/[^A-Za-z0-9._-]/g,'_') || 'download';
    res.writeHead(200, {
      'Content-Type':mimeTypes[path.extname(key).toLowerCase()] || 'application/octet-stream',
      'Content-Length':stat.size, 'Cache-Control':'no-store', 'X-Content-Type-Options':'nosniff',
      'Content-Disposition':(download?'attachment':'inline')+'; filename="'+ascii+'"; filename*=UTF-8\'\''+encodeURIComponent(filename)
    });
    if (req.method === 'HEAD') res.end(); else fs.createReadStream(file).pipe(res);
  } catch { json(res,404,{error:'ASSET_NOT_FOUND'}); }
}
async function handleApi(req,res,url) {
  if (url.pathname === '/api/library-cards' && req.method === 'GET') {
    const rows = (await readCards()).filter(row => row.status === 'published').sort((a,b) => Number(a.sort_order)-Number(b.sort_order) || String(b.published_at||'').localeCompare(String(a.published_at||'')));
    json(res,200,rows.map(({cover_key,file_key,...row}) => row)); return true;
  }
  if (url.pathname.startsWith('/api/admin/library-cards')) {
    if (!sameOriginAdmin(req)) { json(res,403,{error:'LOCAL_ADMIN_REQUIRED'}); return true; }
    const rows = await readCards();
    if (url.pathname === '/api/admin/library-cards' && req.method === 'GET') {
      rows.sort((a,b)=>Number(a.sort_order)-Number(b.sort_order)||String(b.updated_at||'').localeCompare(String(a.updated_at||'')));
      json(res,200,rows); return true;
    }
    if (url.pathname === '/api/admin/library-cards' && req.method === 'POST') {
      try {
        const input = await readJson(req, 4 * 1024 * 1024, true);
        const batch = Array.isArray(input) ? input : [input];
        if (!batch.length || batch.length > 10) throw new Error('Sélectionnez entre 1 et 10 images.');
        const created = batch.map(item => validateCard(item));
        rows.push(...created);
        await writeCards(rows);
        json(res,201,Array.isArray(input) ? created : created[0]);
      } catch(error) { json(res,400,{error:error.message}); }
      return true;
    }
    const match = url.pathname.match(/^\/api\/admin\/library-cards\/([0-9a-f-]{36})$/i);
    if (match && req.method === 'PATCH') {
      const index = rows.findIndex(row=>row.id===match[1]);
      if (index<0) { json(res,404,{error:'CARD_NOT_FOUND'}); return true; }
      try { const card=validateCard(await readJson(req),rows[index]); rows[index]=card; await writeCards(rows); json(res,200,card); }
      catch(error) { json(res,400,{error:error.message}); } return true;
    }
    if (match && req.method === 'DELETE') {
      const index=rows.findIndex(row=>row.id===match[1]);
      if(index<0){json(res,404,{error:'CARD_NOT_FOUND'});return true;}
      const [card]=rows.splice(index,1); await writeCards(rows);
      for(const key of [card.cover_key,card.file_key]) if(safeName(key)) await fsp.unlink(path.join(assetRoot,key)).catch(()=>{});
      json(res,200,{ok:true,id:card.id}); return true;
    }
    json(res,405,{error:'METHOD_NOT_ALLOWED'}); return true;
  }
  if (url.pathname.startsWith('/api/local-library-card-files/') && req.method === 'PUT') {
    if (!sameOriginAdmin(req)) { json(res,403,{error:'LOCAL_ADMIN_REQUIRED'}); return true; }
    const key = decodeURIComponent(url.pathname.slice('/api/local-library-card-files/'.length));
    if (!safeName(key)) { json(res,400,{error:'INVALID_FILENAME'}); return true; }
    const kind=url.searchParams.get('kind') || 'file';
    const mime=String(req.headers['content-type']||'').split(';')[0].trim().toLowerCase();
    const allowed=kind==='cover'?coverTypes:kind==='file'?fileTypes:null;
    if (!allowed || !allowed[mime] || !allowed[mime].includes(path.extname(key).toLowerCase())) { json(res,415,{error:'UNSUPPORTED_FILE_TYPE'}); return true; }
    const limit=kind==='cover'?MAX_COVER:MAX_FILE;
    const chunks=[];let size=0;
    try {
      for await (const chunk of req) { size+=chunk.length; if(size>limit) throw new Error('FILE_TOO_LARGE'); chunks.push(chunk); }
      if(!size) throw new Error('FILE_EMPTY');
      await fsp.mkdir(assetRoot,{recursive:true});
      const target=path.join(assetRoot,key);
      await fsp.writeFile(target,Buffer.concat(chunks),{flag:'wx'});
      json(res,201,{key,url:'/__local_library_cards/'+encodeURIComponent(key),size,content_type:mime});
    } catch(error) { json(res,error.message==='FILE_TOO_LARGE'?413:400,{error:error.message}); }
    return true;
  }
  if (url.pathname.startsWith('/__local_library_cards/')) { await sendAsset(req,res,url); return true; }
  return false;
}

const server = https.createServer({ key: fs.readFileSync(keyPath), cert: fs.readFileSync(certPath) }, async (req, res) => {
  const url = new URL(req.url || '/', 'https://localhost');
  try {
    if (url.pathname === '/api/supabase-config.js') {
      res.writeHead(200, { 'Content-Type':'application/javascript; charset=utf-8', 'Cache-Control':'no-store' });
      res.end('window.HES_LOCAL_PREVIEW = true;\nwindow.HES_SUPABASE_URL = ' + JSON.stringify(supabaseUrl) + ';\nwindow.HES_SUPABASE_ANON_KEY = ' + JSON.stringify(anonKey) + ';\n');
      return;
    }
    if (await handleApi(req,res,url)) return;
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
  } catch (error) {
    console.error('[Hesed preview]', error);
    if (!res.headersSent) json(res,500,{error:'LOCAL_PREVIEW_ERROR'});
    else res.destroy(error);
  }
});
const port = Number(process.env.PORT || 8080);
server.listen(port, '0.0.0.0', () => console.log('Hesed local HTTPS preview ready on https://localhost:' + port));
