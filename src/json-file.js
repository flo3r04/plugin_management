import { readFileSync, existsSync, statSync } from 'node:fs';

/** 플러그인이 비정상적으로 큰 JSON 을 넣어 서버를 멈추게 하지 못하도록 제한한다. */
export const MAX_JSON_BYTES = 2 * 1024 * 1024;

/**
 * JSON 파일을 읽는다. 파일이 없으면 { exists: false }, 깨졌거나 너무 크면 error 를 채워 돌려준다.
 * @param {string} path
 * @param {{ maxBytes?: number }} [options] 크기 한도(기본 2MB)
 * @returns {{ exists: boolean, data: unknown, error: string | null }}
 */
export function readJsonFile(path, { maxBytes = MAX_JSON_BYTES } = {}) {
  if (!existsSync(path)) return { exists: false, data: null, error: null };
  try {
    if (statSync(path).size > maxBytes) {
      return { exists: true, data: null, error: `파일이 너무 큽니다(최대 ${maxBytes / 1024 / 1024}MB).` };
    }
    const text = readFileSync(path, 'utf8').replace(/^﻿/, '');
    return { exists: true, data: JSON.parse(text), error: null };
  } catch (err) {
    return { exists: true, data: null, error: err instanceof Error ? err.message : String(err) };
  }
}

export const isPlainObject = (value) => value !== null && typeof value === 'object' && !Array.isArray(value);
