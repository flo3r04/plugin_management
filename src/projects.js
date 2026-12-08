import { statSync, existsSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { resolve, basename, join, isAbsolute } from 'node:path';
import { projectSettingsPaths } from './config.js';
import { readJsonFile, isPlainObject } from './json-file.js';
import { readRegistry, readSettings, PLUGIN_ID_PATTERN } from './registry.js';
import { setLocalPluginState, SettingsInvalidError, FOLDER_STATES } from './settings-writer.js';
import { ServiceError } from './service.js';

/** .claude.json 은 대화 기록 일부를 담고 있어 커질 수 있다(프로젝트 키만 쓴다). */
const MAX_CLAUDE_JSON_BYTES = 32 * 1024 * 1024;
const MAX_PATH_LENGTH = 1024;
/** Claude 데스크톱 앱이 폴더 없이 연 세션용으로 만드는 임시 작업 폴더 */
const SCRATCH_MARKER = /[\\/]claude[\\/]scratch-workspaces[\\/]/i;

/**
 * @typedef {object} FolderInfo
 * @property {string} path               디스크 경로(정규화됨)
 * @property {string} name               폴더 이름
 * @property {boolean} temporary         Claude 앱의 임시 작업 폴더인지
 * @property {boolean} hasLocalSettings  .claude/settings.local.json 이 있는지
 */

/**
 * @typedef {object} ProjectContext
 * @property {string} configDir       ~/.claude
 * @property {string} claudeJsonPath  ~/.claude.json
 * @property {string} [dataDir]       앱 data 폴더(폴더 설정 백업 위치). 없으면 원본 옆에 백업한다.
 */

/** 같은 폴더를 다른 표기(슬래시 방향·대소문자·끝 구분자)로 써도 같게 비교하기 위한 키 */
const folderKey = (p) => {
  const abs = resolve(p).replace(/[\\/]+$/, '');
  return process.platform === 'win32' ? abs.toLowerCase() : abs;
};

/**
 * 폴더 설정 백업 위치. 사용자 프로젝트(git 저장소일 수 있음)에 백업 파일이 생겨
 * 실수로 커밋되지 않도록 앱 data 폴더에 폴더별 해시 이름으로 둔다.
 */
const folderBackupBase = (ctx, folderPath) => (ctx.dataDir
  ? join(ctx.dataDir, 'backups', 'folders', `${createHash('sha256').update(folderKey(folderPath)).digest('hex').slice(0, 16)}-settings.local.json`)
  : undefined);

/** 상대 경로와 네트워크 경로(\\\\host\\share, //host/share)는 쓰지 않는다(서버 위치 의존·원격 접속 방지). */
const isLocalAbsolute = (p) => isAbsolute(p) && !/^[\\/]{2}/.test(p);

/** JSON 오류 메시지에는 파일 원문 조각이 들어갈 수 있으므로 서버 로그에만 남긴다. */
const logParseError = (label, error) => {
  process.stderr.write(`[plugin-management] ${label} 해석 실패: ${error ?? '형식 오류'}\n`);
};

const isDirectory = (p) => {
  try {
    return statSync(p).isDirectory();
  } catch {
    return false;
  }
};

/** .claude.json 에서 폴더 경로(projects 의 키)만 꺼낸다. 다른 값(계정 정보 등)은 읽지 않는다. */
const readProjectPaths = (ctx) => {
  const file = readJsonFile(ctx.claudeJsonPath, { maxBytes: MAX_CLAUDE_JSON_BYTES });
  if (!file.exists) return { paths: [], warnings: [] };
  if (file.error || !isPlainObject(file.data)) {
    logParseError('.claude.json', file.error);
    return { paths: [], warnings: ['.claude.json 을 읽을 수 없어 폴더 목록을 표시하지 못했습니다(파일이 깨졌거나 너무 큽니다).'] };
  }
  const keys = isPlainObject(file.data.projects) ? Object.keys(file.data.projects) : [];
  const paths = keys.filter((p) => p.length <= MAX_PATH_LENGTH && isLocalAbsolute(p)).map((p) => resolve(p));
  return { paths, warnings: [] };
};

/** @returns {FolderInfo} */
const toFolderInfo = (path) => ({
  path,
  name: basename(path) || path,
  temporary: SCRATCH_MARKER.test(path),
  hasLocalSettings: existsSync(projectSettingsPaths(path).local),
});

/**
 * Claude Code 에서 폴더를 지정해 세션을 연 적이 있는 폴더 목록(.claude.json 의 projects).
 * 폴더 없이 연 세션은 여기에 없으므로 이 기능의 영향을 받지 않는다.
 * @param {ProjectContext} ctx
 * @returns {{ folders: FolderInfo[], warnings: string[] }}
 */
export function listFolders(ctx) {
  const { paths, warnings } = readProjectPaths(ctx);
  const unique = new Map(paths.filter(isDirectory).map((path) => [folderKey(path), path]));
  const folders = [...unique.values()].map(toFolderInfo)
    .sort((a, b) => Number(a.temporary) - Number(b.temporary) || a.path.localeCompare(b.path));
  return { folders, warnings };
}

/**
 * 요청에 들어온 경로가 목록에 있는 폴더인지 확인한다. 쓰기는 항상 목록 쪽 경로로 한다.
 * @param {ProjectContext} ctx
 * @param {unknown} rawPath
 * @returns {FolderInfo}
 */
function findKnownFolder(ctx, rawPath) {
  const notKnown = new ServiceError(403, 'Claude Code 에서 열어 본 적이 있는 폴더만 설정할 수 있습니다.');
  if (typeof rawPath !== 'string' || rawPath.length > MAX_PATH_LENGTH || rawPath.includes('\0') || !isLocalAbsolute(rawPath)) throw notKnown;
  const key = folderKey(rawPath);
  const path = readProjectPaths(ctx).paths.find((p) => folderKey(p) === key);
  if (!path || !isDirectory(path)) throw notKnown;
  return toFolderInfo(path);
}

const enabledOf = (settings) => (isPlainObject(settings?.enabledPlugins) ? settings.enabledPlugins : {});
const boolOrNull = (map, id) => (typeof map[id] === 'boolean' ? map[id] : null);

/** 폴더 설정 파일을 읽는다. 깨져 있으면 경고를 남기고 빈 설정으로 본다. */
const readFolderSettings = (path, label, warnings) => {
  const file = readJsonFile(path);
  if (file.exists && (file.error || !isPlainObject(file.data))) {
    logParseError(label, file.error);
    warnings.push(`${label} 이 올바른 JSON 이 아니어서 무시했습니다. 파일을 고친 뒤 다시 시도하세요.`);
    return {};
  }
  return enabledOf(file.data);
};

/** 확인이 끝난 폴더의 플러그인별 상태를 계산한다. */
const statesFor = (ctx, folder) => {
  const warnings = [];
  const paths = projectSettingsPaths(folder.path);
  const layers = {
    user: enabledOf(readSettings(ctx.configDir).settings),
    project: readFolderSettings(paths.shared, '.claude/settings.json', warnings),
    local: readFolderSettings(paths.local, '.claude/settings.local.json', warnings),
  };
  // 개별 설치 스킬 묶음은 enabledPlugins 로 켜고 끌 수 없으므로 뺀다.
  const installed = new Map(readRegistry(ctx.configDir).plugins.filter((p) => p.scope !== 'standalone').map((p) => [p.id, p]));
  const ids = new Set([...installed.keys(), ...Object.values(layers).flatMap((m) => Object.keys(m))]);
  const plugins = [...ids].filter((id) => PLUGIN_ID_PATTERN.test(id)).map((id) => {
    const user = boolOrNull(layers.user, id);
    const project = boolOrNull(layers.project, id);
    const local = boolOrNull(layers.local, id);
    return {
      id,
      name: installed.get(id)?.name ?? id.slice(0, id.lastIndexOf('@')),
      installed: installed.has(id),
      user,
      project,
      local,
      effective: local ?? project ?? user ?? false,
    };
  }).sort((a, b) => Number(b.installed) - Number(a.installed) || a.id.localeCompare(b.id));
  return { ...folder, plugins, warnings };
};

/**
 * 한 폴더에서 각 플러그인이 켜지는지 계산한다(로컬 > 프로젝트 공유 > 사용자 > 꺼짐).
 * 설치되지 않았지만 설정에만 남은 id 도 보여 준다(installed: false).
 * @param {ProjectContext} ctx
 * @param {unknown} rawPath
 */
export function getFolderPluginStates(ctx, rawPath) {
  return statesFor(ctx, findKnownFolder(ctx, rawPath));
}

/**
 * 폴더 전용 설정(<폴더>/.claude/settings.local.json)에서 플러그인을 켜거나 끄거나 기본값 따름으로 되돌린다.
 * 사용자 전체 설정(~/.claude/settings.json)과 팀 공유 설정(.claude/settings.json)은 건드리지 않는다.
 * @param {ProjectContext} ctx
 * @param {unknown} rawPath
 * @param {unknown} id
 * @param {unknown} state  inherit | on | off
 * @param {{ now?: () => number }} [options]
 */
export function setFolderPluginState(ctx, rawPath, id, state, options = {}) {
  if (typeof id !== 'string' || !PLUGIN_ID_PATTERN.test(id)) throw new ServiceError(400, '플러그인 id 형식이 올바르지 않습니다.');
  if (!FOLDER_STATES.includes(state)) throw new ServiceError(400, 'state 는 inherit(기본값 따름)·on·off 중 하나여야 합니다.');
  const folder = findKnownFolder(ctx, rawPath);
  try {
    setLocalPluginState(projectSettingsPaths(folder.path).local, id, state, { ...options, backupBase: folderBackupBase(ctx, folder.path) });
  } catch (err) {
    if (err instanceof SettingsInvalidError) {
      throw new ServiceError(409, '이 폴더의 .claude/settings.local.json 이 올바른 JSON 이 아니어서 바꾸지 않았습니다. 파일을 고친 뒤 다시 시도하세요.');
    }
    // 파일 시스템 오류 메시지에는 절대 경로가 들어 있으므로 서버 로그에만 남긴다.
    process.stderr.write(`[plugin-management] 폴더 설정 저장 실패: ${err instanceof Error ? err.message : String(err)}\n`);
    throw new ServiceError(500, '폴더 설정 저장에 실패했습니다. 폴더에 쓰기 권한이 있는지 확인하세요.');
  }
  const after = statesFor(ctx, folder).plugins.find((p) => p.id === id);
  return { path: folder.path, id, state, effective: after?.effective ?? false };
}
