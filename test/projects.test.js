import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, existsSync, writeFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { createFixture, writeFixture } from './helpers.js';
import { resolveClaudeJsonPath } from '../src/config.js';
import { listFolders, getFolderPluginStates, setFolderPluginState } from '../src/projects.js';
import { ServiceError } from '../src/service.js';

/** 슬래시 경로(.claude.json 이 쓰는 형식)로 바꾼다. */
const slash = (p) => p.replaceAll('\\', '/');

/**
 * createFixture() 위에 .claude.json 과 프로젝트 폴더를 더한다.
 * - proj-a: 실제 폴더(공유 설정 .claude/settings.json 에서 off@market 을 켬)
 * - missing: .claude.json 에는 있지만 디스크에 없는 폴더
 * - scratch: Claude 앱의 임시 작업 폴더
 */
const withProjects = (fn) => {
  const fx = createFixture();
  const projA = join(fx.root, 'work', 'proj-a');
  const scratch = join(fx.root, 'AppData', 'Roaming', 'Claude', 'scratch-workspaces', 'abc', 'scratch-1');
  const claudeJsonPath = join(fx.root, 'home', '.claude.json');
  writeFixture(join(projA, '.claude', 'settings.json'), { enabledPlugins: { 'off@market': true } });
  writeFixture(join(scratch, 'readme.txt'), 'tmp');
  writeFixture(claudeJsonPath, {
    oauthAccount: { emailAddress: 'secret@example.com' },
    projects: {
      [slash(projA)]: { allowedTools: [] },
      [slash(join(fx.root, 'work', 'missing'))]: {},
      [slash(scratch)]: {},
    },
  });
  const ctx = { configDir: fx.root, claudeJsonPath, dataDir: join(fx.root, 'app-data') };
  try {
    return fn({ fx, ctx, projA, scratch, claudeJsonPath });
  } finally {
    fx.cleanup();
  }
};

const localFile = (folder) => join(folder, '.claude', 'settings.local.json');
const readLocal = (folder) => JSON.parse(readFileSync(localFile(folder), 'utf8'));

test('resolveClaudeJsonPath 는 CLAUDE_CONFIG_DIR 안, 없으면 홈 폴더의 .claude.json 을 쓴다', () => {
  assert.equal(resolveClaudeJsonPath({}, '/home/u'), join('/home/u', '.claude.json'));
  assert.equal(resolveClaudeJsonPath({ CLAUDE_CONFIG_DIR: '/cfg' }, '/home/u'), join('/cfg', '.claude.json'));
});

test('폴더 목록은 실제로 있는 폴더만, 임시 작업 폴더 표시와 함께 돌려준다(계정 정보는 내보내지 않음)', () => withProjects(({ ctx, projA, scratch }) => {
  const { folders, warnings } = listFolders(ctx);
  assert.deepEqual(warnings, []);
  assert.deepEqual(folders.map((f) => [f.path, f.temporary]), [[projA, false], [scratch, true]]);
  assert.equal(folders[0].name, 'proj-a');
  assert.equal(folders[0].hasLocalSettings, false);
  assert.doesNotMatch(JSON.stringify(folders), /secret@example\.com/);
}));

test('.claude.json 이 없거나 깨져 있으면 빈 목록과 경고', () => withProjects(({ ctx, claudeJsonPath }) => {
  writeFileSync(claudeJsonPath, '{oops');
  const broken = listFolders(ctx);
  assert.deepEqual(broken.folders, []);
  assert.equal(broken.warnings.length, 1);
  assert.deepEqual(listFolders({ ...ctx, claudeJsonPath: join(ctx.configDir, 'nope.json') }).folders, []);
}));

test('폴더별 상태: 로컬 > 프로젝트 공유 > 사용자 순으로 실제 적용값을 계산한다', () => withProjects(({ ctx, projA }) => {
  writeFixture(localFile(projA), { enabledPlugins: { 'demo@market': false, 'ghost@else': true } });
  const { plugins } = getFolderPluginStates(ctx, projA);
  const byId = Object.fromEntries(plugins.map((p) => [p.id, p]));
  assert.deepEqual(byId['demo@market'], { id: 'demo@market', name: 'demo', installed: true, user: true, project: null, local: false, effective: false });
  assert.deepEqual(byId['off@market'], { id: 'off@market', name: 'off', installed: true, user: false, project: true, local: null, effective: true });
  assert.equal(byId['ghost@else'].installed, false);
  assert.equal(byId['ghost@else'].effective, true);
}));

