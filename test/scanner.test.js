import { test } from 'node:test';
import assert from 'node:assert/strict';
import { join } from 'node:path';
import { createFixture } from './helpers.js';
import { scanPlugin } from '../src/scanner.js';

test('플러그인의 모든 구성요소를 읽는다', () => {
  const fx = createFixture();
  try {
    const d = scanPlugin(fx.demoPath);
    assert.equal(d.missing, false);
    assert.equal(d.manifest.description, 'Demo plugin for tests');
    assert.deepEqual(d.agents, [{ name: 'planner', description: 'Plans features. Use PROACTIVELY.', model: 'opus', tools: 'Read, Grep' }]);
    assert.deepEqual(d.skills.map((s) => s.name), ['no-front', 'tdd']);
    assert.equal(d.skills[1].description, 'Write tests first, then code.');
    assert.equal(d.skills[0].description, '');
    assert.deepEqual(d.commands, [{ name: 'plan', description: 'Create a plan: step by step' }]);
    assert.deepEqual(d.hooks, [
      { event: 'PreToolUse', matcher: 'Bash', count: 2 },
      { event: 'Stop', matcher: '*', count: 1 },
    ]);
    assert.deepEqual(d.mcpServers, [{ name: 'devtools', command: 'npx -y devtools-mcp' }]);
  } finally {
    fx.cleanup();
  }
});

test('설치 경로가 없으면 missing 으로 표시한다', () => {
  const fx = createFixture();
  try {
    const d = scanPlugin(fx.offPath);
    assert.equal(d.missing, true);
    assert.deepEqual(d.agents, []);
    assert.deepEqual(d.manifest, {});
  } finally {
    fx.cleanup();
  }
});

test('매니페스트의 mcpServers 도 합친다', () => {
  const fx = createFixture();
  try {
    const d = scanPlugin(join(fx.demoPath), { manifestOverride: { mcpServers: { extra: { url: 'https://x' } } } });
    assert.deepEqual(d.mcpServers.map((m) => m.name), ['devtools', 'extra']);
    assert.equal(d.mcpServers[1].command, 'https://x');
  } finally {
    fx.cleanup();
  }
});

test('installPath 가 비어 있으면 missing', () => {
  assert.equal(scanPlugin('').missing, true);
  assert.equal(scanPlugin(undefined).missing, true);
});
