# 플러그인 관리 (plugin_management)

내 컴퓨터에 설치된 **Claude Code 플러그인**을 한눈에 보고, 각 플러그인이 무엇을 할 수 있는지 확인하고, 켜고 끌 수 있는 로컬 웹앱입니다.

## 주요 기능

| 기능 | 설명 |
| --- | --- |
| 설치된 플러그인 목록 | `~/.claude/plugins/installed_plugins.json` 을 읽어 버전·범위·마켓플레이스·켜짐 여부 표시 |
| 역할 분석 | 플러그인 폴더의 에이전트·스킬·슬래시 명령어·훅·MCP 서버를 설명과 함께 정리 |
| 장점 요약 | 구성요소와 키워드를 바탕으로 이 플러그인을 쓰면 좋은 점을 한국어로 설명 |
| 켜기/끄기 | 스위치 하나로 `~/.claude/settings.json` 의 `enabledPlugins` 수정 (자동 백업) |
| 켜고 끄는 방법 안내 | 앱·터미널(`claude plugin enable/disable`)·`/plugin` 메뉴 방법 안내 |
| 전체 기능 검색 | 모든 플러그인의 기능을 이름·설명으로 검색 (예: `review`, `tdd`) |
| 옵션 확인 | 플러그인 사용자 옵션의 종류와 설정 여부 표시 (값은 보안상 숨김) |

## 실행 방법

Node.js 20 이상이 필요합니다. 외부 패키지를 설치할 필요가 없습니다.

```powershell
npm start
```

브라우저에서 `http://127.0.0.1:4317` 이 자동으로 열립니다. 브라우저를 열지 않으려면 `npm run serve` 를 쓰세요.

| 환경변수 | 기본값 | 설명 |
| --- | --- | --- |
| `PORT` | `4317` | 서버 포트 |
| `CLAUDE_CONFIG_DIR` | `~/.claude` | Claude Code 설정 폴더 |

> 켜기/끄기 변경 사항은 **Claude Code를 다시 시작하면** 반영됩니다.

## 안전장치

- `127.0.0.1` 에서만 열리며, Host 헤더 검사로 DNS 리바인딩 공격을 막습니다.
- 설정을 바꾸는 요청은 같은 출처(Origin)와 `application/json` 요청만 허용합니다.
- `settings.json` 은 바꾸기 직전에 다시 읽고, `settings.json.bak-*` 백업(최근 5개)을 만든 뒤 임시 파일 교체 방식으로 저장합니다. 파일이 깨져 있으면 덮어쓰지 않습니다.
- 플러그인이 제공하는 텍스트는 모두 `textContent` 로만 표시하고, CSP로 인라인 스크립트를 차단합니다.
- 플러그인 옵션 값(토큰 등)은 화면과 API에 노출하지 않습니다.

## 개발

```powershell
npm test
```

```powershell
npm run test:coverage
```

```
bin/start.js            실행 진입점
src/config.js           설정 폴더 경로
src/frontmatter.js      마크다운 프런트매터 파서
src/registry.js         설치 목록·설정·마켓플레이스 읽기
src/scanner.js          플러그인 구성요소 분석
src/benefits.js         장점·역할 요약 생성
src/settings-writer.js  enabledPlugins 안전 저장
src/service.js          목록·상세·검색·토글 비즈니스 로직
src/security.js         보안 헤더·Origin/Host 검사
src/server.js           HTTP 서버와 API 라우팅
public/                 한국어 UI (HTML/CSS/JS)
test/                   node:test 테스트
```

### API

| 메서드 | 경로 | 설명 |
| --- | --- | --- |
| GET | `/api/plugins` | 플러그인 요약 목록, 마켓플레이스, 경고 |
| GET | `/api/plugins/:id` | 상세(구성요소, 장점, 켜고 끄는 방법, 옵션) |
| GET | `/api/search?q=` | 전체 구성요소 검색 |
| POST | `/api/plugins/:id/toggle` | `{ "enabled": true \| false }` 로 켜기/끄기 |

응답 형식: `{ "success": boolean, "data": ..., "error": string | null }`

## 커밋 메시지 규칙

```
<type>: <한국어 설명>

<선택: 본문>
```

type: `feat`, `fix`, `refactor`, `docs`, `test`, `chore`, `perf`, `ci`