test('켜기/끄기/기본값 따름은 그 폴더의 settings.local.json 만 바꾸고 사용자 설정은 그대로 둔다', () => withProjects(({ ctx, fx, projA }) => {
  const userSettings = join(fx.root, 'settings.json');
  const sharedSettings = join(projA, '.claude', 'settings.json');
  const before = [readFileSync(userSettings, 'utf8'), readFileSync(sharedSettings, 'utf8')];

  assert.equal(setFolderPluginState(ctx, slash(projA), 'demo@market', 'off').effective, false);
  assert.deepEqual(readLocal(projA).enabledPlugins, { 'demo@market': false });

  writeFixture(localFile(projA), { ...readLocal(projA), permissions: { allow: ['Bash(ls)'] } });
  setFolderPluginState(ctx, projA, 'off@market', 'on');
  assert.deepEqual(readLocal(projA).enabledPlugins, { 'demo@market': false, 'off@market': true });

  const result = setFolderPluginState(ctx, projA, 'demo@market', 'inherit');
  assert.equal(result.effective, true, '기본값 따름이면 사용자 설정(켜짐)을 따른다');
  assert.deepEqual(readLocal(projA), { enabledPlugins: { 'off@market': true }, permissions: { allow: ['Bash(ls)'] } });
  assert.deepEqual([readFileSync(userSettings, 'utf8'), readFileSync(sharedSettings, 'utf8')], before);
  // 백업은 사용자 프로젝트(git 저장소일 수 있음)가 아니라 앱 data 폴더에 남긴다.
  assert.deepEqual(readdirSync(join(projA, '.claude')).sort(), ['settings.json', 'settings.local.json']);
  const backups = readdirSync(join(ctx.dataDir, 'backups', 'folders'));
  assert.ok(backups.length >= 2 && backups.every((f) => /^[0-9a-f]{16}-settings\.local\.json\.bak-\d+$/.test(f)), backups.join(', '));
}));

test('로컬 설정 파일이 없을 때 기본값 따름은 파일을 만들지 않는다', () => withProjects(({ ctx, projA }) => {
  setFolderPluginState(ctx, projA, 'demo@market', 'inherit');
  assert.equal(existsSync(localFile(projA)), false);
}));

test('목록에 없는 폴더·잘못된 id·상태 값은 거절하고 아무것도 쓰지 않는다', () => withProjects(({ ctx, fx, projA }) => {
  const expectStatus = (status, fn) => assert.throws(fn, (err) => err instanceof ServiceError && err.status === status);
  const outsider = join(fx.root, 'work');
  expectStatus(403, () => setFolderPluginState(ctx, outsider, 'demo@market', 'on'));
  expectStatus(403, () => setFolderPluginState(ctx, join(projA, '..', 'missing'), 'demo@market', 'on'));
  expectStatus(403, () => setFolderPluginState(ctx, 42, 'demo@market', 'on'));
  expectStatus(400, () => setFolderPluginState(ctx, projA, 'bad;id', 'on'));
  expectStatus(400, () => setFolderPluginState(ctx, projA, 'demo@market', 'maybe'));
  expectStatus(403, () => getFolderPluginStates(ctx, outsider));
  assert.equal(existsSync(join(outsider, '.claude')), false);
  assert.equal(existsSync(localFile(projA)), false);
}));

test('깨진 settings.local.json 은 덮어쓰지 않고 409', () => withProjects(({ ctx, projA }) => {
  writeFixture(localFile(projA), '{broken');
  assert.throws(() => setFolderPluginState(ctx, projA, 'demo@market', 'on'), (err) => err.status === 409);
  assert.equal(readFileSync(localFile(projA), 'utf8'), '{broken');
  assert.equal(getFolderPluginStates(ctx, projA).warnings.length, 1);
}));

test('.claude.json 의 상대 경로·네트워크(UNC) 경로 키는 무시하고, 깨진 파일 경고에 원문 조각을 넣지 않는다', () => withProjects(({ ctx, claudeJsonPath, projA }) => {
  writeFixture(claudeJsonPath, { projects: { 'relative/dir': {}, '\\evil-host\share': {}, '//evil-host/share': {}, [slash(projA)]: {} } });
  assert.deepEqual(listFolders(ctx).folders.map((f) => f.path), [projA]);

  writeFileSync(claudeJsonPath, '{"oauthAccount":{"token":"SECRET-TOKEN-123"}, oops');
  const { warnings } = listFolders(ctx);
  assert.equal(warnings.length, 1);
  assert.doesNotMatch(warnings[0], /SECRET|oauth/i);

  writeFixture(claudeJsonPath, { projects: { [slash(projA)]: {} } });
  writeFixture(localFile(projA), '{"apiKey":"SECRET-LOCAL", broken');
  assert.throws(() => setFolderPluginState(ctx, projA, 'demo@market', 'on'), (err) => err.status === 409 && !/SECRET/.test(err.message));
  assert.doesNotMatch(getFolderPluginStates(ctx, projA).warnings.join(' '), /SECRET/);
}));

test('폴더별 목록에는 켜고 끌 수 없는 개별 설치 스킬 항목을 넣지 않는다', () => withProjects(({ ctx, fx, projA }) => {
  writeFixture(join(fx.root, 'skills', 's1', 'SKILL.md'), '---\nname: s1\n---');
  assert.equal(getFolderPluginStates(ctx, projA).plugins.some((p) => p.id.endsWith('@local-skills')), false);
}));
