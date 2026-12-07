import { readRegistry, readSettings, readMarketplaces } from './registry.js';
import { scanPlugin } from './scanner.js';
import { deriveBenefits, summarizeRole } from './benefits.js';
import { setPluginEnabled, SettingsInvalidError } from './settings-writer.js';
import { isPlainObject } from './json-file.js';

const str = (value) => (typeof value === 'string' ? value : '');

const MAX_SEARCH_RESULTS = 200;
const MAX_QUERY_LENGTH = 100;
const SCAN_CACHE_TTL_MS = 5_000;

/** 검색은 입력마다 호출되므로 디스크 스캔 결과를 잠깐 캐시한다. */
const scanCache = new Map();
const cachedScan = (installPath) => {
  const hit = scanCache.get(installPath);
  if (hit && Date.now() - hit.at < SCAN_CACHE_TTL_MS) return hit.detail;
  const detail = scanPlugin(installPath);
  scanCache.set(installPath, { at: Date.now(), detail });
  return detail;
};

export class ServiceError extends Error {
  /** @param {number} status @param {string} message */
  constructor(status, message) {
    super(message);
    this.status = status;
  }
}

const enabledMap = (settings) => (isPlainObject(settings?.enabledPlugins) ? settings.enabledPlugins : {});
const configuredOptions = (settings, id) => {
  const options = settings?.pluginConfigs?.[id]?.options;
  return isPlainObject(options) ? options : {};
};

const counts = (d) => ({
  agents: d.agents.length,
  skills: d.skills.length,
  commands: d.commands.length,
  hooks: d.hooks.reduce((n, h) => n + h.count, 0),
  mcpServers: d.mcpServers.length,
});

const toSummary = (plugin, detail, enabled) => ({
  id: plugin.id,
  name: str(detail.manifest.name) || plugin.name,
  marketplace: plugin.marketplace,
  version: str(detail.manifest.version) || plugin.version,
  scope: plugin.scope,
  enabled,
  missing: detail.missing,
  description: str(detail.manifest.description),
  role: summarizeRole(detail),
  counts: counts(detail),
  installedAt: plugin.installedAt,
  lastUpdated: plugin.lastUpdated,
});

/**
 * 플러그인을 켜고 끄는 방법을 한국어로 안내한다.
 * @param {string} id
 * @param {string} scope
 * @returns {string[]}
 */
export function howToToggle(id, scope) {
  const scopeFlag = scope === 'user' ? '' : ` --scope ${scope}`;
  return [
    '이 앱: 플러그인 이름 아래(또는 옆)의 켜짐/꺼짐 스위치를 누르면 settings.json 의 enabledPlugins 값이 바뀝니다(자동 백업).',
    `터미널에서 끄기: claude plugin disable ${id}${scopeFlag}`,
    `터미널에서 켜기: claude plugin enable ${id}${scopeFlag}`,
    'Claude Code 안에서: /plugin 입력 → 설치된 플러그인 선택 → Enable/Disable',
    '변경 사항은 Claude Code 를 다시 시작하면 반영됩니다.',
  ];
}

const loadContext = (configDir) => {
  const registry = readRegistry(configDir);
  const { settings, error } = readSettings(configDir);
  return { ...registry, settings: settings ?? {}, settingsError: error };
};

/** @param {string} configDir */
export function listPlugins(configDir) {
  const ctx = loadContext(configDir);
  const enabled = enabledMap(ctx.settings);
  return {
    plugins: ctx.plugins.map((p) => toSummary(p, cachedScan(p.installPath), enabled[p.id] === true)),
    marketplaces: readMarketplaces(configDir),
    warnings: ctx.settingsError ? [...ctx.warnings, `settings.json 을 읽을 수 없습니다: ${ctx.settingsError}`] : ctx.warnings,
  };
}

/**
 * @param {string} configDir
 * @param {string} id
 */
