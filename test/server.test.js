import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { createFixture, writeFixture } from './helpers.js';
import { createAppServer } from '../src/server.js';
import { fakeTranslateRunner } from './translation-jobs.test.js';

let fx;
let server;
let base;
let origin;
let changes = 0;
let projDir;

before(async () => {
  fx = createFixture();
  projDir = join(fx.root, 'work', 'proj');
  writeFixture(join(projDir, 'keep.txt'), 'x');
  const claudeJsonPath = join(fx.root, 'home', '.claude.json');
  writeFixture(claudeJsonPath, { projects: { [projDir.replaceAll('\\', '/')]: {} } });
  server = createAppServer({
    configDir: fx.root, dataDir: join(fx.root, 'app-data'), runner: fakeTranslateRunner(), onChange: () => { changes += 1; }, claudeJsonPath,
  });
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const { port } = server.address();
  base = `http://127.0.0.1:${port}`;
  origin = base;
});

after(async () => {
  await new Promise((resolve) => server.close(resolve));
  fx.cleanup();
});

const getJson = async (path) => {
  const res = await fetch(base + path);
  return { status: res.status, body: await res.json(), headers: res.headers };
};

const toggle = (id, body, headers = {}) =>
  fetch(`${base}/api/plugins/${encodeURIComponent(id)}/toggle`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', origin, ...headers },
    body: typeof body === 'string' ? body : JSON.stringify(body),
  });

test('GET /api/plugins 는 요약 목록을 돌려준다', async () => {
  const { status, body } = await getJson('/api/plugins');
  assert.equal(status, 200);
  assert.equal(body.success, true);
  const [demo, off] = body.data.plugins;
  assert.equal(demo.id, 'demo@market');
  assert.equal(demo.enabled, true);
  assert.deepEqual(demo.counts, { agents: 1, skills: 2, commands: 1, hooks: 3, mcpServers: 1 });
  assert.equal(off.enabled, false);
  assert.equal(off.missing, true);
  assert.deepEqual(body.data.marketplaces.map((m) => m.name), ['market']);
});

test('GET /api/plugins/:id 는 상세, 장점, 켜고 끄는 방법을 준다', async () => {
  const { status, body } = await getJson('/api/plugins/demo%40market');
  assert.equal(status, 200);
  const p = body.data;
  assert.equal(p.agents[0].name, 'planner');
  assert.ok(p.benefits.length > 0);
  assert.ok(p.howToToggle.some((h) => h.includes('claude plugin disable demo@market')));
  assert.deepEqual(p.configOptions, [{ key: 'hooks_enabled', title: 'Enable hooks', description: 'Run hooks', type: 'boolean', configured: true }]);
  assert.ok(!JSON.stringify(p).includes('synthetic-value'), '설정 값은 노출하지 않는다');
});

test('미등록 id 는 404', async () => {
  assert.equal((await getJson('/api/plugins/nope%40x')).status, 404);
});

test('GET /api/search 는 구성요소를 검색한다', async () => {
  const { body } = await getJson('/api/search?q=TESTS');
  assert.deepEqual(body.data.map((r) => [r.pluginId, r.kind, r.name]), [['demo@market', 'skill', 'tdd']]);
  assert.deepEqual((await getJson('/api/search?q=')).body.data, []);
});

test('토글하면 settings.json 에 반영된다', async () => {
  const before = changes;
  const res = await toggle('demo@market', { enabled: false });
  assert.equal(res.status, 200);
  assert.equal(changes, before + 1, '토글 후 onChange(스냅샷 갱신)를 부른다');
  assert.equal((await res.json()).data.enabled, false);
  const settings = JSON.parse(readFileSync(join(fx.root, 'settings.json'), 'utf8'));
  assert.equal(settings.enabledPlugins['demo@market'], false);
  assert.equal(settings.theme, 'dark');
  await toggle('demo@market', { enabled: true });
});

test('토글 보안 검사', async () => {
  assert.equal((await toggle('demo@market', { enabled: true }, { origin: 'http://evil.example' })).status, 403);
  assert.equal((await toggle('demo@market', { enabled: true }, { origin: '' })).status, 403);
  assert.equal((await toggle('demo@market', { enabled: true }, { 'content-type': 'text/plain' })).status, 415);
  assert.equal((await toggle('demo@market', '{bad')).status, 400);
  assert.equal((await toggle('demo@market', { enabled: 'yes' })).status, 400);
  assert.equal((await toggle('ghost@market', { enabled: true })).status, 404);
  assert.equal((await toggle('demo@market', 'x'.repeat(20_000))).status, 413);
});

test('번역 전에도 한국어 카테고리와 훅 설명을 준다', async () => {
  const { body } = await getJson('/api/plugins/demo%40market');
  assert.equal(body.data.agents[0].category, '계획·설계');
  assert.equal(body.data.agents[0].summaryKo, null);
  assert.match(body.data.hooks[0].eventKo, /도구/);
  assert.deepEqual(body.data.translation, { available: false, overview: [], generatedAt: null, job: { status: 'idle', done: 0, total: 0, error: null } });
});

