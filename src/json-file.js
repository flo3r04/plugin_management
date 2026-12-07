import { readFileSync, existsSync } from 'node:fs';

/**
 * JSON 파일을 읽는다. 파일이 없으면 { exists: false }, 깨졌으면 error 를 채워 돌려준다.
 * @param {string} path
 * @returns {{ exists: boolean, data: unknown, error: string | null }}
 */
export function readJsonFile(path) {
  if (!existsSync(path)) return { exists: false, data: null, error: null };
  try {
    const text = readFileSync(path, 'utf8').replace(/^﻿/, '');
    return { exists: true, data: JSON.parse(text), error: null };
  } catch (err) {
    return { exists: true, data: null, error: err instanceof Error ? err.message : String(err) };
  }
}

export const isPlainObject = (value) => value !== null && typeof value === 'object' && !Array.isArray(value);
