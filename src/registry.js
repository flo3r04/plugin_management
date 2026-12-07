import { configPaths } from './config.js';
import { readJsonFile, isPlainObject } from './json-file.js';

const SUPPORTED_REGISTRY_VERSION = 2;
/** 화면에 복사용 명령어로 보여 주므로 셸 특수문자가 없는 id 만 받는다. */
export const PLUGIN_ID_PATTERN = /^[\w.-]+@[\w.-]+$/;

/**
 * @typedef {object} InstalledPlugin
 * @property {string} id            예: "ecc@ecc"
 * @property {string} name
 * @property {string} marketplace
 * @property {string} scope         user | project | local
 * @property {string} installPath
 * @property {string} version
 * @property {string | null} installedAt
 * @property {string | null} lastUpdated
 * @property {string | null} projectPath
 */

const toInstalledPlugin = (id, entry) => {
  const at = id.lastIndexOf('@');
  return {
    id,
    name: at > 0 ? id.slice(0, at) : id,
    marketplace: at > 0 ? id.slice(at + 1) : '',
    scope: typeof entry.scope === 'string' ? entry.scope : 'user',
    installPath: typeof entry.installPath === 'string' ? entry.installPath : '',
    version: typeof entry.version === 'string' ? entry.version : '',
    installedAt: entry.installedAt ?? null,
    lastUpdated: entry.lastUpdated ?? null,
    projectPath: entry.projectPath ?? null,
  };
};

const pickPrimaryEntry = (entries) => {
  const valid = Array.isArray(entries) ? entries.filter(isPlainObject) : [];
  return valid.find((e) => (e.scope ?? 'user') === 'user') ?? valid[0] ?? null;
};

/**
 * installed_plugins.json 을 읽어 설치된 플러그인 목록을 돌려준다.
 * 한 플러그인이 여러 scope 에 설치되었으면 user 범위 항목을, 없으면 첫 항목을 대표로 쓴다.
 * @param {string} configDir
 * @returns {{ plugins: InstalledPlugin[], warnings: string[] }}
 */
export function readRegistry(configDir) {
  const { installed } = configPaths(configDir);
  const file = readJsonFile(installed);
  if (!file.exists) return { plugins: [], warnings: ['설치된 플러그인 목록 파일(installed_plugins.json)이 없습니다.'] };
  if (file.error || !isPlainObject(file.data)) {
    return { plugins: [], warnings: [`installed_plugins.json 을 읽을 수 없습니다: ${file.error ?? '형식 오류'}`] };
  }

  const warnings = file.data.version === SUPPORTED_REGISTRY_VERSION
    ? []
    : [`알 수 없는 레지스트리 버전(${file.data.version})입니다. 표시 내용이 정확하지 않을 수 있습니다.`];
  const source = isPlainObject(file.data.plugins) ? file.data.plugins : {};
  const invalidIds = Object.keys(source).filter((id) => !PLUGIN_ID_PATTERN.test(id));
  if (invalidIds.length > 0) warnings.push(`형식이 올바르지 않은 플러그인 id ${invalidIds.length}개를 건너뛰었습니다.`);
  const plugins = Object.entries(source)
    .filter(([id]) => PLUGIN_ID_PATTERN.test(id))
    .map(([id, entries]) => [id, pickPrimaryEntry(entries)])
    .filter(([, entry]) => entry)
    .map(([id, entry]) => toInstalledPlugin(id, entry))
    .sort((a, b) => a.id.localeCompare(b.id));
  return { plugins, warnings };
}

/**
 * @param {string} configDir
 * @returns {{ settings: Record<string, unknown> | null, error: string | null }}
 */
export function readSettings(configDir) {
  const file = readJsonFile(configPaths(configDir).settings);
  if (!file.exists) return { settings: {}, error: null };
  if (file.error || !isPlainObject(file.data)) return { settings: null, error: file.error ?? 'settings.json 형식 오류' };
  return { settings: file.data, error: null };
}

/**
 * @param {string} configDir
 * @returns {{ name: string, source: string, lastUpdated: string | null }[]}
 */
export function readMarketplaces(configDir) {
  const file = readJsonFile(configPaths(configDir).marketplaces);
  if (!isPlainObject(file.data)) return [];
  return Object.entries(file.data).map(([name, info]) => {
    const src = isPlainObject(info?.source) ? info.source : {};
    return {
      name,
      source: src.url ?? src.repo ?? src.path ?? src.source ?? '',
      lastUpdated: info?.lastUpdated ?? null,
    };
  });
}
