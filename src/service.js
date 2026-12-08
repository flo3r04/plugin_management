import { readRegistry, readSettings, readMarketplaces, readMarketplaceEntry } from './registry.js';
import { scanPlugin } from './scanner.js';
import { deriveBenefits, summarizeRole } from './benefits.js';
import { setPluginEnabled, SettingsInvalidError } from './settings-writer.js';
import { isPlainObject } from './json-file.js';
import { categorize, describeHookEvent, CATEGORIES } from './categorize.js';
import { loadTranslation } from './translation-store.js';
import { MAX_DESCRIPTION_CHARS } from './translator.js';

const MAX_SUMMARY_CHARS = 200;

const str = (value) => (typeof value === 'string' ? value : '');

/**
 * @typedef {object} ServiceOptions
 * @property {string} [dataDir]  번역 결과 저장 폴더
 * @property {ReturnType<import('./translation-jobs.js').createTranslationManager>} [jobs]
 */

const MAX_SEARCH_RESULTS = 200;
const MAX_QUERY_LENGTH = 100;
const SCAN_CACHE_TTL_MS = 5_000;

/** 검색은 입력마다 호출되므로 디스크 스캔 결과를 잠깐 캐시한다. */
const scanCache = new Map();
/** 마켓플레이스 항목이 지정한 구성요소 경로(strict: false 플러그인은 여기에만 있다) */
const MANIFEST_PATH_FIELDS = ['skills', 'commands', 'agents'];
const manifestOverrideFor = (configDir, plugin) => {
  const entry = readMarketplaceEntry(configDir, plugin.marketplace, plugin.name);
  return entry ? Object.fromEntries(MANIFEST_PATH_FIELDS.filter((k) => Object.hasOwn(entry, k)).map((k) => [k, entry[k]])) : {};
};

const cachedScan = (configDir, plugin) => {
  const hit = scanCache.get(plugin.installPath);
  if (hit && Date.now() - hit.at < SCAN_CACHE_TTL_MS) return hit.detail;
  const detail = scanPlugin(plugin.installPath, { manifestOverride: manifestOverrideFor(configDir, plugin) });
  scanCache.set(plugin.installPath, { at: Date.now(), detail });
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
/** 개별 설치 스킬은 스위치 없이 항상 쓰인다. */
const isEnabled = (plugin, enabled) => plugin.scope === 'standalone' || enabled[plugin.id] === true;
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

/** claude.ai 계정에서 동기화된 플러그인은 앱이 settings.json 으로 바꾸지 않는다(키 형식이 공개되지 않음). */
const SYNCED_TOGGLE_HINT = 'claude.ai 계정에서 동기화된 플러그인입니다. Claude Code 에서 /plugin 메뉴 또는 Claude 앱의 플러그인(디렉터리) 설정에서 켜고 끄세요.';

const STANDALONE_TOGGLE_HINT = [
  '플러그인 없이 ~/.claude/skills (또는 agents·commands) 폴더에 직접 넣은 항목이라 켜짐/꺼짐 스위치가 없습니다.',
  '쓰지 않으려면 ~/.claude/skills 에서 해당 스킬 폴더를 다른 곳으로 옮기거나 지우세요.',
  '변경 사항은 Claude Code 를 다시 시작하면 반영됩니다.',
];

/**
 * 플러그인을 켜고 끄는 방법을 한국어로 안내한다.
 * @param {string} id
 * @param {string} scope
 * @returns {string[]}
 */
export function howToToggle(id, scope) {
  if (scope === 'standalone') return STANDALONE_TOGGLE_HINT;
  if (scope === 'synced') {
    return [
      SYNCED_TOGGLE_HINT,
      'Claude Code 안에서: /plugin 입력 → 설치된 플러그인 선택 → Enable/Disable',
      '변경 사항은 Claude Code 를 다시 시작하면 반영됩니다.',
    ];
  }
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
    plugins: ctx.plugins.map((p) => toSummary(p, cachedScan(configDir, p), isEnabled(p, enabled))),
    marketplaces: readMarketplaces(configDir),
    warnings: ctx.settingsError ? [...ctx.warnings, `settings.json 을 읽을 수 없습니다: ${ctx.settingsError}`] : ctx.warnings,
  };
}

const KIND_FIELDS = [
  ['agent', 'agents'],
  ['skill', 'skills'],
  ['command', 'commands'],
  ['mcp', 'mcpServers'],
];

const itemText = (item) => item.description ?? item.command ?? '';

/** 번역 대상 항목 목록. key = "<kind>:<name>" (같은 key 는 한 번만, 설명은 길이 제한) */
const translationItems = (detail) => {
  const all = KIND_FIELDS.flatMap(([kind, field]) => detail[field].map((item) => ({
    key: `${kind}:${item.name}`, kind, name: item.name, description: itemText(item).slice(0, MAX_DESCRIPTION_CHARS),
  })));
  return [...new Map(all.map((item) => [item.key, item])).values()];
};

