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
