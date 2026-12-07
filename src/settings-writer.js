import { writeFileSync, renameSync, copyFileSync, readdirSync, rmSync, existsSync, statSync, chmodSync, mkdirSync } from 'node:fs';
import { join, dirname, basename } from 'node:path';
import { configPaths } from './config.js';
import { readJsonFile, isPlainObject } from './json-file.js';

export const MAX_BACKUPS = 5;
const RENAME_RETRIES = 3;
const RETRY_DELAY_MS = 100;

/** settings.json 이 깨져 있는 등 사용자가 직접 고쳐야 하는 상태 */
export class SettingsInvalidError extends Error {}

const sleepSync = (ms) => Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ms);

/** backupBase.bak-<시각> 형태의 백업 중 최근 MAX_BACKUPS 개만 남긴다. */
const pruneBackups = (backupBase) => {
  const dir = dirname(backupBase);
  const prefix = `${basename(backupBase)}.bak-`;
  const stale = readdirSync(dir).filter((f) => f.startsWith(prefix)).sort().slice(0, -MAX_BACKUPS);
  stale.forEach((f) => rmSync(join(dir, f), { force: true }));
};

const PRIVATE_FILE_MODE = 0o600;

const fileMode = (path) => {
  try {
    return statSync(path).mode & 0o777;
  } catch {
    return PRIVATE_FILE_MODE;
  }
};

/** 원본 권한(예: 0600)을 유지한 채 임시 파일 + rename 으로 교체한다. */
const atomicWrite = (path, text) => {
  const tmp = `${path}.${process.pid}.tmp`;
  writeFileSync(tmp, text, { encoding: 'utf8', mode: fileMode(path) });
  for (let attempt = 1; ; attempt += 1) {
    try {
      renameSync(tmp, path);
      return;
    } catch (err) {
      // Windows 에서 백신/에디터가 파일을 잠그면 EPERM 이 날 수 있어 몇 번 재시도한다.
      if (attempt >= RENAME_RETRIES || !['EPERM', 'EBUSY', 'EACCES'].includes(err.code)) {
        rmSync(tmp, { force: true });
        throw err;
      }
      sleepSync(RETRY_DELAY_MS);
    }
  }
};

/** 같은 밀리초에 두 번 저장해도 이전 백업을 덮어쓰지 않도록 이름을 고른다. */
const uniqueBackupPath = (backupBase, time) => {
  const stamp = `${backupBase}.bak-${String(time).padStart(15, '0')}`;
  let candidate = stamp;
  for (let n = 1; existsSync(candidate); n += 1) candidate = `${stamp}-${n}`;
  return candidate;
};

/**
 * JSON 설정 파일을 안전하게 고친다: 쓰기 직전에 다시 읽고(그사이 Claude Code 가 바꾼 내용 보존),
 * 깨져 있으면 덮어쓰지 않으며, 백업(최근 MAX_BACKUPS 개)을 만든 뒤 임시 파일 + rename 으로 저장한다.
 * @param {string} path
 * @param {(current: Record<string, any>, exists: boolean) => Record<string, any> | null} update 새 내용(원본은 바꾸지 않음). null 이면 저장하지 않는다.
 * @param {{ now?: () => number, backupBase?: string }} [options]
 *   backupBase: 백업 파일 경로의 앞부분(기본: 원본 경로 → 원본 옆에 .bak-<시각>)
 * @returns {{ written: boolean, backupPath: string | null }}
 */
export function updateJsonFile(path, update, options = {}) {
  const backupBase = options.backupBase ?? path;
  const now = options.now ?? Date.now;
  const current = readJsonFile(path);
  if (current.exists && (current.error || !isPlainObject(current.data))) {
    // JSON 오류 메시지에는 파일 원문 조각(토큰 등)이 들어갈 수 있어 화면에는 보내지 않는다.
    process.stderr.write(`[plugin-management] ${basename(path)} 해석 실패: ${current.error ?? '형식 오류'}\n`);
    throw new SettingsInvalidError(`${basename(path)} 이 올바른 JSON 이 아니어서 변경하지 않았습니다. 파일을 고친 뒤 다시 시도하세요.`);
  }
  const next = update(current.exists ? current.data : {}, current.exists);
  if (next === null) return { written: false, backupPath: null };

  let backupPath = null;
  if (current.exists) {
    backupPath = uniqueBackupPath(backupBase, now());
    mkdirSync(dirname(backupPath), { recursive: true });
    copyFileSync(path, backupPath);
    chmodSync(backupPath, PRIVATE_FILE_MODE); // 설정 파일에는 토큰이 있을 수 있다.
  }
  mkdirSync(dirname(path), { recursive: true });
  atomicWrite(path, `${JSON.stringify(next, null, 2)}\n`);
  if (backupPath) pruneBackups(backupBase);
  return { written: true, backupPath };
}

const enabledPluginsOf = (settings) => (isPlainObject(settings.enabledPlugins) ? settings.enabledPlugins : {});

/**
 * settings.json 의 enabledPlugins[id] 만 바꾼다. 다른 키는 그대로 둔다.
 * @param {string} configDir
 * @param {string} id
 * @param {boolean} enabled
 * @param {{ now?: () => number }} [options]
 * @returns {{ id: string, enabled: boolean, backupPath: string | null }}
 */
export function setPluginEnabled(configDir, id, enabled, options = {}) {
  if (typeof enabled !== 'boolean') throw new TypeError('enabled 는 true/false 여야 합니다.');
  const { backupPath } = updateJsonFile(configPaths(configDir).settings, (base) => ({
    ...base,
    enabledPlugins: { ...enabledPluginsOf(base), [id]: enabled },
  }), options);
  return { id, enabled, backupPath };
}

/** 폴더별 상태: inherit = 상위 설정(프로젝트 공유·사용자)을 따름 */
export const FOLDER_STATES = Object.freeze(['inherit', 'on', 'off']);

/**
 * 폴더 전용 설정(<폴더>/.claude/settings.local.json)의 enabledPlugins[id] 를 바꾼다.
 * inherit 이면 키를 지운다. 파일이 없는데 inherit 이면 아무것도 만들지 않는다.
 * @param {string} localSettingsPath
 * @param {string} id
 * @param {'inherit' | 'on' | 'off'} state
 * @param {{ now?: () => number, backupBase?: string }} [options]
 * @returns {{ backupPath: string | null }}
 */
export function setLocalPluginState(localSettingsPath, id, state, options = {}) {
  if (!FOLDER_STATES.includes(state)) throw new TypeError('state 는 inherit/on/off 중 하나여야 합니다.');
  const { backupPath } = updateJsonFile(localSettingsPath, (base, exists) => {
    const { [id]: _removed, ...rest } = enabledPluginsOf(base);
    if (state === 'inherit') return exists && Object.hasOwn(enabledPluginsOf(base), id) ? { ...base, enabledPlugins: rest } : null;
    return { ...base, enabledPlugins: { ...rest, [id]: state === 'on' } };
  }, options);
  return { backupPath };
}
