import test from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import net from 'node:net';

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

async function waitForServer(url, child) {
  for (let attempt = 0; attempt < 60; attempt += 1) {
    if (child.exitCode !== null) throw new Error('Local preview server exited before becoming ready.');
    try {
      const response = await fetch(url);
      if (response.ok) return;
    } catch {}
    await new Promise(resolve => setTimeout(resolve, 100));
  }
  throw new Error('Local preview server did not become ready.');
}

test('local library cards API keeps published content, admin mutations and downloads isolated', async t => {
  const dataDir = await mkdtemp(path.join(tmpdir(), 'hesed-library-cards-'));
  const port = await freePort();
  const origin = 'http://127.0.0.1:' + port;
  const server = spawn('python3', ['.local-preview/local-preview-server.py'], {
    cwd: process.cwd(),
    env: { ...process.env, PORT: String(port), HESED_LOCAL_PREVIEW_DATA_DIR: dataDir },
    stdio: ['ignore', 'ignore', 'pipe']
  });
  let stderr = '';
  server.stderr.setEncoding('utf8');
  server.stderr.on('data', chunk => { stderr += chunk; });

  try {
    await waitForServer(origin + '/', server);
    const headers = { Origin: origin, 'X-Hesed-Local-Admin': 'true' };
    const request = (route, options = {}) => fetch(origin + route, {
      ...options,
      headers: { ...headers, ...(options.headers || {}) }
    });

    await t.test('public listing hides drafts and returns published cards in display order', async () => {
      const publicList = await request('/api/library-cards');
      assert.equal(publicList.status, 200);
      assert.deepEqual(await publicList.json(), []);
    });

    await t.test('admin endpoint creates and updates a draft, then publishes it', async () => {
      const cover = await request('/api/local-library-card-files/cover-one.webp?kind=cover', {
        method: 'PUT',
        headers: { 'Content-Type': 'image/webp' },
        body: Buffer.from('RIFFdemoWEBP')
      });
      assert.equal(cover.status, 201);
      const coverAsset = await cover.json();
      assert.equal(coverAsset.url, '/__local_library_cards/cover-one.webp');

      const file = await request('/api/local-library-card-files/guide-l1.pdf?kind=file', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/pdf' },
        body: Buffer.from('%PDF-1.7\nHesed local card test')
      });
      assert.equal(file.status, 201);
      const fileAsset = await file.json();
      assert.equal(fileAsset.url, '/__local_library_cards/guide-l1.pdf');

      const created = await request('/api/admin/library-cards', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          title: 'Guide de mathématiques L1',
          description: 'Une ressource de démonstration.',
          cover_url: coverAsset.url,
          file_url: fileAsset.url,
          file_name: 'Guide de mathématiques L1.pdf',
          file_type: 'application/pdf',
          file_size: fileAsset.size,
          status: 'draft',
          sort_order: 10
        })
      });
      const createdBody = await created.json();
      assert.equal(created.status, 201, JSON.stringify(createdBody));
      const card = createdBody;
      assert.match(card.id, /^[0-9a-f-]{36}$/i);
      assert.equal(card.status, 'draft');

      const wrongSize = await request('/api/admin/library-cards', {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ title: 'Fichier de taille fausse', cover_url: coverAsset.url, file_url: fileAsset.url, file_name: 'Guide.pdf', file_type: 'application/pdf', file_size: fileAsset.size + 1, status: 'draft' })
      });
      assert.equal(wrongSize.status, 400);

      const hidden = await request('/api/library-cards');
      assert.deepEqual(await hidden.json(), []);

      const published = await request('/api/admin/library-cards/' + card.id, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ status: 'published' })
      });
      assert.equal(published.status, 200);
      const updated = await published.json();
      assert.equal(updated.status, 'published');
      assert.ok(updated.published_at);

      const visible = await request('/api/library-cards');
      assert.equal(visible.status, 200);
      const publicCards = await visible.json();
      assert.equal(publicCards.length, 1);
      assert.equal(publicCards[0].title, 'Guide de mathématiques L1');
    });

    await t.test('download endpoint forces attachment and keeps the original filename', async () => {
      const downloaded = await request('/__local_library_cards/guide-l1.pdf?download=1&filename=Guide%20L1%20final.pdf');
      assert.equal(downloaded.status, 200);
      assert.match(downloaded.headers.get('content-type'), /application\/pdf/);
      assert.match(downloaded.headers.get('content-disposition'), /attachment/);
      assert.match(downloaded.headers.get('content-disposition'), /filename\*=UTF-8''Guide%20L1%20final\.pdf/);
      assert.match(await downloaded.text(), /Hesed local card test/);
    });

    await t.test('upload rejects an image declared with an unsupported MIME type', async () => {
      const response = await request('/api/local-library-card-files/not-an-image.svg?kind=cover', {
        method: 'PUT',
        headers: { 'Content-Type': 'image/svg+xml' },
        body: '<svg></svg>'
      });
      assert.equal(response.status, 415);
    });

    await t.test('local admin mutations require a same-origin admin marker', async () => {
      const response = await fetch(origin + '/api/admin/library-cards', {
        method: 'POST',
        headers: { Origin: origin, 'Content-Type': 'application/json' },
        body: JSON.stringify({ title: 'Unauthorized', status: 'published' })
      });
      assert.equal(response.status, 403);
    });

    await t.test('hidden local configuration and path traversal stay inaccessible', async () => {
      const hidden = await request('/.env.local');
      assert.equal(hidden.status, 404);
      const traversal = await request('/__local_library_cards/%2e%2e%2f.env.local');
      assert.equal(traversal.status, 404);
    });
  } finally {
    server.kill('SIGTERM');
    await new Promise(resolve => {
      if (server.exitCode !== null) return resolve();
      const timer = setTimeout(resolve, 1000);
      server.once('exit', () => { clearTimeout(timer); resolve(); });
    });
    await rm(dataDir, { recursive: true, force: true });
    if (server.exitCode && server.exitCode !== 0) assert.equal(server.exitCode, 0, stderr);
  }
});
