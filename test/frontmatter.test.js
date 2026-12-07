import { test } from 'node:test';
import assert from 'node:assert/strict';
import { parseFrontmatter } from '../src/frontmatter.js';

test('단순 key: value 를 읽는다', () => {
  const fm = parseFrontmatter('---\nname: planner\nmodel: opus\n---\nbody');
  assert.deepEqual(fm, { name: 'planner', model: 'opus' });
});

test('CRLF 줄바꿈도 처리한다', () => {
  assert.equal(parseFrontmatter('---\r\nname: a\r\n---\r\n').name, 'a');
});

test('따옴표로 감싼 값과 콜론이 포함된 값을 읽는다', () => {
  const fm = parseFrontmatter('---\ndescription: "Create a plan: step"\nother: \'x\'\nurl: a: b\n---');
  assert.equal(fm.description, 'Create a plan: step');
  assert.equal(fm.other, 'x');
  assert.equal(fm.url, 'a: b');
});

test('여러 줄 > 와 | 블록을 이어 붙인다', () => {
  const fm = parseFrontmatter('---\ndescription: >\n  Write tests first,\n  then code.\nbody: |\n  line1\n  line2\nnext: 1\n---');
  assert.equal(fm.description, 'Write tests first, then code.');
  assert.equal(fm.body, 'line1\nline2');
  assert.equal(fm.next, '1');
});

test('중첩 맵은 무시하고 최상위 키만 남긴다', () => {
  const fm = parseFrontmatter('---\nname: x\nmetadata:\n  origin: ECC\n---');
  assert.equal(fm.name, 'x');
  assert.equal(fm.origin, undefined);
});

test('닫는 --- 뒤 공백을 허용한다', () => {
  assert.equal(parseFrontmatter('---\nname: x\n---  \nbody').name, 'x');
});

test('YAML 목록 값은 쉼표로 이어 붙인다', () => {
  assert.equal(parseFrontmatter('---\ntools:\n  - Read\n  - "Write"\n---').tools, 'Read, Write');
});

test('프런트매터가 없거나 닫히지 않으면 빈 객체', () => {
  assert.deepEqual(parseFrontmatter('# title'), {});
  assert.deepEqual(parseFrontmatter('---\nname: x\n'), {});
  assert.deepEqual(parseFrontmatter(''), {});
  assert.deepEqual(parseFrontmatter(undefined), {});
});
