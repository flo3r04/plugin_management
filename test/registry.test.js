import { test } from 'node:test';
import assert from 'node:assert/strict';
import { writeFileSync, rmSync, symlinkSync } from 'node:fs';
import { join } from 'node:path';
import { createFixture, writeFixture } from './helpers.js';
import { readRegistry, readSettings, readMarketplaces } from '../src/registry.js';
import { resolveConfigDir } from '../src/config.js';
import { MAX_JSON_BYTES } from '../src/json-file.js';

test('resolveConfigDir 는 CLAUDE_CONFIG_DIR 을 우선 사용한다', () => {
  assert.equal(resolveConfigDir({ CLAUDE_CONFIG_DIR: '/x/y' }, '/home/u'), '/x/y');
  assert.equal(resolveConfigDir({}, '/home/u'), join('/home/u', '.claude'));
  assert.equal(resolveConfigDir({ CLAUDE_CONFIG_DIR: '  ' }, '/home/u'), join('/home/u', '.claude'));
});

test('설치된 플러그인을 id 순으로 읽는다', () => {
  const fx = createFixture();
  try {
    const { plugins, warnings } = readRegistry(fx.root);
    assert.deepEqual(warnings, []);
    assert.deepEqual(plugins.map((p) => p.id), ['demo@market', 'off@market']);
    const demo = plugins[0];
    assert.equal(demo.name, 'demo');
    assert.equal(demo.marketplace, 'market');
    assert.equal(demo.scope, 'user');
    assert.equal(demo.installPath, fx.demoPath);
    assert.equal(demo.version, '1.0.0');
  } finally {
    fx.cleanup();
  }
});

test('레지스트리 파일이 없으면 빈 목록과 경고', () => {
  const fx = createFixture();
  try {
    rmSync(join(fx.root, 'plugins', 'installed_plugins.json'));
    const { plugins, warnings } = readRegistry(fx.root);
    assert.deepEqual(plugins, []);
    assert.equal(warnings.length, 1);
  } finally {
    fx.cleanup();
  }
});

test('깨진 JSON 이면 빈 목록과 경고', () => {
  const fx = createFixture();
  try {
    writeFileSync(join(fx.root, 'plugins', 'installed_plugins.json'), '{oops');
    const { plugins, warnings } = readRegistry(fx.root);
    assert.deepEqual(plugins, []);
    assert.match(warnings[0], /읽을 수 없/);
  } finally {
    fx.cleanup();
  }
});

test('알 수 없는 레지스트리 버전은 경고를 남긴다', () => {
  const fx = createFixture();
  try {
    writeFileSync(join(fx.root, 'plugins', 'installed_plugins.json'), JSON.stringify({ version: 9, plugins: {} }));
    assert.match(readRegistry(fx.root).warnings[0], /버전/);
  } finally {
    fx.cleanup();
  }
});

test('여러 범위에 설치되면 user 범위를 대표로 고르고, 잘못된 id 는 건너뛴다', () => {
  const fx = createFixture();
  try {
    writeFileSync(join(fx.root, 'plugins', 'installed_plugins.json'), JSON.stringify({
      version: 2,
      plugins: {
        'multi@m': [{ scope: 'project', installPath: '/p', projectPath: '/proj' }, { scope: 'user', installPath: '/u' }],
        'bad;rm -rf@m': [{ scope: 'user', installPath: '/x' }],
      },
    }));
    const { plugins, warnings } = readRegistry(fx.root);
    assert.deepEqual(plugins.map((p) => [p.id, p.scope, p.installPath]), [['multi@m', 'user', '/u']]);
    assert.match(warnings[0], /건너뛰었/);
  } finally {
    fx.cleanup();
  }
});

test('너무 큰 JSON 파일은 읽지 않는다', () => {
  const fx = createFixture();
  try {
    writeFileSync(join(fx.root, 'plugins', 'installed_plugins.json'), `{"version":2,"plugins":{},"pad":"${'x'.repeat(MAX_JSON_BYTES)}"}`);
    const { plugins, warnings } = readRegistry(fx.root);
    assert.deepEqual(plugins, []);
    assert.match(warnings[0], /너무 큽니다/);
  } finally {
    fx.cleanup();
  }
});

test('readSettings 는 settings 와 오류를 구분해 돌려준다', () => {
  const fx = createFixture();
  try {
    assert.equal(readSettings(fx.root).settings.enabledPlugins['demo@market'], true);
    writeFileSync(join(fx.root, 'settings.json'), 'nope');
    const broken = readSettings(fx.root);
    assert.equal(broken.settings, null);
    assert.ok(broken.error);
    rmSync(join(fx.root, 'settings.json'));
    assert.deepEqual(readSettings(fx.root), { settings: {}, error: null });
  } finally {
    fx.cleanup();
  }
});

