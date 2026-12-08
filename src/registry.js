import { configPaths } from './config.js';
import { readdirSync, lstatSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { readJsonFile, isPlainObject } from './json-file.js';

const SUPPORTED_REGISTRY_VERSION = 2;
/** 화면에 복사용 명령어로 보여 주므로 셸 특수문자가 없는 id 만 받는다. */
export const PLUGIN_ID_PATTERN = /^[\w.-]+@[\w.-]+$/;

/**
 * @typedef {object} InstalledPlugin
 * @property {string} id            예: "ecc@ecc"
 * @property {string} name
 * @property {string} marketplace
 * @property {string} scope         user | project | local | synced(claude.ai 계정 동기화)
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

/** installed_plugins.json 에서 직접 설치한 플러그인을 읽는다. */
function readInstalled(configDir) {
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
    .map(([id, entry]) => toInstalledPlugin(id, entry));
  return { plugins, warnings };
}

/** 동기화 목록의 폴더 이름은 경로 조작이 없도록 안전한 이름만 받는다. */
const SAFE_DIR_NAME = /^[\w.-]+$/;

const listSubdirs = (dir) => {
  try {
    return readdirSync(dir, { withFileTypes: true }).filter((e) => e.isDirectory() && !e.isSymbolicLink()).map((e) => e.name);
  } catch {
    return [];
  }
};

const isRealDirectory = (path) => {
  try {
    const st = lstatSync(path);
    return st.isDirectory() && !st.isSymbolicLink();
  } catch {
    return false;
  }
};

/** 동기화 버킷 하나(manifest.json + 플러그인 폴더들)를 읽는다. */
const readSyncedBucket = (bucket) => {
  const { data } = readJsonFile(join(bucket, 'manifest.json'));
  const entries = Array.isArray(data?.plugins) ? data.plugins.filter(isPlainObject) : [];
  return entries.flatMap((entry) => {
    if (typeof entry.name !== 'string' || !SAFE_DIR_NAME.test(entry.name) || entry.name.startsWith('.')) return [];
    const installPath = join(bucket, entry.name);
    if (!isRealDirectory(installPath)) return []; // 링크(정션 포함)는 버킷 밖을 가리킬 수 있다.
    const pluginJson = readJsonFile(join(installPath, '.claude-plugin', 'plugin.json')).data;
    const name = typeof pluginJson?.name === 'string' ? pluginJson.name : '';
    const id = `${name}@${typeof entry.marketplaceName === 'string' ? entry.marketplaceName : ''}`;
    if (!PLUGIN_ID_PATTERN.test(id)) return [];
    const version = typeof pluginJson.version === 'string' ? pluginJson.version : entry.version;
    return [toInstalledPlugin(id, { scope: 'synced', installPath, version, lastUpdated: entry.updatedAt })];
  });
};

/**
 * claude.ai 계정에서 동기화된 플러그인(~/.claude/plugins/synced/<버킷>/)을 읽는다.
 * 이 플러그인들은 installed_plugins.json 에 기록되지 않는다.
 * @param {string} configDir
 * @returns {InstalledPlugin[]}
 */
export function readSyncedPlugins(configDir) {
  const syncedDir = join(dirname(configPaths(configDir).installed), 'synced');
  return listSubdirs(syncedDir).flatMap((bucket) => readSyncedBucket(join(syncedDir, bucket)));
}

/** 플러그인 없이 ~/.claude/skills 에 직접 넣은 스킬들을 묶어 보여 주는 항목의 id */
export const STANDALONE_SKILLS_ID = 'user-skills@local-skills';

/** ~/.claude 를 플러그인 폴더처럼 스캔하면 skills/agents/commands 하위의 개별 설치 항목이 잡힌다. */
const readStandaloneSkills = (configDir) => (isRealDirectory(join(configDir, 'skills'))
  ? [{ ...toInstalledPlugin(STANDALONE_SKILLS_ID, { scope: 'standalone', installPath: configDir }), name: '개별 설치 스킬' }]
  : []);

/**
 * 마켓플레이스 파일(marketplace.json)에서 플러그인 항목을 찾는다.
 * strict: false 플러그인은 스킬 경로 등을 plugin.json 이 아니라 여기에 적는다.
 * @param {string} configDir
 * @param {string} marketplace
 * @param {string} name
 * @returns {Record<string, unknown> | null}
 */
export function readMarketplaceEntry(configDir, marketplace, name) {
  const known = readJsonFile(configPaths(configDir).marketplaces).data;
  const info = isPlainObject(known) && Object.hasOwn(known, marketplace) ? known[marketplace] : null;
  if (!isPlainObject(info) || typeof info.installLocation !== 'string') return null;
  const { data } = readJsonFile(join(info.installLocation, '.claude-plugin', 'marketplace.json'));
  const plugins = Array.isArray(data?.plugins) ? data.plugins : [];
  return plugins.find((p) => isPlainObject(p) && p.name === name) ?? null;
}

/**
 * 설치된 플러그인 목록(직접 설치 + 계정 동기화)을 id 순으로 돌려준다.
 * 한 플러그인이 여러 scope 에 설치되었으면 user 범위 항목을, 없으면 첫 항목을 대표로 쓴다.
 * 같은 id 가 양쪽에 있으면 직접 설치한 쪽을 쓴다.
 * @param {string} configDir
 * @returns {{ plugins: InstalledPlugin[], warnings: string[] }}
 */
export function readRegistry(configDir) {
  const installed = readInstalled(configDir);
  const known = new Set(installed.plugins.map((p) => p.id));
  const synced = [...new Map(readSyncedPlugins(configDir).filter((p) => !known.has(p.id)).map((p) => [p.id, p])).values()];
  // 동기화 플러그인만 있는 경우 "목록 파일이 없다" 경고는 혼란스러우므로 뺀다.
  const warnings = installed.plugins.length === 0 && synced.length > 0 && !readJsonFile(configPaths(configDir).installed).exists
    ? [] : installed.warnings;
  const plugins = [...installed.plugins, ...synced, ...readStandaloneSkills(configDir)].sort((a, b) => a.id.localeCompare(b.id));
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
