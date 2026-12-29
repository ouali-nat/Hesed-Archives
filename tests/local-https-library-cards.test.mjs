import test from 'node:test';
import assert from 'node:assert/strict';
import https from 'node:https';
import net from 'node:net';
import { spawn } from 'node:child_process';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';

async function freePort() {
  return await new Promise((resolve, reject) => {
    const server = net.createServer();
    server.once('error', reject);
    server.listen(0, '127.0.0.1', () => {
      const port = server.address().port;
      server.close(error => error ? reject(error) : resolve(port));
    });
  });
}
function request(port, route, options = {}) {
  return new Promise((resolve, reject) => {
    const req = https.request({
      hostname: 'localhost', port, path: route, method: options.method || 'GET',
      rejectUnauthorized: false, headers: options.headers || {}
    }, res => {
      const chunks = [];
      res.on('data', chunk => chunks.push(chunk));
      res.on('end', () => resolve({ status: res.statusCode, headers: res.headers, body: Buffer.concat(chunks) }));
    });
    req.once('error', reject);
    if (options.body) req.write(options.body);
    req.end();
  });
}
async function waitReady(port, child) {
  for (let i = 0; i < 60; i++) {
    if (child.exitCode !== null) throw new Error('Local HTTPS preview exited before becoming ready.');
    try { const response = await request(port, '/'); if (response.status === 200) return; } catch {}
    await new Promise(resolve => setTimeout(resolve, 100));
  }
  throw new Error('Local HTTPS preview did not become ready.');
}

test('le serveur HTTPS local gère les cartes, les publications et les téléchargements', async t => {
  const dataDir = await mkdtemp(path.join(tmpdir(), 'hesed-https-cards-'));
  const port = await freePort();
  const origin = 'https://localhost:' + port;
  const child = spawn(process.execPath, ['scripts/local-preview-server.mjs'], {
    cwd: process.cwd(),
    env: { ...process.env, PORT: String(port), HESED_LOCAL_PREVIEW_DATA_DIR: dataDir },
    stdio: ['ignore', 'ignore', 'pipe']
  });
  let stderr = '';
  child.stderr.setEncoding('utf8');
  child.stderr.on('data', chunk => { stderr += chunk; });
  const adminHeaders = { Origin: origin, 'X-Hesed-Local-Admin': 'true' };
  try {
    await waitReady(port, child);
    const coverBytes = Buffer.from('RIFFdemoWEBP');
    const fileBytes = Buffer.from('%PDF-1.7\nHesed HTTPS card');
    const cover = await request(port, '/api/local-library-card-files/cover.webp?kind=cover', {
      method: 'PUT', headers: { ...adminHeaders, 'Content-Type': 'image/webp', 'Content-Length': coverBytes.length }, body: coverBytes
    });
    assert.equal(cover.status, 201);
    const coverAsset = JSON.parse(cover.body.toString());
    const file = await request(port, '/api/local-library-card-files/guide.pdf?kind=file', {
      method: 'PUT', headers: { ...adminHeaders, 'Content-Type': 'application/pdf', 'Content-Length': fileBytes.length }, body: fileBytes
    });
    assert.equal(file.status, 201);
    const fileAsset = JSON.parse(file.body.toString());

    const denied = await request(port, '/api/admin/library-cards');
    assert.equal(denied.status, 403);
    const authorizedList = await request(port, '/api/admin/library-cards', {
      headers: { 'X-Hesed-Local-Admin': 'true' }
    });
    assert.equal(authorizedList.status, 200);
    assert.deepEqual(JSON.parse(authorizedList.body.toString()), []);

    const created = await request(port, '/api/admin/library-cards', {
      method: 'POST',
      headers: { ...adminHeaders, 'Content-Type': 'application/json' },
      body: JSON.stringify({
        title: 'Fiche de révision L1', description: 'Une fiche de démonstration.',
        cover_url: coverAsset.url, file_url: fileAsset.url, file_name: 'Fiche L1.pdf',
        file_type: 'application/pdf', file_size: fileAsset.size, sort_order: 1, status: 'draft'
      })
    });
    assert.equal(created.status, 201, created.body.toString());
    const card = JSON.parse(created.body.toString());
    assert.equal(card.status, 'draft');

    const hidden = await request(port, '/api/library-cards');
    assert.deepEqual(JSON.parse(hidden.body.toString()), []);

    const published = await request(port, '/api/admin/library-cards/' + card.id, {
      method: 'PATCH', headers: { ...adminHeaders, 'Content-Type': 'application/json' },
      body: JSON.stringify({ status: 'published' })
    });
    assert.equal(published.status, 200);
    assert.ok(JSON.parse(published.body.toString()).published_at);

    const visible = await request(port, '/api/library-cards');
    assert.equal(JSON.parse(visible.body.toString()).length, 1);

    const downloaded = await request(port, '/__local_library_cards/guide.pdf?download=1&filename=Fiche%20L1%20final.pdf');
    assert.equal(downloaded.status, 200);
    assert.match(downloaded.headers['content-disposition'], /attachment/);
    assert.match(downloaded.headers['content-disposition'], /Fiche%20L1%20final\.pdf/);
    assert.equal(downloaded.body.toString(), fileBytes.toString());

    const deleted = await request(port, '/api/admin/library-cards/' + card.id, { method: 'DELETE', headers: adminHeaders });
    assert.equal(deleted.status, 200);
    assert.deepEqual(JSON.parse((await request(port, '/api/library-cards')).body.toString()), []);
  } finally {
    child.kill('SIGTERM');
    await new Promise(resolve => {
      if (child.exitCode !== null) return resolve();
      const timer = setTimeout(resolve, 1000);
      child.once('exit', () => { clearTimeout(timer); resolve(); });
    });
    await rm(dataDir, { recursive: true, force: true });
    if (child.exitCode && child.exitCode !== 0) assert.equal(child.exitCode, 0, stderr);
  }
});