test('마켓플레이스 목록을 읽는다', () => {
  const fx = createFixture();
  try {
    assert.deepEqual(readMarketplaces(fx.root), [
      { name: 'market', source: 'https://example.com/market.git', lastUpdated: '2026-01-01T00:00:00.000Z' },
    ]);
  } finally {
    fx.cleanup();
  }
});

/** claude.ai 계정에서 동기화된 플러그인(plugins/synced/<버킷>/<이름>/) 픽스처 */
const writeSynced = (root, entries) => {
  const bucket = join(root, 'plugins', 'synced', 'bucket-1');
  writeFixture(join(bucket, 'manifest.json'), { lastUpdated: 1, plugins: entries.map((e) => e.entry) });
  for (const e of entries) {
    if (e.pluginJson) writeFixture(join(bucket, e.entry.name, '.claude-plugin', 'plugin.json'), e.pluginJson);
  }
  return bucket;
};

test('계정 동기화 플러그인도 synced 범위로 읽는다', () => {
  const fx = createFixture();
  try {
    const bucket = writeSynced(fx.root, [{
      entry: { name: 'efe1538b-uuid', version: '0001', updatedAt: '2026-10-15T00:00:00Z', marketplaceName: 'anthropic-plugin-directory' },
      pluginJson: { name: 'slop-patterns', version: '1.0.1' },
    }]);
    const { plugins, warnings } = readRegistry(fx.root);
    assert.deepEqual(warnings, []);
    const synced = plugins.find((p) => p.id === 'slop-patterns@anthropic-plugin-directory');
    assert.ok(synced, '동기화 플러그인이 목록에 있어야 한다');
    assert.equal(synced.scope, 'synced');
    assert.equal(synced.name, 'slop-patterns');
    assert.equal(synced.marketplace, 'anthropic-plugin-directory');
    assert.equal(synced.version, '1.0.1');
    assert.equal(synced.installPath, join(bucket, 'efe1538b-uuid'));
    assert.equal(synced.lastUpdated, '2026-10-15T00:00:00Z');
  } finally {
    fx.cleanup();
  }
});

test('동기화 목록의 위험한 폴더 이름·매니페스트 없는 항목은 건너뛰고, 같은 id 는 직접 설치가 우선', () => {
  const fx = createFixture();
  try {
    writeSynced(fx.root, [
      { entry: { name: '../../evil', marketplaceName: 'm' }, pluginJson: null },
      { entry: { name: 'no-manifest', marketplaceName: 'm' }, pluginJson: null },
      { entry: { name: 'dup', marketplaceName: 'market' }, pluginJson: { name: 'demo', version: '9.9.9' } },
    ]);
    const { plugins } = readRegistry(fx.root);
    assert.deepEqual(plugins.map((p) => p.id), ['demo@market', 'off@market']);
    assert.equal(plugins[0].scope, 'user');
  } finally {
    fx.cleanup();
  }
});

test('installed_plugins.json 이 없어도 동기화 플러그인은 보인다', () => {
  const fx = createFixture();
  try {
    rmSync(join(fx.root, 'plugins', 'installed_plugins.json'));
    writeSynced(fx.root, [{ entry: { name: 'x', marketplaceName: 'dir' }, pluginJson: { name: 'only' } }]);
    const { plugins } = readRegistry(fx.root);
    assert.deepEqual(plugins.map((p) => [p.id, p.scope]), [['only@dir', 'synced']]);
  } finally {
    fx.cleanup();
  }
});

test('동기화 목록의 플러그인 폴더가 링크(심볼릭 링크·정션)면 건너뛴다', (t) => {
  const fx = createFixture();
  try {
    const target = join(fx.root, 'elsewhere');
    writeFixture(join(target, '.claude-plugin', 'plugin.json'), { name: 'linked' });
    const bucket = writeSynced(fx.root, [{ entry: { name: 'link', marketplaceName: 'dir' }, pluginJson: null }]);
    try {
      symlinkSync(target, join(bucket, 'link'), 'junction');
    } catch {
      t.skip('이 환경에서는 링크를 만들 수 없습니다.');
      return;
    }
    assert.equal(readRegistry(fx.root).plugins.some((p) => p.id === 'linked@dir'), false);
  } finally {
    fx.cleanup();
  }
});
