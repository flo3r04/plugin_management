/** 키워드 → 한국어 장점 문장 */
const KEYWORD_BENEFITS = [
  [['tdd', 'testing', 'test'], '테스트 주도 개발(TDD) 흐름을 안내해 버그를 미리 잡아 줍니다.'],
  [['security'], '보안 점검 도구로 비밀값 노출·취약점을 조기에 발견합니다.'],
  [['code-review', 'review'], '코드 리뷰를 자동화해 품질을 일정하게 유지합니다.'],
  [['workflow', 'automation'], '반복 작업을 워크플로로 묶어 시간을 절약합니다.'],
  [['best-practices', 'rules'], '검증된 모범 사례 규칙을 프로젝트에 바로 적용합니다.'],
  [['agents'], '여러 전문 에이전트에게 일을 나눠 맡겨 복잡한 작업을 병렬로 처리합니다.'],
  [['git', 'github'], 'Git/GitHub 작업(커밋·PR)을 더 빠르고 일관되게 처리합니다.'],
];

const sumHooks = (hooks) => hooks.reduce((total, h) => total + (h.count || 0), 0);

const componentBenefits = (detail) => {
  const hookCount = sumHooks(detail.hooks);
  const events = [...new Set(detail.hooks.map((h) => h.event))].join(', ');
  return [
    detail.agents.length > 0 && `전문 에이전트 ${detail.agents.length}개를 서브에이전트로 불러 계획·리뷰·디버깅 같은 일을 맡길 수 있습니다.`,
    detail.skills.length > 0 && `스킬 ${detail.skills.length}개가 상황에 맞는 작업 지침을 자동으로 불러와 Claude의 전문성을 넓혀 줍니다.`,
    detail.commands.length > 0 && `슬래시 명령어 ${detail.commands.length}개로 자주 쓰는 작업을 한 줄로 실행할 수 있습니다.`,
    hookCount > 0 && `자동화 훅 ${hookCount}개가 ${events} 시점에 검사·포맷·안전장치를 자동 실행합니다.`,
    detail.mcpServers.length > 0 && `MCP 서버 ${detail.mcpServers.length}개로 외부 도구·서비스와 연결됩니다.`,
  ].filter(Boolean);
};

/**
 * 구성요소와 매니페스트 키워드를 바탕으로 한국어 장점 목록을 만든다(순수 함수).
 * @param {import('./scanner.js').PluginDetail} detail
 * @returns {string[]}
 */
export function deriveBenefits(detail) {
  const keywords = (detail.manifest?.keywords ?? []).map((k) => String(k).toLowerCase());
  const fromKeywords = KEYWORD_BENEFITS
    .filter(([keys]) => keys.some((k) => keywords.includes(k)))
    .map(([, text]) => text);
  const hasOptions = Object.keys(detail.manifest?.userConfig ?? {}).length > 0;
  const benefits = [
    ...componentBenefits(detail),
    ...fromKeywords,
    ...(hasOptions ? ['사용자 옵션으로 동작 방식을 내 환경에 맞게 조정할 수 있습니다.'] : []),
  ];
  return benefits.length > 0 ? benefits : ['분석할 수 있는 구성요소를 찾지 못했습니다. 플러그인 폴더가 올바른지 확인하세요.'];
}

/**
 * @param {Pick<import('./scanner.js').PluginDetail, 'agents'|'skills'|'commands'|'hooks'|'mcpServers'>} detail
 * @returns {string}
 */
export function summarizeRole(detail) {
  const parts = [
    ['에이전트', detail.agents.length],
    ['스킬', detail.skills.length],
    ['명령어', detail.commands.length],
    ['훅', sumHooks(detail.hooks)],
    ['MCP', detail.mcpServers.length],
  ].filter(([, n]) => n > 0).map(([label, n]) => `${label} ${n}`);
  return parts.length > 0 ? parts.join(' · ') : '구성요소 없음';
}
