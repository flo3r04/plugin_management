const KEY_LINE = /^([A-Za-z0-9_-]+):\s*(.*)$/;
const BLOCK_MARKERS = new Set(['>', '>-', '>+', '|', '|-', '|+']);

const unquote = (value) => {
  const v = value.trim();
  const quoted = v.length >= 2 && (v[0] === '"' || v[0] === "'") && v.at(-1) === v[0];
  return quoted ? v.slice(1, -1) : v;
};

const collectBlock = (lines, start) => {
  const block = [];
  let i = start;
  while (i < lines.length && (lines[i].startsWith(' ') || lines[i].startsWith('\t') || lines[i] === '')) {
    block.push(lines[i].trim());
    i += 1;
  }
  return { block, next: i };
};

/**
 * 마크다운 파일 상단의 YAML 프런트매터에서 최상위 문자열 키만 가볍게 읽는다.
 * 중첩 맵은 건너뛰며, 형식이 맞지 않으면 빈 객체를 돌려준다(예외 없음).
 * @param {string | undefined} text
 * @returns {Record<string, string>}
 */
export function parseFrontmatter(text) {
  if (typeof text !== 'string') return {};
  const lines = text.replace(/\r\n?/g, '\n').split('\n');
  if (lines[0]?.trim() !== '---') return {};
  const end = lines.findIndex((line, i) => i > 0 && line.trim() === '---');
  if (end === -1) return {};

  const body = lines.slice(1, end);
  const entries = [];
  let i = 0;
  while (i < body.length) {
    const match = KEY_LINE.exec(body[i]);
    if (!match) {
      i += 1;
      continue;
    }
    const [, key, rawValue] = match;
    const marker = rawValue.trim();
    if (BLOCK_MARKERS.has(marker) || marker === '') {
      const { block, next } = collectBlock(body, i + 1);
      const parts = block.filter((line) => line !== '');
      const isList = marker === '' && parts.length > 0 && parts.every((line) => line.startsWith('- '));
      const isNestedMap = marker === '' && !isList && parts.some((line) => KEY_LINE.test(line));
      if (isList) {
        entries.push([key, parts.map((line) => unquote(line.slice(2))).join(', ')]);
      } else if (!isNestedMap && parts.length > 0) {
        entries.push([key, marker.startsWith('|') ? parts.join('\n') : parts.join(' ')]);
      }
      i = next;
      continue;
    }
    entries.push([key, unquote(rawValue)]);
    i += 1;
  }
  return Object.fromEntries(entries);
}
