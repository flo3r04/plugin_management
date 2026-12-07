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
