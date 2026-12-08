import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { createFixture, writeFixture } from './helpers.js';
import { listPlugins, getPluginDetail, togglePlugin, howToToggle, ServiceError } from '../src/service.js';

const SYNCED_ID = 'slop-patterns@anthropic-plugin-directory';

const withSyncedFixture = (fn) => {
  const fx = createFixture();
  const dir = join(fx.root, 'plugins', 'synced', 'bucket', 'uuid-1');
  writeFixture(join(fx.root, 'plugins', 'synced', 'bucket', 'manifest.json'), {
    plugins: [{ name: 'uuid-1', marketplaceName: 'anthropic-plugin-directory', updatedAt: '2026-10-15T00:00:00Z' }],
  });
  writeFixture(join(dir, '.claude-plugin', 'plugin.json'), { name: 'slop-patterns', version: '1.0.1', description: 'Checks UI code' });
  writeFixture(join(dir, 'skills', 'check-ui', 'SKILL.md'), '---\nname: check-ui\ndescription: Check UI for slop\n---');
  writeFixture(join(dir, '.mcp.json'), { mcpServers: { 'slop-patterns': { type: 'http', url: 'https://example.com/mcp' } } });
  try {
    return fn(fx);
  } finally {
    fx.cleanup();
  }
};

test('계정 동기화 플러그인도 목록·상세에 구성요소와 함께 나온다', () => withSyncedFixture((fx) => {
  const summary = listPlugins(fx.root).plugins.find((p) => p.id === SYNCED_ID);
  assert.equal(summary.scope, 'synced');
  assert.equal(summary.enabled, false);
  assert.deepEqual(summary.counts, { agents: 0, skills: 1, commands: 0, hooks: 0, mcpServers: 1 });
  const detail = getPluginDetail(fx.root, SYNCED_ID);
  assert.equal(detail.skills[0].name, 'check-ui');
  assert.match(detail.howToToggle.join('\n'), /claude\.ai/);
}));

test('동기화 플러그인은 settings.json 을 건드리지 않고 안내 메시지로 거절한다', () => withSyncedFixture((fx) => {
  const settingsPath = join(fx.root, 'settings.json');
  const before = readFileSync(settingsPath, 'utf8');
  assert.throws(() => togglePlugin(fx.root, SYNCED_ID, true), (err) => err instanceof ServiceError && err.status === 409 && /claude\.ai|\/plugin/.test(err.message));
  assert.equal(readFileSync(settingsPath, 'utf8'), before);
}));

test('howToToggle 은 범위에 맞는 안내를 준다', () => {
  assert.match(howToToggle('a@b', 'user').join('\n'), /claude plugin disable a@b$/m);
  assert.match(howToToggle('a@b', 'project').join('\n'), /--scope project/);
  assert.doesNotMatch(howToToggle('a@b', 'synced').join('\n'), /--scope synced/);
});

test('마켓플레이스 항목에만 스킬 경로가 적힌 플러그인(strict: false)도 스킬을 찾는다', () => {
  const fx = createFixture();
  try {
    const mkDir = join(fx.root, 'plugins', 'marketplaces', 'hm');
    const installPath = join(fx.root, 'plugins', 'cache', 'hm', 'hallmark', '2.0.0');
    writeFixture(join(fx.root, 'plugins', 'known_marketplaces.json'), { hm: { source: { source: 'github', repo: 'x/hm' }, installLocation: mkDir } });
    writeFixture(join(mkDir, '.claude-plugin', 'marketplace.json'), { plugins: [{ name: 'hallmark', source: './skills', strict: false, skills: ['./hallmark'] }] });
    writeFixture(join(installPath, 'hallmark', 'SKILL.md'), '---\nname: hallmark\ndescription: Anti slop\n---');
    writeFixture(join(fx.root, 'plugins', 'installed_plugins.json'), { version: 2, plugins: { 'hallmark@hm': [{ scope: 'user', installPath, version: '2.0.0' }] } });
    const p = listPlugins(fx.root).plugins.find((x) => x.id === 'hallmark@hm');
    assert.equal(p.counts.skills, 1);
    assert.equal(getPluginDetail(fx.root, 'hallmark@hm').skills[0].name, 'hallmark');
  } finally {
    fx.cleanup();
  }
});

test('플러그인 없이 ~/.claude/skills 에 직접 넣은 스킬은 "개별 설치 스킬" 항목으로 보이고 켜기/끄기는 안내만 한다', () => {
  const fx = createFixture();
  try {
    writeFixture(join(fx.root, 'skills', 'web-design-guidelines', 'SKILL.md'), '---\nname: web-design-guidelines\ndescription: Review UI\n---');
    const p = listPlugins(fx.root).plugins.find((x) => x.scope === 'standalone');
    assert.ok(p, '개별 설치 스킬 항목이 있어야 한다');
    assert.equal(p.name, '개별 설치 스킬');
    assert.equal(p.enabled, true);
    assert.equal(p.counts.skills, 1);
    assert.throws(() => togglePlugin(fx.root, p.id, false), (err) => err.status === 409);
    assert.match(getPluginDetail(fx.root, p.id).howToToggle.join('\n'), /skills/);
  } finally {
    fx.cleanup();
  }
});

test('개별 설치 스킬 폴더가 없으면 그 항목도 없다', () => {
  const fx = createFixture();
  try {
    assert.equal(listPlugins(fx.root).plugins.some((x) => x.scope === 'standalone'), false);
  } finally {
    fx.cleanup();
  }
});
