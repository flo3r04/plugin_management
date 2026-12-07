import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync, writeFileSync, readdirSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { loadTranslation, saveTranslation } from '../src/translation-store.js';

const withDir = (fn) => {
  const dir = mkdtempSync(join(tmpdir(), 'plugin-tr-'));
  try {
    return fn(dir);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
};

test('번역을 저장하고 같은 버전에서 다시 읽는다', () => withDir((dir) => {
  const data = { overview: ['요약'], items: { 'agent:a': { summary: '설명', category: '기타' } } };
  saveTranslation(dir, 'demo@market', '1.0.0', data);
  const loaded = loadTranslation(dir, 'demo@market', '1.0.0');
  assert.deepEqual(loaded.items, data.items);
  assert.deepEqual(loaded.overview, data.overview);
  assert.ok(loaded.generatedAt);
  assert.deepEqual(readdirSync(join(dir, 'translations')), ['demo%40market.json']);
  saveTranslation(dir, 'demo__x@y', '1', { overview: [], items: {} });
  saveTranslation(dir, 'demo@x__y', '1', { overview: [], items: {} });
  assert.equal(readdirSync(join(dir, 'translations')).length, 3); // 이름 충돌 없음
}));

test('버전이 다르거나 파일이 없거나 깨졌으면 null', () => withDir((dir) => {
  assert.equal(loadTranslation(dir, 'demo@market', '1.0.0'), null);
  saveTranslation(dir, 'demo@market', '1.0.0', { overview: [], items: {} });
  assert.equal(loadTranslation(dir, 'demo@market', '2.0.0'), null);
  writeFileSync(join(dir, 'translations', 'demo%40market.json'), '{bad');
  assert.equal(loadTranslation(dir, 'demo@market', '1.0.0'), null);
}));

test('형식이 잘못된 id 는 거부한다', () => withDir((dir) => {
  assert.throws(() => saveTranslation(dir, '../evil', '1', { overview: [], items: {} }), /id/);
  assert.equal(loadTranslation(dir, '../evil', '1'), null);
}));
