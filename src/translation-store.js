import { mkdirSync, writeFileSync, renameSync } from 'node:fs';
import { join } from 'node:path';
import { readJsonFile, isPlainObject } from './json-file.js';
import { PLUGIN_ID_PATTERN } from './registry.js';

/**
 * @typedef {object} Translation
 * @property {string} pluginId
 * @property {string} version
 * @property {string} generatedAt ISO 8601
 * @property {string[]} overview
 * @property {Record<string, {summary: string, category: string | null}>} items  key = "<kind>:<name>"
 */

// encodeURIComponent 는 "@" 를 "%40" 으로 바꿔 id 끼리 파일 이름이 겹치지 않게 한다.
const fileFor = (dataDir, id) => join(dataDir, 'translations', `${encodeURIComponent(id)}.json`);

/**
 * 저장된 번역을 읽는다. 플러그인 버전이 바뀌었으면 다시 번역하도록 null 을 돌려준다.
 * @param {string} dataDir
 * @param {string} id
 * @param {string} version
 * @returns {Translation | null}
 */
export function loadTranslation(dataDir, id, version) {
  if (!PLUGIN_ID_PATTERN.test(id)) return null;
  const { data } = readJsonFile(fileFor(dataDir, id));
  if (!isPlainObject(data) || data.version !== version || !isPlainObject(data.items)) return null;
  return {
    pluginId: id,
    version,
    generatedAt: typeof data.generatedAt === 'string' ? data.generatedAt : null,
    overview: Array.isArray(data.overview) ? data.overview.filter((s) => typeof s === 'string') : [],
    items: data.items,
  };
}

/**
 * @param {string} dataDir
 * @param {string} id
 * @param {string} version
 * @param {{ overview: string[], items: Translation['items'] }} data
 * @returns {Translation}
 */
export function saveTranslation(dataDir, id, version, data) {
  if (!PLUGIN_ID_PATTERN.test(id)) throw new Error(`올바르지 않은 플러그인 id 입니다: ${id}`);
  const record = { pluginId: id, version, generatedAt: new Date().toISOString(), overview: data.overview, items: data.items };
  const path = fileFor(dataDir, id);
  mkdirSync(join(dataDir, 'translations'), { recursive: true });
  const tmp = `${path}.${process.pid}.tmp`;
  writeFileSync(tmp, JSON.stringify(record, null, 2), 'utf8');
  renameSync(tmp, path);
  return record;
}
