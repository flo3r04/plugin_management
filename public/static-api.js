// 서버 없이 여는 "플러그인 관리.html" 용: 파일에 들어 있는 스냅샷으로 API 응답을 흉내 낸다.

export const STATIC_MODE_MESSAGE = '이 HTML 파일은 읽기 전용입니다. 켜기/끄기와 번역은 폴더의 "플러그인 관리 앱 실행.cmd" 를 더블클릭해 앱을 실행한 뒤 사용하세요.';

const SEARCH_FIELDS = [['agent', 'agents'], ['skill', 'skills'], ['command', 'commands'], ['mcp', 'mcpServers']];
const MAX_RESULTS = 200;

/** @returns {object | null} 페이지에 스냅샷 데이터가 있으면 그 객체 */
export function readSnapshot() {
  const node = document.getElementById('snapshot');
  if (!node) return null;
  try {
    return JSON.parse(node.textContent);
  } catch {
    return null;
  }
}

function searchSnapshot(snapshot, query) {
  const q = query.trim().toLowerCase();
  if (!q) return [];
  return Object.entries(snapshot.details).flatMap(([pluginId, d]) => SEARCH_FIELDS.flatMap(([kind, field]) => d[field]
    .map((item) => ({ item, text: item.description ?? item.command ?? '' }))
    .filter(({ item, text }) => `${item.name} ${text} ${item.summaryKo ?? ''} ${item.category}`.toLowerCase().includes(q))
    .map(({ item, text }) => ({
      pluginId, kind, name: item.name, description: text, summaryKo: item.summaryKo, category: item.category,
    })))).slice(0, MAX_RESULTS);
}

/**
 * 서버 api() 와 같은 모양의 함수를 만든다. 쓰기 요청은 안내 메시지와 함께 거절한다.
 * @param {object} snapshot
 * @returns {(path: string, options?: RequestInit) => Promise<any>}
 */
export function createStaticApi(snapshot) {
  return async (path, options = {}) => {
    if ((options.method ?? 'GET') !== 'GET') throw new Error(STATIC_MODE_MESSAGE);
    const url = new URL(path, 'http://snapshot.local');
    if (url.pathname === '/api/plugins') {
      const note = `이 화면은 ${new Date(snapshot.generatedAt).toLocaleString('ko-KR')} 기준 스냅샷입니다. ${STATIC_MODE_MESSAGE}`;
      return { ...snapshot.list, warnings: [note, ...snapshot.list.warnings] };
    }
    if (url.pathname === '/api/search') return searchSnapshot(snapshot, url.searchParams.get('q') ?? '');
    const projects = snapshot.projects ?? { folders: [], warnings: [], states: {} };
    if (url.pathname === '/api/projects') return { folders: projects.folders, warnings: projects.warnings };
    if (url.pathname === '/api/projects/plugins') {
      const key = url.searchParams.get('path') ?? '';
      if (!Object.hasOwn(projects.states, key)) throw new Error('스냅샷에 없는 폴더입니다.');
      return projects.states[key];
    }
    const match = url.pathname.match(/^\/api\/plugins\/([^/]+)(\/translate)?$/);
    const detail = match && snapshot.details[decodeURIComponent(match[1])];
    if (!detail) throw new Error('스냅샷에 없는 플러그인입니다.');
    return match[2] ? detail.translation.job : detail;
  };
}
