import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { join, dirname } from 'node:path';
import {
  listPlugins, getPluginDetail, searchComponents, togglePlugin, startTranslation, ServiceError,
} from './service.js';
import { SECURITY_HEADERS, MAX_BODY_BYTES, isAllowedHost, isAllowedOrigin, isJsonContentType } from './security.js';
import { createTranslationManager } from './translation-jobs.js';
import { createClaudeRunner } from './translator.js';
import { listFolders, getFolderPluginStates, setFolderPluginState } from './projects.js';
import { resolveClaudeJsonPath } from './config.js';

const APP_DIR = join(dirname(fileURLToPath(import.meta.url)), '..');
const PUBLIC_DIR = join(APP_DIR, 'public');
export const DEFAULT_DATA_DIR = join(APP_DIR, 'data');

/** 화이트리스트에 있는 정적 파일만 제공한다(경로 탐색 차단). */
const STATIC_FILES = new Map([
  ['/', ['index.html', 'text/html; charset=utf-8']],
  ['/index.html', ['index.html', 'text/html; charset=utf-8']],
  ['/app.js', ['app.js', 'text/javascript; charset=utf-8']],
  ['/features.js', ['features.js', 'text/javascript; charset=utf-8']],
  ['/projects.js', ['projects.js', 'text/javascript; charset=utf-8']],
  ['/static-api.js', ['static-api.js', 'text/javascript; charset=utf-8']],
  ['/style.css', ['style.css', 'text/css; charset=utf-8']],
]);

const DETAIL_ROUTE = /^\/api\/plugins\/([^/]+)$/;
const TOGGLE_ROUTE = /^\/api\/plugins\/([^/]+)\/toggle$/;
const TRANSLATE_ROUTE = /^\/api\/plugins\/([^/]+)\/translate$/;
const FOLDERS_ROUTE = '/api/projects';
const FOLDER_PLUGINS_ROUTE = '/api/projects/plugins';

const send = (res, status, body, contentType) => {
  res.writeHead(status, { ...SECURITY_HEADERS, 'content-type': contentType });
  res.end(body);
};

const sendJson = (res, status, payload) => send(res, status, JSON.stringify(payload), 'application/json; charset=utf-8');
const ok = (res, data) => sendJson(res, 200, { success: true, data, error: null });
const fail = (res, status, error) => sendJson(res, status, { success: false, data: null, error });

const decodeId = (raw) => {
  try {
    return decodeURIComponent(raw);
  } catch {
    return null;
  }
};

/** 본문을 읽는다. 한도를 넘으면 더 읽지 않고 null 을 돌려준다. */
const readBody = (req) => new Promise((resolve, reject) => {
  if (Number(req.headers['content-length'] ?? 0) > MAX_BODY_BYTES) {
    req.resume();
    resolve(null);
    return;
  }
  const chunks = [];
  let size = 0;
  let settled = false;
  req.on('data', (chunk) => {
    size += chunk.length;
    if (size > MAX_BODY_BYTES && !settled) {
      settled = true;
      req.pause();
      resolve(null);
    } else if (!settled) {
      chunks.push(chunk);
    }
  });
  req.on('end', () => {
    if (!settled) resolve(Buffer.concat(chunks).toString('utf8'));
  });
  req.on('error', reject);
});

/**
 * 상태를 바꾸는 POST 요청의 공통 검사(Origin, Content-Type, 크기, JSON).
 * 실패하면 응답을 보내고 { error: true } 를 돌려준다.
 */
const readJsonRequest = async (req, res, port) => {
  const reject = (status, message) => {
    fail(res, status, message);
    return { error: true };
  };
  if (!isAllowedOrigin(req.headers.origin, port)) return reject(403, '허용되지 않은 출처의 요청입니다.');
  if (!isJsonContentType(req.headers['content-type'])) return reject(415, 'Content-Type 은 application/json 이어야 합니다.');
  const text = await readBody(req);
  if (text === null) return reject(413, '요청 본문이 너무 큽니다.');
  try {
    return { body: JSON.parse(text), error: false };
  } catch {
    return reject(400, 'JSON 형식이 올바르지 않습니다.');
  }
};

const ID_ERROR = '플러그인 id 형식이 올바르지 않습니다.';