/** 각 구성요소에 한국어 요약(번역이 있으면)과 카테고리를 붙인 새 객체를 만든다. */
const localize = (detail, translation) => {
  const withKo = (kind) => (item) => {
    const tr = translation?.items?.[`${kind}:${item.name}`];
    // 저장 파일은 수정되었을 수 있으므로 형식을 다시 확인한다.
    return {
      ...item,
      summaryKo: typeof tr?.summary === 'string' ? tr.summary.slice(0, MAX_SUMMARY_CHARS) : null,
      category: CATEGORIES.includes(tr?.category) ? tr.category : categorize({ name: item.name, description: itemText(item) }),
    };
  };
  return {
    ...Object.fromEntries(KIND_FIELDS.map(([kind, field]) => [field, detail[field].map(withKo(kind))])),
    hooks: detail.hooks.map((h) => ({ ...h, eventKo: describeHookEvent(h.event) })),
  };
};

const findPlugin = (configDir, id) => {
  const ctx = loadContext(configDir);
  const plugin = ctx.plugins.find((p) => p.id === id);
  if (!plugin) throw new ServiceError(404, `설치되지 않은 플러그인입니다: ${id}`);
  return { ctx, plugin, detail: cachedScan(configDir, plugin) };
};

const versionOf = (plugin, detail) => str(detail.manifest.version) || plugin.version || 'unknown';

/**
 * @param {string} configDir
 * @param {string} id
 * @param {ServiceOptions} [options]
 */
export function getPluginDetail(configDir, id, options = {}) {
  const { ctx, plugin, detail } = findPlugin(configDir, id);
  const configured = configuredOptions(ctx.settings, id);
  const userConfig = isPlainObject(detail.manifest.userConfig) ? detail.manifest.userConfig : {};
  const { manifest } = detail;
  const translation = options.dataDir ? loadTranslation(options.dataDir, id, versionOf(plugin, detail)) : null;
  return {
    ...toSummary(plugin, detail, isEnabled(plugin, enabledMap(ctx.settings))),
    author: str(manifest.author?.name) || str(manifest.author),
    homepage: str(manifest.homepage),
    repository: str(manifest.repository) || str(manifest.repository?.url),
    license: str(manifest.license),
    keywords: Array.isArray(manifest.keywords) ? manifest.keywords.map(String) : [],
    installPath: plugin.installPath,
    ...localize(detail, translation),
    translation: {
      available: translation !== null,
      overview: translation?.overview ?? [],
      generatedAt: translation?.generatedAt ?? null,
      job: options.jobs ? options.jobs.getStatus(id) : { status: 'idle', done: 0, total: 0, error: null },
    },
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

/**
 * 모든 플러그인의 구성요소 이름·설명·한국어 요약을 대소문자 구분 없이 검색한다.
 * @param {string} configDir
 * @param {string} query
 * @param {ServiceOptions} [options]
 */
export function searchComponents(configDir, query, options = {}) {
  const q = String(query ?? '').trim().toLowerCase().slice(0, MAX_QUERY_LENGTH);
  if (!q) return [];
  const { plugins } = readRegistry(configDir);
  return plugins.flatMap((plugin) => {
    const detail = cachedScan(configDir, plugin);
    const translation = options.dataDir ? loadTranslation(options.dataDir, plugin.id, versionOf(plugin, detail)) : null;
    const localized = localize(detail, translation);
    return KIND_FIELDS.flatMap(([kind, field]) => localized[field]
      .filter((item) => `${item.name} ${itemText(item)} ${item.summaryKo ?? ''} ${item.category}`.toLowerCase().includes(q))
      .map((item) => ({
        pluginId: plugin.id, kind, name: item.name, description: itemText(item), summaryKo: item.summaryKo, category: item.category,
      })));
  }).slice(0, MAX_SEARCH_RESULTS);
}

/**
 * 플러그인 기능 설명의 한국어 번역·요약 작업을 시작한다(백그라운드).
 * @param {string} configDir
 * @param {string} id
 * @param {ServiceOptions} options
 */
export function startTranslation(configDir, id, options) {
  if (!options?.jobs) throw new ServiceError(503, '번역 기능을 사용할 수 없습니다.');
  const { plugin, detail } = findPlugin(configDir, id);
  if (detail.missing) throw new ServiceError(409, '플러그인 설치 폴더가 없어 번역할 수 없습니다.');
  return options.jobs.start(id, versionOf(plugin, detail), {
    name: str(detail.manifest.name) || plugin.name,
    description: str(detail.manifest.description),
    counts: counts(detail),
    items: translationItems(detail),
  });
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
  if (plugin.scope === 'synced') throw new ServiceError(409, SYNCED_TOGGLE_HINT);
  if (plugin.scope === 'standalone') throw new ServiceError(409, STANDALONE_TOGGLE_HINT[0]);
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
