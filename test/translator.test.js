import { test } from 'node:test';
import assert from 'node:assert/strict';
import { fileURLToPath } from 'node:url';
import {
  buildItemsPrompt, buildOverviewPrompt, parseModelJson, normalizeItemResults, normalizeOverview, createClaudeRunner,
} from '../src/translator.js';

const FAKE = fileURLToPath(new URL('./fixtures/fake-claude.js', import.meta.url));
const fakeRunner = (opts = {}) => createClaudeRunner({ command: process.execPath, args: [FAKE], ...opts });

test('항목 프롬프트는 <items> 안에 JSON 으로 항목을 담는다', () => {
  const prompt = buildItemsPrompt([{ key: 'agent:a', kind: 'agent', name: 'a', description: 'Does A' }]);
  const json = prompt.match(/<items>\n([\s\S]*?)\n<\/items>/)[1];
  assert.deepEqual(JSON.parse(json), [{ key: 'agent:a', kind: 'agent', name: 'a', description: 'Does A' }]);
  assert.match(prompt, /한국어/);
  assert.match(prompt, /코드 리뷰/); // 카테고리 목록 포함
});

test('개요 프롬프트는 <plugin> 안에 플러그인 정보를 담는다', () => {
  const prompt = buildOverviewPrompt({ name: 'demo', description: 'Demo', counts: { agents: 1 }, sample: ['a'] });
  assert.match(prompt, /<plugin>\n\{[\s\S]*"name":"demo"[\s\S]*\}\n<\/plugin>/);
});

test('parseModelJson 은 코드 펜스와 앞뒤 잡담을 걷어낸다', () => {
  assert.deepEqual(parseModelJson('```json\n{"a":1}\n```'), { a: 1 });
  assert.deepEqual(parseModelJson('결과입니다: {"b":{"c":2}} 끝'), { b: { c: 2 } });
  assert.throws(() => parseModelJson('no json'), /JSON/);
  assert.throws(() => parseModelJson('[1,2]'), /JSON/);
});

test('normalizeItemResults 는 요청한 키만, 안전한 값만 남긴다', () => {
  const raw = {
    'agent:a': { summary: '  코드를 검토합니다.  ', category: '코드 리뷰' },
    'agent:b': { summary: 'x'.repeat(500), category: '없는카테고리' },
    'agent:evil': { summary: 'injected' },
    'agent:c': { summary: 42 },
  };
  const out = normalizeItemResults(raw, ['agent:a', 'agent:b', 'agent:c']);
  assert.deepEqual(Object.keys(out), ['agent:a', 'agent:b']);
  assert.deepEqual(out['agent:a'], { summary: '코드를 검토합니다.', category: '코드 리뷰' });
  assert.equal(out['agent:b'].summary.length, 200);
  assert.equal(out['agent:b'].category, null);
});

test('모델이 key 의 접두어(kind:)를 빼고 답해도 이름으로 찾아 쓴다', () => {
  const raw = { planner: { summary: '계획을 세워 줍니다.', category: '계획·설계' } };
  assert.deepEqual(normalizeItemResults(raw, ['agent:planner']), { 'agent:planner': { summary: '계획을 세워 줍니다.', category: '계획·설계' } });
});

test('normalizeOverview 는 최대 6개의 문자열만 남긴다', () => {
  assert.deepEqual(normalizeOverview({ overview: ['a', 1, ' b ', 'c', 'd', 'e', 'f', 'g'] }), ['a', 'b', 'c', 'd', 'e', 'f']);
  assert.deepEqual(normalizeOverview({}), []);
});

test('claude 실행기는 stdin 으로 프롬프트를 보내고 result 를 돌려준다', async () => {
  const text = await fakeRunner()('hello');
  assert.deepEqual(JSON.parse(text), { length: 5 });
});

test('claude 실행기 오류 처리: is_error, 비정상 종료, 시간 초과, 실행 파일 없음', async () => {
  await assert.rejects(fakeRunner()('FAIL'), /boom/);
  await assert.rejects(fakeRunner()('CRASH'), /종료 코드 2/);
  await assert.rejects(fakeRunner({ timeoutMs: 300 })('HANG'), /시간/);
  await assert.rejects(createClaudeRunner({ command: 'definitely-not-a-real-cli-xyz' })('x'), /claude CLI/);
});
