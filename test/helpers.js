import { mkdtempSync, mkdirSync, writeFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, dirname } from 'node:path';

export const writeFixture = (path, content) => {
  mkdirSync(dirname(path), { recursive: true });
  writeFileSync(path, typeof content === 'string' ? content : JSON.stringify(content, null, 2));
};

/**
 * 테스트용 가짜 ~/.claude 디렉터리를 만든다.
 * demo@market (켜짐, 모든 구성요소 보유), off@market (꺼짐, 매니페스트 없음)이 설치되어 있다.
 */
export function createFixture() {
  const root = mkdtempSync(join(tmpdir(), 'plugin-mgr-'));
  const demoPath = join(root, 'plugins', 'cache', 'market', 'demo', '1.0.0');
  const offPath = join(root, 'plugins', 'cache', 'market', 'off', '0.1.0');

  writeFixture(join(root, 'plugins', 'installed_plugins.json'), {
    version: 2,
    plugins: {
      'demo@market': [{ scope: 'user', installPath: demoPath, version: '1.0.0', installedAt: '2026-01-01T00:00:00.000Z', lastUpdated: '2026-01-02T00:00:00.000Z' }],
      'off@market': [{ scope: 'user', installPath: offPath, version: '0.1.0', installedAt: '2026-01-01T00:00:00.000Z' }],
    },
  });
  writeFixture(join(root, 'plugins', 'known_marketplaces.json'), {
    market: { source: { source: 'git', url: 'https://example.com/market.git' }, lastUpdated: '2026-01-01T00:00:00.000Z' },
  });
  writeFixture(join(root, 'settings.json'), {
    theme: 'dark',
    enabledPlugins: { 'demo@market': true, 'off@market': false },
    pluginConfigs: { 'demo@market': { options: { hooks_enabled: true, api_token: 'synthetic-value' } } },
  });

  writeFixture(join(demoPath, '.claude-plugin', 'plugin.json'), {
    name: 'demo',
    version: '1.0.0',
    description: 'Demo plugin for tests',
    author: { name: 'Tester' },
    homepage: 'https://example.com',
    license: 'MIT',
    keywords: ['tdd', 'security', 'code-review'],
    userConfig: { hooks_enabled: { type: 'boolean', title: 'Enable hooks', description: 'Run hooks', default: true } },
  });
  writeFixture(join(demoPath, 'agents', 'planner.md'), '---\r\nname: planner\r\ndescription: Plans features. Use PROACTIVELY.\r\nmodel: opus\r\ntools: Read, Grep\r\n---\r\n# Planner\r\n');
  writeFixture(join(demoPath, 'agents', 'README.txt'), 'not an agent');
  writeFixture(join(demoPath, 'skills', 'tdd', 'SKILL.md'), '---\nname: tdd\ndescription: >\n  Write tests first,\n  then code.\nmetadata:\n  origin: X\n---\nbody');
  writeFixture(join(demoPath, 'skills', 'no-front', 'SKILL.md'), '# No frontmatter here');
  writeFixture(join(demoPath, 'commands', 'plan.md'), '---\ndescription: "Create a plan: step by step"\n---\n# Plan');
  writeFixture(join(demoPath, 'hooks', 'hooks.json'), {
    hooks: {
      PreToolUse: [{ matcher: 'Bash', hooks: [{ type: 'command', command: 'echo a' }, { type: 'command', command: 'echo b' }] }],
      Stop: [{ hooks: [{ type: 'command', command: 'echo c' }] }],
    },
  });
  writeFixture(join(demoPath, '.mcp.json'), { mcpServers: { devtools: { command: 'npx', args: ['-y', 'devtools-mcp'] } } });

  return { root, demoPath, offPath, cleanup: () => rmSync(root, { recursive: true, force: true }) };
}
