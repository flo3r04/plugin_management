import { test } from 'node:test';
import assert from 'node:assert/strict';
import { categorize, describeHookEvent, CATEGORIES } from '../src/categorize.js';

test('이름·설명의 키워드로 한국어 카테고리를 정한다', () => {
  assert.equal(categorize({ name: 'code-reviewer', description: 'Expert code review specialist' }), '코드 리뷰');
  assert.equal(categorize({ name: 'tdd-guide', description: 'Write tests first' }), '테스트');
  assert.equal(categorize({ name: 'security-scan', description: 'Find vulnerabilities' }), '보안');
  assert.equal(categorize({ name: 'build-fix', description: 'Fix build errors' }), '빌드·오류 해결');
  assert.equal(categorize({ name: 'planner', description: 'Implementation planning' }), '계획·설계');
  assert.equal(categorize({ name: 'xyz', description: 'Something unrelated' }), '기타');
  assert.equal(categorize({}), '기타');
});

test('모든 카테고리 결과는 CATEGORIES 안에 있다', () => {
  for (const name of ['react-review', 'docs', 'deploy', 'postgres', 'git-workflow', 'seo', 'agent-eval']) {
    assert.ok(CATEGORIES.includes(categorize({ name, description: '' })), name);
  }
});

test('훅 이벤트를 쉬운 한국어로 설명한다', () => {
  assert.match(describeHookEvent('PreToolUse'), /도구.*실행.*전/);
  assert.match(describeHookEvent('SessionStart'), /세션.*시작/);
  assert.equal(describeHookEvent('UnknownEvent'), 'UnknownEvent');
});
