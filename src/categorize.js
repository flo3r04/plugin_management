/**
 * 번역 없이도 기능을 이해할 수 있도록, 이름·설명의 영어 키워드로 한국어 카테고리를 붙인다.
 * 위에서부터 먼저 맞는 규칙을 쓴다.
 */
const RULES = [
  ['보안', /secur|vulnerab|owasp|secret|hipaa|\bphi\b|complian|sanitiz/],
  ['코드 리뷰', /review|lint|code quality|simplif|refactor/],
  ['테스트', /\btests?\b|testing|tdd|e2e|playwright|coverage|\bqa\b|\beval/],
  ['빌드·오류 해결', /build|compil|\berrors?\b|debug|\bfix|resolv|troubleshoot/],
  ['계획·설계', /plan|architect|blueprint|\bspec\b|\bprd\b|decision|strategy/],
  ['문서', /\bdocs?\b|document|readme|codemap|comment|article/],
  ['Git·협업', /\bgit\b|github|commit|pull request|\bpr\b|merge|branch|\bissue|jira|\bepic/],
  ['배포·운영', /deploy|docker|kubernetes|k8s|terraform|\bci\b|pipeline|devops|monitor|pm2|network|infra/],
  ['데이터·DB', /database|\bdb\b|sql|postgres|mysql|redis|clickhouse|prisma|migration|\bjpa\b|\borm\b/],
  ['프런트엔드·UI', /react|vue|angular|frontend|front end|\bui\b|css|design system|accessib|a11y|swiftui|flutter|motion/],
  ['AI·에이전트', /agent|\bllm|prompt|\bmodel|\bai\b|\brag\b|\bmcp\b|claude|harness|instinct|skill|loop/],
  ['콘텐츠·마케팅', /market|\bseo\b|content|social|video|brand|email|investor|slides/],
  ['언어별 개발', /python|golang|\bgo\b|rust|kotlin|java|swift|c\+\+|\bcpp\b|csharp|\bphp\b|ruby|django|laravel|spring|dart|perl/],
];

export const CATEGORIES = Object.freeze([...RULES.map(([name]) => name), '기타']);

/**
 * @param {{ name?: string, description?: string }} item
 * @returns {string} CATEGORIES 중 하나
 */
export function categorize(item) {
  const text = `${item?.name ?? ''} ${item?.description ?? ''}`.toLowerCase().replace(/[-_]/g, ' ');
  const hit = RULES.find(([, pattern]) => pattern.test(text));
  return hit ? hit[0] : '기타';
}

const HOOK_EVENTS = {
  PreToolUse: 'Claude가 도구(파일 수정·명령 실행 등)를 실행하기 전에 검사',
  PostToolUse: 'Claude가 도구를 실행한 뒤 자동 처리(포맷·검사 등)',
  PostToolUseFailure: '도구 실행이 실패했을 때 자동 처리',
  UserPromptSubmit: '사용자가 메시지를 보낼 때 자동 처리',
  SessionStart: '세션이 시작될 때 자동 실행(맥락 불러오기 등)',
  SessionEnd: '세션이 끝날 때 자동 실행(정리·저장 등)',
  Stop: 'Claude가 응답을 마칠 때 자동 점검',
  SubagentStop: '서브에이전트가 작업을 마칠 때 자동 점검',
  PreCompact: '대화 내용을 압축하기 전에 자동 저장',
  Notification: '알림이 발생할 때 자동 처리',
};

/**
 * @param {string} event
 * @returns {string}
 */
export const describeHookEvent = (event) => HOOK_EVENTS[event] ?? event;