test('번역을 시작하면 한국어 요약과 개요가 붙고 한국어로 검색된다', async () => {
  const start = await fetch(`${base}/api/plugins/demo%40market/translate`, {
    method: 'POST', headers: { 'content-type': 'application/json', origin }, body: '{}',
  });
  assert.equal(start.status, 202);
  assert.equal((await start.json()).data.total, 5); // agent 1 + skill 2 + command 1 + mcp 1
  let job;
  for (let i = 0; i < 50; i += 1) {
    job = (await getJson('/api/plugins/demo%40market/translate')).body.data;
    if (job.status !== 'running') break;
    await new Promise((r) => setTimeout(r, 20));
  }
  assert.equal(job.status, 'done');
  const { body } = await getJson('/api/plugins/demo%40market');
  assert.equal(body.data.agents[0].summaryKo, '한국어: planner');
  assert.equal(body.data.translation.available, true);
  assert.deepEqual(body.data.translation.overview, ['쉬운 개요 1', '쉬운 개요 2']);
  const search = (await getJson(`/api/search?q=${encodeURIComponent('한국어: tdd')}`)).body.data;
  assert.deepEqual(search.map((r) => r.name), ['tdd']);
  assert.equal(search[0].summaryKo, '한국어: tdd');
});

test('번역 요청도 Origin·Content-Type 검사를 거친다', async () => {
  const url = `${base}/api/plugins/demo%40market/translate`;
  assert.equal((await fetch(url, { method: 'POST', headers: { 'content-type': 'application/json', origin: 'http://evil' }, body: '{}' })).status, 403);
  assert.equal((await fetch(url, { method: 'POST', headers: { 'content-type': 'text/plain', origin }, body: '{}' })).status, 415);
  assert.equal((await fetch(`${base}/api/plugins/ghost%40x/translate`, { method: 'POST', headers: { 'content-type': 'application/json', origin }, body: '{}' })).status, 404);
});

test('settings.json 이 깨져 있으면 409 로 알리고 파일을 건드리지 않는다', async () => {
  const path = join(fx.root, 'settings.json');
  const original = readFileSync(path, 'utf8');
  writeFileSync(path, '{broken');
  try {
    const res = await toggle('demo@market', { enabled: false });
    assert.equal(res.status, 409);
    assert.equal(readFileSync(path, 'utf8'), '{broken');
  } finally {
    writeFileSync(path, original);
  }
});

test('Host 헤더가 다르면 거부한다 (DNS rebinding 방지)', async () => {
  const { request } = await import('node:http');
  const status = await new Promise((resolve, reject) => {
    const req = request(`${base}/api/plugins`, { headers: { host: 'evil.example' } }, (res) => {
      res.resume();
      resolve(res.statusCode);
    });
    req.on('error', reject);
    req.end();
  });
  assert.equal(status, 403);
});

test('정적 파일과 보안 헤더를 제공하고 경로 탐색을 막는다', async () => {
  const res = await fetch(`${base}/`);
  assert.equal(res.status, 200);
  assert.match(res.headers.get('content-type'), /text\/html/);
  assert.match(res.headers.get('content-security-policy'), /default-src 'self'/);
  assert.equal(res.headers.get('x-content-type-options'), 'nosniff');
  assert.equal((await fetch(`${base}/app.js`)).status, 200);
  assert.equal((await fetch(`${base}/..%2fpackage.json`)).status, 404);
  assert.equal((await fetch(`${base}/api/unknown`)).status, 404);
});

const postFolderState = (body, headers = {}) => fetch(`${base}/api/projects/plugins`, {
  method: 'POST',
  headers: { 'content-type': 'application/json', origin, ...headers },
  body: JSON.stringify(body),
});

test('폴더별 API: 목록 조회 → 상태 조회 → 그 폴더에서만 끄기', async () => {
  const list = await getJson('/api/projects');
  assert.equal(list.status, 200);
  assert.deepEqual(list.body.data.folders.map((f) => f.path), [projDir]);

  const userBefore = readFileSync(join(fx.root, 'settings.json'), 'utf8');
  const changesBefore = changes;
  const res = await postFolderState({ path: projDir, id: 'demo@market', state: 'off' });
  assert.equal(res.status, 200);
  assert.equal((await res.json()).data.effective, false);
  assert.equal(changes, changesBefore + 1);

  const states = await getJson(`/api/projects/plugins?path=${encodeURIComponent(projDir)}`);
  const demo = states.body.data.plugins.find((p) => p.id === 'demo@market');
  assert.deepEqual([demo.user, demo.local, demo.effective], [true, false, false]);
  assert.equal(readFileSync(join(fx.root, 'settings.json'), 'utf8'), userBefore);
});

test('폴더별 API 도 출처·형식 검사를 하고, 목록에 없는 폴더는 403', async () => {
  assert.equal((await postFolderState({ path: projDir, id: 'demo@market', state: 'on' }, { origin: 'http://evil.example' })).status, 403);
  assert.equal((await postFolderState({ path: projDir, id: 'demo@market', state: 'on' }, { 'content-type': 'text/plain' })).status, 415);
  assert.equal((await postFolderState({ path: fx.root, id: 'demo@market', state: 'on' })).status, 403);
  assert.equal((await getJson(`/api/projects/plugins?path=${encodeURIComponent(fx.root)}`)).status, 403);
});
