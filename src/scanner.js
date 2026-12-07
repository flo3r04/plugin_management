import { readdirSync, readFileSync, existsSync, statSync } from 'node:fs';
import { join, basename, extname } from 'node:path';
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

const scanAgents = (root) => listDir(join(root, 'agents'))
  .filter((e) => e.isFile() && extname(e.name) === '.md')
  .map((e) => {
    const fm = readFrontmatter(join(root, 'agents', e.name));
    return {
      name: fm.name || basename(e.name, '.md'),
      description: fm.description ?? '',
      model: fm.model ?? '',
      tools: fm.tools ?? '',
    };
  });

const scanSkills = (root) => listDir(join(root, 'skills'))
  .filter((e) => e.isDirectory() && existsSync(join(root, 'skills', e.name, 'SKILL.md')))
  .map((e) => {
    const fm = readFrontmatter(join(root, 'skills', e.name, 'SKILL.md'));
    return { name: fm.name || e.name, description: fm.description ?? '' };
  });

const scanCommands = (root) => listDir(join(root, 'commands'))
  .filter((e) => e.isFile() && extname(e.name) === '.md')
  .map((e) => ({
    name: basename(e.name, '.md'),
    description: readFrontmatter(join(root, 'commands', e.name)).description ?? '',
  }));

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

const scanMcp = (root, manifest) => {
  const fromFile = readJsonFile(join(root, '.mcp.json')).data;
  const merged = {
    ...(isPlainObject(fromFile?.mcpServers) ? fromFile.mcpServers : {}),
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
    agents: scanAgents(installPath),
    skills: scanSkills(installPath),
    commands: scanCommands(installPath),
    hooks: scanHooks(installPath),
    mcpServers: scanMcp(installPath, manifest),
  };
}
