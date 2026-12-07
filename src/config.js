import { homedir } from 'node:os';
import { join } from 'node:path';

export const HOST = '127.0.0.1';
export const DEFAULT_PORT = 4317;

/**
 * Claude Code 설정 폴더 경로를 정한다. CLAUDE_CONFIG_DIR 이 있으면 우선한다.
 * @param {Record<string, string | undefined>} env
 * @param {string} home
 * @returns {string}
 */
export function resolveConfigDir(env = process.env, home = homedir()) {
  const custom = (env.CLAUDE_CONFIG_DIR ?? '').trim();
  return custom || join(home, '.claude');
}

/**
 * @param {string} configDir
 * @returns {{ installed: string, marketplaces: string, settings: string }}
 */
export function configPaths(configDir) {
  return {
    installed: join(configDir, 'plugins', 'installed_plugins.json'),
    marketplaces: join(configDir, 'plugins', 'known_marketplaces.json'),
    settings: join(configDir, 'settings.json'),
  };
}

/**
 * Claude Code 가 폴더(프로젝트)별 기록을 남기는 .claude.json 경로.
 * CLAUDE_CONFIG_DIR 이 있으면 그 안, 없으면 홈 폴더 바로 아래(~/.claude 폴더 옆)에 있다.
 * @param {Record<string, string | undefined>} env
 * @param {string} home
 * @returns {string}
 */
export function resolveClaudeJsonPath(env = process.env, home = homedir()) {
  const custom = (env.CLAUDE_CONFIG_DIR ?? '').trim();
  return join(custom || home, '.claude.json');
}

/**
 * 폴더의 Claude Code 설정 파일 경로. shared 는 팀과 공유(git), local 은 이 PC 전용.
 * @param {string} folder
 * @returns {{ shared: string, local: string }}
 */
export function projectSettingsPaths(folder) {
  return {
    shared: join(folder, '.claude', 'settings.json'),
    local: join(folder, '.claude', 'settings.local.json'),
  };
}
