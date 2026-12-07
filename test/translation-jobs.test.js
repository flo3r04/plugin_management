import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createTranslationManager } from '../src/translation-jobs.js';
import { loadTranslation } from '../src/translation-store.js';

/** 프롬프트 안의 <items> 를 읽어 "한국어: 이름" 으로 답하는 가짜 실행기 */
export const fakeTranslateRunner = (calls = []) => async (prompt) => {
  calls.push(prompt);
  const items = prompt.match(/<items>\n([\s\S]*?)\n<\/items>/);
  if (!items) return JSON.stringify({ overview: ['쉬운 개요 1', '쉬운 개요 2'] });
  const parsed = JSON.parse(items[1]);
  return JSON.stringify(Object.fromEntries(parsed.map((i) => [i.key, { summary: `한국어: ${i.name}`, category: '기타' }])));
};

const payload = (n) => ({
  name: 'demo',
  description: 'Demo',
  counts: { agents: n },
  items: Array.from({ length: n }, (_, i) => ({ key: `agent:a${i}`, kind: 'agent', name: `a${i}`, description: `Does ${i}` })),
});

const withDir = async (fn) => {
  const dir = mkdtempSync(join(tmpdir(), 'plugin-job-'));
  try {
    return await fn(dir);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
};

test('여러 묶음으로 나눠 번역하고 저장한다', () => withDir(async (dir) => {
  const calls = [];
  const manager = createTranslationManager({ dataDir: dir, runner: fakeTranslateRunner(calls), batchSize: 4 });
  const first = manager.start('demo@market', '1.0.0', payload(10));
  assert.equal(first.status, 'running');
  assert.equal(first.total, 10);
  await manager.wait('demo@market');
  const status = manager.getStatus('demo@market');
  assert.equal(status.status, 'done');
  assert.equal(status.done, 10);
  assert.equal(calls.length, 1 + 3); // 개요 1회 + 4·4·2 묶음
  const saved = loadTranslation(dir, 'demo@market', '1.0.0');
  assert.equal(Object.keys(saved.items).length, 10);
  assert.equal(saved.items['agent:a3'].summary, '한국어: a3');
  assert.deepEqual(saved.overview, ['쉬운 개요 1', '쉬운 개요 2']);
}));

test('이미 번역된 항목은 건너뛰고 이어서 번역한다', () => withDir(async (dir) => {
  const manager = createTranslationManager({ dataDir: dir, runner: fakeTranslateRunner(), batchSize: 50 });
  manager.start('demo@market', '1.0.0', payload(3));
  await manager.wait('demo@market');
  const calls = [];
  const again = createTranslationManager({ dataDir: dir, runner: fakeTranslateRunner(calls), batchSize: 50 });
  again.start('demo@market', '1.0.0', payload(5));
  await again.wait('demo@market');
  assert.equal(calls.length, 1); // 개요는 이미 있으므로 새 항목 2개 묶음 1회만
  assert.ok(calls[0].includes('"a4"') && !calls[0].includes('"a0"'));
  assert.equal(Object.keys(loadTranslation(dir, 'demo@market', '1.0.0').items).length, 5);
}));

test('실행 중에 다시 시작하면 같은 작업을 돌려준다', () => withDir(async (dir) => {
  const manager = createTranslationManager({ dataDir: dir, runner: fakeTranslateRunner(), batchSize: 2 });
  manager.start('demo@market', '1.0.0', payload(4));
  const second = manager.start('demo@market', '1.0.0', payload(4));
  assert.equal(second.status, 'running');
  await manager.wait('demo@market');
  assert.equal(manager.getStatus('demo@market').status, 'done');
}));

test('실행기가 실패하면 error 상태가 되고 성공한 부분은 저장된다', () => withDir(async (dir) => {
  let n = 0;
  const runner = async (prompt) => {
    n += 1;
    if (n === 3) throw new Error('claude CLI 실행 실패');
    return fakeTranslateRunner()(prompt);
  };
  const manager = createTranslationManager({ dataDir: dir, runner, batchSize: 2, concurrency: 1 });
  manager.start('demo@market', '1.0.0', payload(6));
  await manager.wait('demo@market');
  const status = manager.getStatus('demo@market');
  assert.equal(status.status, 'error');
  assert.match(status.error, /실행 실패/);
  assert.equal(Object.keys(loadTranslation(dir, 'demo@market', '1.0.0').items).length, 2);
}));

test('모델이 빠뜨린 항목은 진행률에 세지 않는다', () => withDir(async (dir) => {
  const dropFirst = async (prompt) => {
    const out = JSON.parse(await fakeTranslateRunner()(prompt));
    delete out['agent:a0'];
    return JSON.stringify(out);
  };
  const manager = createTranslationManager({ dataDir: dir, runner: dropFirst, batchSize: 10 });
  manager.start('demo@market', '1.0.0', payload(3));
  await manager.wait('demo@market');
  assert.equal(manager.getStatus('demo@market').done, 2);
  assert.equal(Object.keys(loadTranslation(dir, 'demo@market', '1.0.0').items).length, 2);
}));

test('개요 번역이 실패해도 기능 번역은 계속한다', () => withDir(async (dir) => {
  const runner = async (prompt) => {
    if (prompt.includes('<plugin>')) throw new Error('overview fail');
    return fakeTranslateRunner()(prompt);
  };
  const manager = createTranslationManager({ dataDir: dir, runner });
  manager.start('demo@market', '1.0.0', payload(2));
  await manager.wait('demo@market');
  assert.equal(manager.getStatus('demo@market').status, 'done');
  assert.equal(Object.keys(loadTranslation(dir, 'demo@market', '1.0.0').items).length, 2);
}));

test('작업이 끝나면(성공·실패 모두) onFinish 를 부른다', () => withDir(async (dir) => {
  const finished = [];
  const ok = createTranslationManager({ dataDir: dir, runner: fakeTranslateRunner(), onFinish: (id) => finished.push(id) });
  ok.start('demo@market', '1.0.0', payload(1));
  await ok.wait('demo@market');
  const bad = createTranslationManager({ dataDir: dir, runner: async () => { throw new Error('x'); }, onFinish: (id) => finished.push(id) });
  bad.start('fail@market', '1.0.0', payload(1));
  await bad.wait('fail@market');
  assert.deepEqual(finished, ['demo@market', 'fail@market']);
}));

test('작업이 없으면 idle', () => withDir(async (dir) => {
  const manager = createTranslationManager({ dataDir: dir, runner: fakeTranslateRunner() });
  assert.deepEqual(manager.getStatus('x@y'), { status: 'idle', done: 0, total: 0, error: null });
  await manager.wait('x@y');
}));
