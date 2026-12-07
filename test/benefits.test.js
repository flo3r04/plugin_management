import { test } from 'node:test';
import assert from 'node:assert/strict';
import { deriveBenefits, summarizeRole } from '../src/benefits.js';

const full = {
  manifest: { keywords: ['tdd', 'security'], userConfig: { a: {} } },
  agents: [{ name: 'a' }, { name: 'b' }],
  skills: [{ name: 's' }],
  commands: [{ name: 'c' }],
  hooks: [{ event: 'PreToolUse', matcher: 'Bash', count: 2 }, { event: 'Stop', matcher: '*', count: 1 }],
  mcpServers: [{ name: 'm' }],
};

test('구성요소마다 한국어 장점을 만든다', () => {
  const b = deriveBenefits(full);
  assert.ok(b.some((x) => x.includes('에이전트 2개')));
  assert.ok(b.some((x) => x.includes('스킬 1개')));
  assert.ok(b.some((x) => x.includes('명령어 1개')));
  assert.ok(b.some((x) => x.includes('훅 3개')));
  assert.ok(b.some((x) => x.includes('MCP 서버 1개')));
  assert.ok(b.some((x) => x.includes('테스트 주도')));
  assert.ok(b.some((x) => x.includes('보안')));
  assert.ok(b.some((x) => x.includes('옵션')));
});

test('빈 플러그인은 안내 문장 하나', () => {
  const b = deriveBenefits({ manifest: {}, agents: [], skills: [], commands: [], hooks: [], mcpServers: [] });
  assert.equal(b.length, 1);
  assert.match(b[0], /찾지 못/);
});

test('입력 객체를 변경하지 않는다', () => {
  const copy = structuredClone(full);
  deriveBenefits(full);
  summarizeRole(full);
  assert.deepEqual(full, copy);
});

test('역할 요약은 구성요소 종류를 나열한다', () => {
  assert.equal(summarizeRole(full), '에이전트 2 · 스킬 1 · 명령어 1 · 훅 3 · MCP 1');
  assert.equal(summarizeRole({ agents: [], skills: [], commands: [], hooks: [], mcpServers: [] }), '구성요소 없음');
});
