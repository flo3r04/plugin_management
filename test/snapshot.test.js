import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, existsSync } from 'node:fs';
import { join } from 'node:path';
import { createFixture, writeFixture } from './helpers.js';
import { buildSnapshot, renderSnapshotHtml, bundleScripts, writeSnapshotFile } from '../src/snapshot.js';

const EVIL = '</script><script>alert(1)</script>';

const withFixture = (fn) => {
  const fx = createFixture();
  try {
    return fn(fx);
  } finally {
    fx.cleanup();
  }
};

test('스냅샷에는 목록과 플러그인별 상세가 모두 들어간다', () => withFixture((fx) => {
  const snap = buildSnapshot({ configDir: fx.root, dataDir: join(fx.root, 'app-data') });
  assert.ok(Date.parse(snap.generatedAt));
  assert.deepEqual(snap.list.plugins.map((p) => p.id), ['demo@market', 'off@market']);
  assert.deepEqual(Object.keys(snap.details), ['demo@market', 'off@market']);
  assert.equal(snap.details['demo@market'].agents[0].name, 'planner');
  assert.equal(snap.details['demo@market'].translation.job.status, 'idle');
}));

test('스크립트 묶음에는 import/export 가 없고 문법이 올바르다', () => {
  const bundle = bundleScripts();
  assert.doesNotMatch(bundle, /^\s*import\s/m);
  assert.doesNotMatch(bundle, /^\s*export\s/m);
  assert.doesNotThrow(() => new Function(bundle)); // 파싱만 하고 실행하지 않는다.
});

test('HTML 은 CSS·스크립트·데이터를 모두 품고, 데이터 속 </script> 는 이스케이프된다', () => withFixture((fx) => {
  writeFixture(join(fx.demoPath, 'agents', 'evil.md'), `---\nname: evil\ndescription: ${EVIL}\n---\n`);
  const html = renderSnapshotHtml(buildSnapshot({ configDir: fx.root, dataDir: join(fx.root, 'app-data') }));
  assert.match(html, /<style>[\s\S]*--accent[\s\S]*<\/style>/);
  assert.doesNotMatch(html, /href="\/style\.css"/);
  assert.doesNotMatch(html, /src="\/app\.js"/);
  assert.match(html, /<script id="snapshot" type="application\/json">/);
  assert.ok(!html.includes(EVIL), '원문 </script> 가 그대로 들어가면 안 된다');
  const json = html.match(/<script id="snapshot" type="application\/json">([\s\S]*?)<\/script>/)[1];
  const data = JSON.parse(json);
  assert.equal(data.details['demo@market'].agents.find((a) => a.name === 'evil').description, EVIL);
}));

test('템플릿 구조가 바뀌어 치환할 곳을 못 찾으면 빈 화면 대신 오류를 낸다', () => withFixture((fx) => {
  const snap = buildSnapshot({ configDir: fx.root, dataDir: join(fx.root, 'app-data') });
  assert.throws(() => renderSnapshotHtml(snap, { template: '<html><body></body></html>' }), /index\.html/);
}));

test('스냅샷 파일을 저장한다', () => withFixture((fx) => {
  const outPath = join(fx.root, 'out', '플러그인 관리.html');
  assert.equal(writeSnapshotFile({ configDir: fx.root, dataDir: join(fx.root, 'app-data'), outPath }), outPath);
  assert.ok(existsSync(outPath));
  assert.match(readFileSync(outPath, 'utf8'), /^<!doctype html>/i);
}));

test('스냅샷에는 폴더별 상태가 들어가고, HTML 모드 API 는 폴더 조회만 되고 변경은 거절한다', async () => {
  const { createStaticApi, STATIC_MODE_MESSAGE } = await import('../public/static-api.js');
  await withFixture(async (fx) => {
    const proj = join(fx.root, 'work', 'proj');
    writeFixture(join(proj, '.claude', 'settings.local.json'), { enabledPlugins: { 'demo@market': false } });
    const claudeJsonPath = join(fx.root, 'home', '.claude.json');
    writeFixture(claudeJsonPath, { oauthAccount: { emailAddress: 'secret@example.com' }, projects: { [proj.replaceAll('\\', '/')]: {} } });
    const snap = buildSnapshot({ configDir: fx.root, dataDir: join(fx.root, 'app-data'), claudeJsonPath });
    assert.deepEqual(snap.projects.folders.map((f) => f.path), [proj]);
    assert.doesNotMatch(JSON.stringify(snap), /secret@example\.com/);

    const api = createStaticApi(snap);
    assert.equal((await api('/api/projects')).folders.length, 1);
    const states = await api(`/api/projects/plugins?path=${encodeURIComponent(proj)}`);
    assert.equal(states.plugins.find((p) => p.id === 'demo@market').effective, false);
    await assert.rejects(api('/api/projects/plugins', { method: 'POST', body: '{}' }), { message: STATIC_MODE_MESSAGE });
    await assert.rejects(api('/api/projects/plugins?path=C%3A%5Cnope'), /스냅샷/);
  });
});
