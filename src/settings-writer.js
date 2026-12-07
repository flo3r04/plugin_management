import { writeFileSync, renameSync, copyFileSync, readdirSync, rmSync, existsSync } from 'node:fs';
import { join, dirname, basename } from 'node:path';
import { configPaths } from './config.js';
import { readJsonFile, isPlainObject } from './json-file.js';

export const MAX_BACKUPS = 5;
const RENAME_RETRIES = 3;

const pruneBackups = (settingsPath) => {
  const dir = dirname(settingsPath);
  const prefix = `${basename(settingsPath)}.bak-`;
  const stale = readdirSync(dir).filter((f) => f.startsWith(prefix)).sort().slice(0, -MAX_BACKUPS);
  stale.forEach((f) => rmSync(join(dir, f), { force: true }));
};

const atomicWrite = (path, text) => {
  const tmp = `${path}.tmp`;
  writeFileSync(tmp, text, 'utf8');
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
    }
  }
};

/**
 * settings.json 의 enabledPlugins[id] 만 바꾼다. 다른 키는 그대로 두고,
 * 바꾸기 전에 백업을 만든 뒤 임시 파일 + rename 으로 원자적으로 저장한다.
 * @param {string} configDir
 * @param {string} id
 * @param {boolean} enabled
 * @param {{ now?: () => number }} [options]
 * @returns {{ id: string, enabled: boolean, backupPath: string | null }}
 */
export function setPluginEnabled(configDir, id, enabled, options = {}) {
  if (typeof enabled !== 'boolean') throw new TypeError('enabled 는 true/false 여야 합니다.');
  const now = options.now ?? Date.now;
  const settingsPath = configPaths(configDir).settings;

  // 쓰기 직전에 다시 읽어 Claude Code 가 그사이 바꾼 내용을 덮어쓰지 않는다.
  const current = readJsonFile(settingsPath);
  if (current.exists && (current.error || !isPlainObject(current.data))) {
    throw new Error(`settings.json 을 해석할 수 없어 변경하지 않았습니다: ${current.error ?? '형식 오류'}`);
  }
  const base = current.exists ? current.data : {};
  const next = {
    ...base,
    enabledPlugins: { ...(isPlainObject(base.enabledPlugins) ? base.enabledPlugins : {}), [id]: enabled },
  };

  let backupPath = null;
  if (current.exists) {
    backupPath = `${settingsPath}.bak-${String(now()).padStart(15, '0')}`;
    copyFileSync(settingsPath, backupPath);
  }
  atomicWrite(settingsPath, `${JSON.stringify(next, null, 2)}\n`);
  if (existsSync(dirname(settingsPath))) pruneBackups(settingsPath);
  return { id, enabled, backupPath };
}
