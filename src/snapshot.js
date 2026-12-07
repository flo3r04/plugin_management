import { readFileSync, writeFileSync, renameSync, mkdirSync, rmSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { join, dirname } from 'node:path';
import { listPlugins, getPluginDetail } from './service.js';
import { listFolders, getFolderPluginStates } from './projects.js';
import { resolveClaudeJsonPath } from './config.js';

const APP_DIR = join(dirname(fileURLToPath(import.meta.url)), '..');
const PUBLIC_DIR = join(APP_DIR, 'public');

/** 더블클릭으로 여는 스냅샷 HTML 파일의 기본 위치(앱 폴더) */
export const DEFAULT_SNAPSHOT_PATH = join(APP_DIR, '플러그인 관리.html');

/** 하나로 묶을 프런트엔드 모듈(의존 순서대로) */
const SCRIPT_ORDER = ['static-api.js', 'features.js', 'projects.js', 'app.js'];
/** HTML 파일이 너무 커지지 않도록 폴더별 상태는 이 개수까지만 담는다. */
const MAX_SNAPSHOT_FOLDERS = 50;

/** 폴더 목록과 폴더별 플러그인 상태(읽기 전용 표시용). 실패한 폴더는 빼고 넣는다. */
const buildFolderSnapshot = (ctx) => {
  const { folders, warnings } = listFolders(ctx);
  const included = folders.slice(0, MAX_SNAPSHOT_FOLDERS);
  const states = Object.fromEntries(included.flatMap((f) => {
    try {
      return [[f.path, getFolderPluginStates(ctx, f.path)]];
    } catch {
      return [];
    }
  }));
  const missing = folders.length - Object.keys(states).length;
  const notes = missing > 0 ? [`폴더 ${missing}개는 HTML 파일에 넣지 못했습니다. 앱을 실행하면 모두 볼 수 있습니다.`] : [];
  return { folders: included.filter((f) => Object.hasOwn(states, f.path)), warnings: [...warnings, ...notes], states };
};

/**
 * 현재 설치된 플러그인 정보를 통째로 모은다(서버 API 응답과 같은 모양).
 * @param {{ configDir: string, dataDir: string, claudeJsonPath?: string }} options
 */
export function buildSnapshot({ configDir, dataDir, claudeJsonPath = resolveClaudeJsonPath() }) {
  const list = listPlugins(configDir);
  const failed = [];
  // 플러그인 하나를 못 읽어도 나머지는 최신화되도록 플러그인별로 처리한다.
  const entries = list.plugins.flatMap((p) => {
    try {
      return [[p.id, getPluginDetail(configDir, p.id, { dataDir })]];
    } catch {
      failed.push(p.id);
      return [];
    }
  });
  const warnings = failed.length > 0 ? [...list.warnings, `다음 플러그인 정보를 읽지 못했습니다: ${failed.join(', ')}`] : list.warnings;
  return {
    generatedAt: new Date().toISOString(),
    list: { ...list, plugins: list.plugins.filter((p) => !failed.includes(p.id)), warnings },
    details: Object.fromEntries(entries),
    projects: buildFolderSnapshot({ configDir, claudeJsonPath }),
  };
}

/**
 * file:// 에서는 ES 모듈을 불러올 수 없으므로 public/*.js 를 import/export 없는 스크립트 하나로 묶는다.
 * @returns {string}
 */
export function bundleScripts() {
  const body = SCRIPT_ORDER.map((file) => readFileSync(join(PUBLIC_DIR, file), 'utf8')
    .replace(/^\s*import\s[^;]*;\s*$/gm, '')
    .replace(/^export\s+(?=(async\s+)?function|const|let|class)/gm, '')).join('\n');
  return `(() => {\n'use strict';\n${body}\n})();`;
}

const LINE_SEPARATOR = String.fromCharCode(0x2028);
const PARAGRAPH_SEPARATOR = String.fromCharCode(0x2029);

/** <script> 안에 넣어도 태그가 끝나지 않도록 JSON 을 이스케이프한다. */
const escapeJsonForHtml = (value) => JSON.stringify(value)
  .replace(/</g, '\\u003c')
  .replace(/>/g, '\\u003e')
  .replace(/&/g, '\\u0026')
  .replaceAll(LINE_SEPARATOR, '\\u2028')
  .replaceAll(PARAGRAPH_SEPARATOR, '\\u2029');

/** 스크립트 본문에 "</script" 가 있으면 태그가 끊기므로 막는다. */
const escapeScript = (code) => code.replace(/<\/script/gi, '<\\/script');

/**
 * CSS·스크립트·데이터를 모두 품은 단일 HTML 문서를 만든다.
 * @param {ReturnType<typeof buildSnapshot>} snapshot
 * @param {{ template?: string }} [options] 테스트용 템플릿 교체
 * @returns {string}
 */
export function renderSnapshotHtml(snapshot, options = {}) {
  const template = options.template ?? readFileSync(join(PUBLIC_DIR, 'index.html'), 'utf8');
  const css = readFileSync(join(PUBLIC_DIR, 'style.css'), 'utf8');
  const inline = [
    `<script id="snapshot" type="application/json">${escapeJsonForHtml(snapshot)}</script>`,
    `<script>${escapeScript(bundleScripts())}</script>`,
  ].join('\n');
  // [찾을 패턴, 바꿀 내용]. 치환 문자열의 $ 패턴이 해석되지 않도록 함수 치환을 쓴다.
  const steps = [
    [/<link rel="stylesheet" href="\/style\.css">/, () => `<style>\n${css}\n</style>`],
    [/\s*<script type="module" src="\/app\.js"><\/script>/, () => ''],
    [/<\/body>/, () => `${inline}\n</body>`],
  ];
  return steps.reduce((html, [pattern, replacer]) => {
    // 하나라도 못 찾으면 file:// 에서 빈 화면이 되므로 조용히 넘어가지 않는다.
    if (!pattern.test(html)) throw new Error(`public/index.html 에서 ${pattern} 를 찾지 못해 HTML 파일을 만들 수 없습니다.`);
    return html.replace(pattern, replacer);
  }, template);
}

/**
 * 스냅샷 HTML 파일을 원자적으로 저장하고 경로를 돌려준다.
 * @param {{ configDir: string, dataDir: string, outPath?: string, claudeJsonPath?: string }} options
 * @returns {string}
 */
export function writeSnapshotFile({ configDir, dataDir, outPath = DEFAULT_SNAPSHOT_PATH, claudeJsonPath }) {
  const html = renderSnapshotHtml(buildSnapshot({ configDir, dataDir, claudeJsonPath }));
  mkdirSync(dirname(outPath), { recursive: true });
  const tmp = `${outPath}.${process.pid}.tmp`;
  writeFileSync(tmp, html, 'utf8');
  try {
    renameSync(tmp, outPath);
  } catch (err) {
    rmSync(tmp, { force: true }); // 브라우저가 파일을 잡고 있는 등으로 실패하면 임시 파일을 남기지 않는다.
    throw err;
  }
  return outPath;
}
