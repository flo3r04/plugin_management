import { readdirSync, readFileSync, existsSync, statSync, lstatSync } from 'node:fs';
import { join, basename, extname, resolve, relative, isAbsolute } from 'node:path';
import { parseFrontmatter } from './frontmatter.js';
import { readJsonFile, isPlainObject } from './json-file.js';

const MAX_MD_BYTES = 256 * 1024;
const MAX_DIR_ENTRIES = 2000;

/** 심볼릭 링크는 플러그인 폴더 밖의 파일을 가리킬 수 있으므로 건너뛴다. */
const listDir = (dir) => {
  try {
    return readdirSync(dir, { withFileTypes: true })
      .filter((e) => !e.isSymbolicLink())
      .sort((a, b) => a.name.localeCompare(b.name))
      .slice(0, MAX_DIR_ENTRIES);
  } catch {
    return [];
  }
};

const readFrontmatter = (file) => {
  try {
    if (statSync(file).size > MAX_MD_BYTES) return {};
    return parseFrontmatter(readFileSync(file, 'utf8'));
  } catch {
    return {};
  }
};

const kindOf = (path) => {
  try {
    const st = lstatSync(path);
    if (st.isSymbolicLink()) return 'link';
    return st.isDirectory() ? 'dir' : 'file';
  } catch {
    return 'none';
  }
};

/** 매니페스트 경로(문자열 또는 배열)를 플러그인 폴더 안쪽 절대 경로로 바꾼다. 밖을 가리키면 버린다. */
const manifestPaths = (root, value) => (Array.isArray(value) ? value : [value])
  .filter((p) => typeof p === 'string' && p.trim())
  .map((p) => resolve(root, p))
  .filter((abs) => {
    const rel = relative(root, abs);
    return !rel.startsWith('..') && !isAbsolute(rel);
  });

/** 기본 폴더 + 매니페스트가 추가로 지정한 경로 */
const sourcesFor = (root, defaultDir, manifestValue) => [...new Set([join(root, defaultDir), ...manifestPaths(root, manifestValue)])];

/** 경로가 .md 파일이면 그 파일, 폴더면 안의 .md 파일들 */
const markdownFiles = (target) => {
  const kind = kindOf(target);
  if (kind === 'file') return extname(target) === '.md' ? [target] : [];
  if (kind !== 'dir') return [];
  return listDir(target).filter((e) => e.isFile() && extname(e.name) === '.md').map((e) => join(target, e.name));
};

/** 경로가 SKILL.md 를 가진 스킬 폴더면 그 폴더, 아니면 하위의 스킬 폴더들 */
const skillDirs = (target) => {
  if (kindOf(target) !== 'dir') return [];
  if (existsSync(join(target, 'SKILL.md'))) return [target];
  return listDir(target).filter((e) => e.isDirectory() && existsSync(join(target, e.name, 'SKILL.md'))).map((e) => join(target, e.name));
};

/** 같은 이름이 여러 경로에 있으면 처음 것만 남긴다. */
const uniqueByName = (items) => [...new Map(items.map((i) => [i.name, i])).values()];

const scanAgents = (root, manifest) => uniqueByName(sourcesFor(root, 'agents', manifest.agents)
  .flatMap(markdownFiles)
  .map((file) => {
    const fm = readFrontmatter(file);
    return {
      name: fm.name || basename(file, '.md'),
      description: fm.description ?? '',
      model: fm.model ?? '',
      tools: fm.tools ?? '',
    };
  }));

const scanSkills = (root, manifest) => uniqueByName(sourcesFor(root, 'skills', manifest.skills)
  .flatMap(skillDirs)
  .map((dir) => {
    const fm = readFrontmatter(join(dir, 'SKILL.md'));
    return { name: fm.name || basename(dir), description: fm.description ?? '' };
  }))
  .sort((a, b) => a.name.localeCompare(b.name));

const scanCommands = (root, manifest) => uniqueByName(sourcesFor(root, 'commands', manifest.commands)
  .flatMap(markdownFiles)
  .map((file) => ({ name: basename(file, '.md'), description: readFrontmatter(file).description ?? '' })));

const scanHooks = (root) => {
  const { data } = readJsonFile(join(root, 'hooks', 'hooks.json'));
  const events = isPlainObject(data?.hooks) ? data.hooks : {};
  return Object.entries(events).flatMap(([event, groups]) => (Array.isArray(groups) ? groups : [])
    .filter(isPlainObject)
    .map((group) => ({
      event,
      matcher: typeof group.matcher === 'string' && group.matcher ? group.matcher : '*',
      count: Array.isArray(group.hooks) ? group.hooks.length : 0,
    })));
};

const describeServer = (cfg) => {
  if (!isPlainObject(cfg)) return '';
  if (typeof cfg.url === 'string') return cfg.url;
  const args = Array.isArray(cfg.args) ? cfg.args.join(' ') : '';
  return [cfg.command ?? '', args].filter(Boolean).join(' ');
};

const isServerConfig = (cfg) => isPlainObject(cfg) && (typeof cfg.command === 'string' || typeof cfg.url === 'string');

/** .mcp.json 은 { mcpServers: {...} } 또는 서버를 바로 나열한 { 이름: {...} } 두 형식이 쓰인다. */
const mcpFromFile = (data) => {
  if (isPlainObject(data?.mcpServers)) return data.mcpServers;
  return isPlainObject(data) ? Object.fromEntries(Object.entries(data).filter(([, cfg]) => isServerConfig(cfg))) : {};
};

const scanMcp = (root, manifest) => {
  const merged = {
    ...mcpFromFile(readJsonFile(join(root, '.mcp.json')).data),
    ...(isPlainObject(manifest.mcpServers) ? manifest.mcpServers : {}),
  };
  return Object.entries(merged).map(([name, cfg]) => ({ name, command: describeServer(cfg) }));
};

/**
 * @typedef {object} PluginDetail
 * @property {boolean} missing  설치 폴더가 없으면 true
 * @property {Record<string, any>} manifest
 * @property {{name:string, description:string, model:string, tools:string}[]} agents
 * @property {{name:string, description:string}[]} skills
 * @property {{name:string, description:string}[]} commands
 * @property {{event:string, matcher:string, count:number}[]} hooks
 * @property {{name:string, command:string}[]} mcpServers
 */

/**
 * 플러그인 설치 폴더를 읽어 구성요소(에이전트·스킬·명령어·훅·MCP)를 정리한다.
 * @param {string | undefined} installPath
 * @param {{ manifestOverride?: Record<string, any> }} [options]
 * @returns {PluginDetail}
 */
export function scanPlugin(installPath, options = {}) {
  const empty = { missing: true, manifest: {}, agents: [], skills: [], commands: [], hooks: [], mcpServers: [] };
  if (!installPath || !existsSync(installPath)) return empty;

  const fileManifest = readJsonFile(join(installPath, '.claude-plugin', 'plugin.json')).data;
  const manifest = { ...(isPlainObject(fileManifest) ? fileManifest : {}), ...(options.manifestOverride ?? {}) };
  return {
    missing: false,
    manifest,
    agents: scanAgents(installPath, manifest),
    skills: scanSkills(installPath, manifest),
    commands: scanCommands(installPath, manifest),
    hooks: scanHooks(installPath),
    mcpServers: scanMcp(installPath, manifest),
  };
}
