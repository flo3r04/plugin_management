import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { join, dirname } from 'node:path';
import { listPlugins, getPluginDetail, searchComponents, togglePlugin, ServiceError } from './service.js';
import { SECURITY_HEADERS, MAX_BODY_BYTES, isAllowedHost, isAllowedOrigin, isJsonContentType } from './security.js';

const PUBLIC_DIR = join(dirname(fileURLToPath(import.meta.url)), '..', 'public');

/** 화이트리스트에 있는 정적 파일만 제공한다(경로 탐색 차단). */
const STATIC_FILES = new Map([
  ['/', ['index.html', 'text/html; charset=utf-8']],
  ['/index.html', ['index.html', 'text/html; charset=utf-8']],
  ['/app.js', ['app.js', 'text/javascript; charset=utf-8']],
  ['/style.css', ['style.css', 'text/css; charset=utf-8']],
]);

const DETAIL_ROUTE = /^\/api\/plugins\/([^/]+)$/;
const TOGGLE_ROUTE = /^\/api\/plugins\/([^/]+)\/toggle$/;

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

const handleToggle = async (req, res, rawId, port) => {
  if (!isAllowedOrigin(req.headers.origin, port)) return fail(res, 403, '허용되지 않은 출처의 요청입니다.');
  if (!isJsonContentType(req.headers['content-type'])) return fail(res, 415, 'Content-Type 은 application/json 이어야 합니다.');
  const text = await readBody(req);
  if (text === null) return fail(res, 413, '요청 본문이 너무 큽니다.');
  let body;
  try {
    body = JSON.parse(text);
  } catch {
    return fail(res, 400, 'JSON 형식이 올바르지 않습니다.');
  }
  const id = decodeId(rawId);
  if (id === null) return fail(res, 400, '플러그인 id 형식이 올바르지 않습니다.');
  return ok(res, togglePlugin(req.configDir, id, body?.enabled));
};

const handleGet = async (req, res, url) => {
  const { pathname } = url;
  if (pathname === '/api/plugins') return ok(res, listPlugins(req.configDir));
  if (pathname === '/api/search') return ok(res, searchComponents(req.configDir, url.searchParams.get('q')));
  const detail = DETAIL_ROUTE.exec(pathname);
  if (detail) {
    const id = decodeId(detail[1]);
    return id === null ? fail(res, 400, '플러그인 id 형식이 올바르지 않습니다.') : ok(res, getPluginDetail(req.configDir, id));
  }
  const file = STATIC_FILES.get(pathname);
  if (!file) return fail(res, 404, '찾을 수 없습니다.');
  return send(res, 200, await readFile(join(PUBLIC_DIR, file[0])), file[1]);
};

/**
 * 로컬 플러그인 관리 웹 서버를 만든다. listen 은 호출하는 쪽에서 한다.
 * @param {{ configDir: string }} options
 * @returns {import('node:http').Server}
 */
export function createAppServer({ configDir }) {
  const server = createServer(async (req, res) => {
    const { port } = server.address();
    try {
      if (!isAllowedHost(req.headers.host, port)) return fail(res, 403, '허용되지 않은 Host 입니다.');
      req.configDir = configDir;
      const url = new URL(req.url ?? '/', `http://${req.headers.host}`);
      const toggle = TOGGLE_ROUTE.exec(url.pathname);
      if (req.method === 'POST' && toggle) return await handleToggle(req, res, toggle[1], port);
      if (req.method === 'GET') return await handleGet(req, res, url);
      return fail(res, 405, '지원하지 않는 메서드입니다.');
    } catch (err) {
      if (err instanceof ServiceError) return fail(res, err.status, err.message);
      process.stderr.write(`[plugin-management] ${err instanceof Error ? err.stack : String(err)}\n`);
      return fail(res, 500, '서버 내부 오류가 발생했습니다.');
    }
  });
  return server;
}