export function getPluginDetail(configDir, id) {
  const ctx = loadContext(configDir);
  const plugin = ctx.plugins.find((p) => p.id === id);
  if (!plugin) throw new ServiceError(404, `설치되지 않은 플러그인입니다: ${id}`);

  const detail = cachedScan(plugin.installPath);
  const configured = configuredOptions(ctx.settings, id);
  const userConfig = isPlainObject(detail.manifest.userConfig) ? detail.manifest.userConfig : {};
  const { manifest } = detail;
  return {
    ...toSummary(plugin, detail, enabledMap(ctx.settings)[id] === true),
    author: str(manifest.author?.name) || str(manifest.author),
    homepage: str(manifest.homepage),
    repository: str(manifest.repository) || str(manifest.repository?.url),
    license: str(manifest.license),
    keywords: Array.isArray(manifest.keywords) ? manifest.keywords.map(String) : [],
    installPath: plugin.installPath,
    agents: detail.agents,
    skills: detail.skills,
    commands: detail.commands,
    hooks: detail.hooks,
    mcpServers: detail.mcpServers,
    benefits: deriveBenefits(detail),
    howToToggle: howToToggle(id, plugin.scope),
    // 설정 "값"은 비밀일 수 있으므로 키와 설정 여부만 보낸다.
    configOptions: Object.entries(userConfig).map(([key, spec]) => ({
      key,
      title: str(spec?.title) || key,
      description: str(spec?.description),
      type: str(spec?.type),
      configured: Object.hasOwn(configured, key),
    })),
  };
}

const KIND_FIELDS = [
  ['agent', 'agents'],
  ['skill', 'skills'],
  ['command', 'commands'],
  ['mcp', 'mcpServers'],
];

/**
 * 모든 플러그인의 구성요소 이름·설명을 대소문자 구분 없이 검색한다.
 * @param {string} configDir
 * @param {string} query
 */
export function searchComponents(configDir, query) {
  const q = String(query ?? '').trim().toLowerCase().slice(0, MAX_QUERY_LENGTH);
  if (!q) return [];
  const { plugins } = readRegistry(configDir);
  return plugins.flatMap((plugin) => {
    const detail = cachedScan(plugin.installPath);
    return KIND_FIELDS.flatMap(([kind, field]) => detail[field]
      .filter((item) => `${item.name} ${item.description ?? item.command ?? ''}`.toLowerCase().includes(q))
      .map((item) => ({ pluginId: plugin.id, kind, name: item.name, description: item.description ?? item.command ?? '' })));
  }).slice(0, MAX_SEARCH_RESULTS);
}

/**
 * @param {string} configDir
 * @param {string} id
 * @param {unknown} enabled
 */
export function togglePlugin(configDir, id, enabled) {
  if (typeof enabled !== 'boolean') throw new ServiceError(400, 'enabled 값은 true 또는 false 여야 합니다.');
  const plugin = readRegistry(configDir).plugins.find((p) => p.id === id);
  if (!plugin) throw new ServiceError(404, `설치되지 않은 플러그인입니다: ${id}`);
  if (plugin.scope !== 'user') {
    throw new ServiceError(409, `${plugin.scope} 범위 플러그인은 터미널에서 바꿔 주세요: claude plugin ${enabled ? 'enable' : 'disable'} ${id} --scope ${plugin.scope}`);
  }
  try {
    return setPluginEnabled(configDir, id, enabled);
  } catch (err) {
    if (err instanceof SettingsInvalidError) throw new ServiceError(409, err.message);
    // 파일 시스템 오류 메시지에는 절대 경로가 들어 있으므로 서버 로그에만 남긴다.
    process.stderr.write(`[plugin-management] 설정 저장 실패: ${err instanceof Error ? err.message : String(err)}\n`);
    throw new ServiceError(500, '설정 저장에 실패했습니다. 파일이 다른 프로그램에서 열려 있는지 확인하세요.');
  }
}
