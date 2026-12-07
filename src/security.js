export const MAX_BODY_BYTES = 16 * 1024;

export const SECURITY_HEADERS = Object.freeze({
  'content-security-policy': "default-src 'self'; script-src 'self'; style-src 'self'; img-src 'self' data:; frame-ancestors 'none'; base-uri 'none'; form-action 'none'",
  'x-content-type-options': 'nosniff',
  'x-frame-options': 'DENY',
  'referrer-policy': 'no-referrer',
  'cache-control': 'no-store',
});

const allowedHosts = (port) => [`127.0.0.1:${port}`, `localhost:${port}`];

/**
 * DNS rebinding 을 막기 위해 Host 헤더가 로컬 주소인지 확인한다.
 * @param {string | undefined} host
 * @param {number} port
 */
export const isAllowedHost = (host, port) => allowedHosts(port).includes(String(host ?? '').toLowerCase());

/**
 * 상태를 바꾸는 요청은 같은 출처(로컬 UI)에서 온 것만 허용한다(CSRF 방지).
 * @param {string | undefined} origin
 * @param {number} port
 */
export const isAllowedOrigin = (origin, port) => allowedHosts(port).map((h) => `http://${h}`).includes(String(origin ?? '').toLowerCase());

/** @param {string | undefined} contentType */
export const isJsonContentType = (contentType) => /^application\/json(\s*;|$)/i.test(String(contentType ?? ''));
