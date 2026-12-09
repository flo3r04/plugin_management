import { test } from 'node:test';
import assert from 'node:assert/strict';
import { join } from 'node:path';
import { createFixture, writeFixture } from './helpers.js';
import { scanPlugin } from '../src/scanner.js';

test('플러그인의 모든 구성요소를 읽는다', () => {
  const fx = createFixture();
  try {
    const d = scanPlugin(fx.demoPath);
    assert.equal(d.missing, false);
    assert.equal(d.manifest.description, 'Demo plugin for tests');
    assert.deepEqual(d.agents, [{ name: 'planner', description: 'Plans features. Use PROACTIVELY.', model: 'opus', tools: 'Read, Grep' }]);
    assert.deepEqual(d.skills.map((s) => s.name), ['no-front', 'tdd']);
    assert.equal(d.skills[1].description, 'Write tests first, then code.');
    assert.equal(d.skills[0].description, '');
    assert.deepEqual(d.commands, [{ name: 'plan', description: 'Create a plan: step by step' }]);
    assert.deepEqual(d.hooks, [
      { event: 'PreToolUse', matcher: 'Bash', count: 2 },
      { event: 'Stop', matcher: '*', count: 1 },
    ]);
    assert.deepEqual(d.mcpServers, [{ name: 'devtools', command: 'npx -y devtools-mcp' }]);
  } finally {
    fx.cleanup();
  }
});

test('설치 경로가 없으면 missing 으로 표시한다', () => {
  const fx = createFixture();
  try {
    const d = scanPlugin(fx.offPath);
    assert.equal(d.missing, true);
    assert.deepEqual(d.agents, []);
    assert.deepEqual(d.manifest, {});
  } finally {
    fx.cleanup();
  }
});

test('매니페스트의 mcpServers 도 합친다', () => {
  const fx = createFixture();
  try {
    const d = scanPlugin(join(fx.demoPath), { manifestOverride: { mcpServers: { extra: { url: 'https://x' } } } });
    assert.deepEqual(d.mcpServers.map((m) => m.name), ['devtools', 'extra']);
    assert.equal(d.mcpServers[1].command, 'https://x');
  } finally {
    fx.cleanup();
  }
});

test('매니페스트가 지정한 스킬·명령어·에이전트 경로도 읽고, 폴더 밖 경로는 무시한다', () => {
  const fx = createFixture();
  try {
    writeFixture(join(fx.demoPath, '.claude', 'skills', 'design', 'SKILL.md'), '---\nname: design\ndescription: UI design\n---');
    writeFixture(join(fx.demoPath, 'single-skill', 'SKILL.md'), '---\nname: solo\ndescription: One skill dir\n---');
    writeFixture(join(fx.demoPath, 'extra', 'deploy.md'), '---\ndescription: Deploy it\n---');
    writeFixture(join(fx.demoPath, 'custom-agents', 'helper.md'), '---\nname: helper\ndescription: Helps\n---');
    writeFixture(join(fx.root, 'outside', 'evil', 'SKILL.md'), '---\nname: evil\n---');
    const d = scanPlugin(fx.demoPath, {
      manifestOverride: {
        skills: ['./.claude/skills/', './single-skill', '../../../../../outside/'],
        commands: './extra/deploy.md',
        agents: './custom-agents/',
      },
    });
    assert.deepEqual(d.skills.map((s) => s.name).sort(), ['design', 'no-front', 'solo', 'tdd']);
    assert.deepEqual(d.commands.map((c) => c.name).sort(), ['deploy', 'plan']);
    assert.deepEqual(d.agents.map((a) => a.name).sort(), ['helper', 'planner']);
  } finally {
    fx.cleanup();
  }
});

test('installPath 가 비어 있으면 missing', () => {
  assert.equal(scanPlugin('').missing, true);
  assert.equal(scanPlugin(undefined).missing, true);
});

test('.mcp.json 이 mcpServers 없이 서버를 바로 나열해도 읽는다', () => {
  const fx = createFixture();
  try {
    writeFixture(join(fx.demoPath, '.mcp.json'), { playwright: { command: 'npx', args: ['@playwright/mcp@latest'] }, note: 'not a server' });
    assert.deepEqual(scanPlugin(fx.demoPath).mcpServers, [{ name: 'playwright', command: 'npx @playwright/mcp@latest' }]);
  } finally {
    fx.cleanup();
  }
});
