import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, writeFileSync, readdirSync, rmSync, existsSync } from 'node:fs';
import { join } from 'node:path';
import { createFixture } from './helpers.js';
import { setPluginEnabled, MAX_BACKUPS } from '../src/settings-writer.js';

const readJson = (p) => JSON.parse(readFileSync(p, 'utf8'));
const backups = (root) => readdirSync(root).filter((f) => f.startsWith('settings.json.bak-'));

test('enabledPlugins 만 바꾸고 나머지 키는 보존한다', () => {
  const fx = createFixture();
  try {
    const before = readJson(join(fx.root, 'settings.json'));
    const result = setPluginEnabled(fx.root, 'demo@market', false);
    const after = readJson(join(fx.root, 'settings.json'));
    assert.equal(after.enabledPlugins['demo@market'], false);
    assert.equal(after.enabledPlugins['off@market'], false);
    assert.equal(after.theme, 'dark');
    assert.deepEqual(after.pluginConfigs, before.pluginConfigs);
    assert.equal(result.enabled, false);
    assert.ok(existsSync(result.backupPath));
    assert.deepEqual(readJson(result.backupPath), before);
  } finally {
    fx.cleanup();
  }
});

test('enabledPlugins 가 없으면 새로 만든다', () => {
  const fx = createFixture();
  try {
    writeFileSync(join(fx.root, 'settings.json'), JSON.stringify({ theme: 'light' }));
    setPluginEnabled(fx.root, 'off@market', true);
    assert.deepEqual(readJson(join(fx.root, 'settings.json')), { theme: 'light', enabledPlugins: { 'off@market': true } });
  } finally {
    fx.cleanup();
  }
});

test('settings.json 이 없으면 백업 없이 새로 만든다', () => {
  const fx = createFixture();
  try {
    rmSync(join(fx.root, 'settings.json'));
    const r = setPluginEnabled(fx.root, 'demo@market', true);
    assert.equal(r.backupPath, null);
    assert.deepEqual(readJson(join(fx.root, 'settings.json')), { enabledPlugins: { 'demo@market': true } });
  } finally {
    fx.cleanup();
  }
});

test('깨진 settings.json 은 덮어쓰지 않고 오류를 던진다', () => {
  const fx = createFixture();
  try {
    writeFileSync(join(fx.root, 'settings.json'), '{broken');
    assert.throws(() => setPluginEnabled(fx.root, 'demo@market', true), /settings\.json/);
    assert.equal(readFileSync(join(fx.root, 'settings.json'), 'utf8'), '{broken');
  } finally {
    fx.cleanup();
  }
});

test('enabled 가 boolean 이 아니면 거부한다', () => {
  const fx = createFixture();
  try {
    assert.throws(() => setPluginEnabled(fx.root, 'demo@market', 'yes'), TypeError);
  } finally {
    fx.cleanup();
  }
});

test(`백업은 최근 ${MAX_BACKUPS}개만 남긴다`, () => {
  const fx = createFixture();
  try {
    for (let i = 0; i < MAX_BACKUPS + 3; i += 1) {
      setPluginEnabled(fx.root, 'demo@market', i % 2 === 0, { now: () => 1_000 + i });
    }
    assert.equal(backups(fx.root).length, MAX_BACKUPS);
    assert.deepEqual(readdirSync(fx.root).filter((f) => f.endsWith('.tmp')), []);
  } finally {
    fx.cleanup();
  }
});