const handlePost = async (ctx, req, res, url, port) => {
  if (url.pathname === FOLDER_PLUGINS_ROUTE) {
    const { body, error } = await readJsonRequest(req, res, port);
    if (error) return undefined;
    const result = setFolderPluginState(ctx, body?.path, body?.id, body?.state);
    ctx.notifyChange();
    return ok(res, result);
  }
  const toggle = TOGGLE_ROUTE.exec(url.pathname);
  const translate = TRANSLATE_ROUTE.exec(url.pathname);
  if (!toggle && !translate) return fail(res, 404, '찾을 수 없습니다.');
  const { body, error } = await readJsonRequest(req, res, port);
  if (error) return undefined;
  const id = decodeId((toggle ?? translate)[1]);
  if (id === null) return fail(res, 400, ID_ERROR);
  if (toggle) {
    const result = togglePlugin(ctx.configDir, id, body?.enabled);
    ctx.notifyChange();
    return ok(res, result);
  }
  return sendJson(res, 202, { success: true, data: startTranslation(ctx.configDir, id, ctx), error: null });
};

const handleGet = async (ctx, res, url) => {
  const { pathname } = url;
  if (pathname === '/api/plugins') return ok(res, listPlugins(ctx.configDir));
  if (pathname === FOLDERS_ROUTE) return ok(res, listFolders(ctx));
  if (pathname === FOLDER_PLUGINS_ROUTE) return ok(res, getFolderPluginStates(ctx, url.searchParams.get('path')));
  if (pathname === '/api/search') return ok(res, searchComponents(ctx.configDir, url.searchParams.get('q'), ctx));
  const translate = TRANSLATE_ROUTE.exec(pathname);
  if (translate) {
    const id = decodeId(translate[1]);
    return id === null ? fail(res, 400, ID_ERROR) : ok(res, ctx.jobs.getStatus(id));
  }
  const detail = DETAIL_ROUTE.exec(pathname);
  if (detail) {
    const id = decodeId(detail[1]);
    return id === null ? fail(res, 400, ID_ERROR) : ok(res, getPluginDetail(ctx.configDir, id, ctx));
  }
  const file = STATIC_FILES.get(pathname);
  if (!file) return fail(res, 404, '찾을 수 없습니다.');
  return send(res, 200, await readFile(join(PUBLIC_DIR, file[0])), file[1]);
};

/**
 * 로컬 플러그인 관리 웹 서버를 만든다. listen 은 호출하는 쪽에서 한다.
 * @param {{ configDir: string, dataDir?: string, runner?: (prompt: string) => Promise<string>, onChange?: () => void, claudeJsonPath?: string }} options
 *   dataDir: 번역 저장 폴더(기본: 앱 폴더/data), runner: 번역 실행기(기본: claude CLI),
 *   onChange: 켜기/끄기·번역 완료 후 호출(스냅샷 HTML 갱신용), claudeJsonPath: 폴더 목록을 읽을 .claude.json
 * @returns {import('node:http').Server}
 */
export function createAppServer({
  configDir, dataDir = DEFAULT_DATA_DIR, runner = createClaudeRunner(), onChange = () => {}, claudeJsonPath = resolveClaudeJsonPath(),
}) {
  // 후처리(onChange) 실패가 요청 처리를 망치지 않게 한다.
  const notifyChange = () => {
    try {
      onChange();
    } catch (err) {
      process.stderr.write(`[plugin-management] 변경 후처리 실패: ${err instanceof Error ? err.message : String(err)}\n`);
    }
  };
  const jobs = createTranslationManager({ dataDir, runner, onFinish: notifyChange });
  const ctx = Object.freeze({ configDir, dataDir, jobs, notifyChange, claudeJsonPath });
  const server = createServer(async (req, res) => {
    const { port } = server.address();
    try {
      if (!isAllowedHost(req.headers.host, port)) return fail(res, 403, '허용되지 않은 Host 입니다.');
      const url = new URL(req.url ?? '/', `http://${req.headers.host}`);
      if (req.method === 'POST') return await handlePost(ctx, req, res, url, port);
      if (req.method === 'GET') return await handleGet(ctx, res, url);
      return fail(res, 405, '지원하지 않는 메서드입니다.');
    } catch (err) {
      if (err instanceof ServiceError) return fail(res, err.status, err.message);
      process.stderr.write(`[plugin-management] ${err instanceof Error ? err.stack : String(err)}\n`);
      return fail(res, 500, '서버 내부 오류가 발생했습니다.');
    }
  });
  return server;
}
