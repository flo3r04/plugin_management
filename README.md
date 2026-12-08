# 플러그인 관리 (plugin_management)

내 컴퓨터에 설치된 **Claude Code 플러그인**을 한눈에 보고, 각 플러그인이 무엇을 할 수 있는지 확인하고, 켜고 끌 수 있는 로컬 웹앱입니다.

## 주요 기능

| 기능 | 설명 |
| --- | --- |
| 설치된 플러그인 목록 | `~/.claude/plugins/installed_plugins.json` 을 읽어 버전·범위·마켓플레이스·켜짐 여부 표시 |
| 개별 설치 스킬 | 플러그인 없이 `~/.claude/skills` 에 직접 넣은 스킬을 '개별 설치 스킬' 항목으로 표시 (켜짐/꺼짐 스위치 없음) |
| 계정 동기화 플러그인 | claude.ai 계정의 플러그인 디렉터리에서 동기화된 플러그인(`~/.claude/plugins/synced/`)도 함께 표시 |
| 폴더별 켜기/끄기 | 폴더를 지정해 연 세션에만 적용되는 플러그인 켜기/끄기 (폴더 없이 연 세션은 그대로) |
| 역할 분석 | 플러그인 폴더의 에이전트·스킬·슬래시 명령어·훅·MCP 서버를 설명과 함께 정리 |
| 장점 요약 | 구성요소와 키워드를 바탕으로 이 플러그인을 쓰면 좋은 점을 한국어로 설명 |
| 켜기/끄기 | 스위치 하나로 `~/.claude/settings.json` 의 `enabledPlugins` 수정 (자동 백업) |
| 켜고 끄는 방법 안내 | 앱·터미널(`claude plugin enable/disable`)·`/plugin` 메뉴 방법 안내 |
| 한국어 번역·요약 | 영어 기능 설명을 Claude가 쉬운 한국어 한 문장으로 요약 + 플러그인 전체 개요 (원문도 함께 보기) |
| 한국어 카테고리 | 번역 전에도 "코드 리뷰·테스트·보안…" 카테고리로 기능을 나눠 보기, 훅은 "언제 실행되는지" 한국어 설명 |
| 전체 기능 검색 | 모든 플러그인의 기능을 이름·설명·한국어 요약으로 검색 (예: `review`, `보안`) |
| 옵션 확인 | 플러그인 사용자 옵션의 종류와 설정 여부 표시 (값은 보안상 숨김) |

## 실행 방법

Node.js 20 이상이 필요합니다. 외부 패키지를 설치할 필요가 없습니다.

### 가장 쉬운 방법 (더블클릭)

| 파일 | 하는 일 |
| --- | --- |
| `플러그인 관리 앱 실행.cmd` | 앱을 켜고 브라우저를 엽니다. 켜기/끄기·번역까지 모든 기능 사용 가능. 이미 켜져 있으면 브라우저만 엽니다. |
| `플러그인 관리.html` | 서버 없이 바로 열리는 **읽기 전용** 화면(목록·한국어 요약·장점·켜고 끄는 법). 앱을 실행하거나, 켜기/끄기·번역이 끝날 때마다 자동으로 최신화됩니다. `npm run export` 로 직접 만들 수도 있습니다. |

> `플러그인 관리.html` 에는 내 PC의 설치 경로가 들어가므로 git 에는 올리지 않습니다(.gitignore).

### 터미널에서

```powershell
npm start
```

브라우저에서 `http://127.0.0.1:4317` 이 자동으로 열립니다. 브라우저를 열지 않으려면 `npm run serve` 를 쓰세요.

| 환경변수 | 기본값 | 설명 |
| --- | --- | --- |
| `PORT` | `4317` | 서버 포트 |
| `CLAUDE_CONFIG_DIR` | `~/.claude` | Claude Code 설정 폴더 |

> 켜기/끄기 변경 사항은 **Claude Code를 다시 시작하면** 반영됩니다.

> PowerShell에서 `npm` 실행이 막혀 있으면(실행 정책 오류) `npm.cmd start` 또는 `node bin/start.js --open` 을 쓰세요.

### 폴더별 켜기/끄기

왼쪽 **폴더별 켜기/끄기** 목록에는 Claude Code 에서 폴더를 지정해 세션을 연 적이 있는 폴더(`~/.claude.json` 의 `projects`)가 나옵니다.
폴더를 고르면 플러그인마다 **기본값 따름 / 켜기 / 끄기** 를 정할 수 있습니다.

| 세션 종류 | 적용되는 설정 |
| --- | --- |
| 폴더를 지정해 연 세션 | 폴더 개별 설정(`<폴더>/.claude/settings.local.json`) > 팀 공유 설정(`<폴더>/.claude/settings.json`) > 사용자 전체 설정 |
| 폴더 없이 연 세션 | 사용자 전체 설정(`~/.claude/settings.json`, 플러그인 화면의 켜짐/꺼짐 스위치)만 |

- 이 앱은 `<폴더>/.claude/settings.local.json` 의 `enabledPlugins` 만 바꿉니다. 사용자 전체 설정과 팀 공유 설정은 건드리지 않습니다.
- **기본값 따름** 은 그 폴더의 개별 값을 지워 상위 설정을 따르게 합니다.
- 바꾸기 전 백업은 사용자 프로젝트가 아닌 앱의 `data/backups/folders/` 에 남습니다(실수로 커밋되지 않도록).
- 목록에 없는 폴더에는 쓰지 않습니다. 새 폴더는 그 폴더에서 Claude Code 를 한 번 열면 목록에 생깁니다.
- "임시" 표시는 Claude 앱이 폴더 없이 연 세션용으로 만든 작업 폴더입니다.
- 변경 사항은 그 폴더에서 Claude Code 를 **새로 시작하면** 반영됩니다.
- 계정 동기화 플러그인은 앱이 직접 켜고 끄지 않습니다. Claude Code 의 `/plugin` 메뉴나 Claude 앱 설정을 쓰세요.

### 한국어 번역·요약

"기능 (한국어 요약)" 탭에서 **한국어로 번역·요약하기** 를 누르면 이 PC에 설치된 Claude Code(`claude` CLI, Haiku 모델)로
기능 설명을 묶음 단위로 번역합니다. 별도 API 키는 필요 없고 Claude 사용량이 조금 차감됩니다.

- 결과는 `data/translations/` 에 저장되어 다음부터 바로 보이고, 플러그인 버전이 바뀌면 다시 번역합니다.
- 중간에 실패하거나 일부가 빠지면 **남은 N개 이어서 번역하기** 로 나머지만 번역합니다.
- 번역용 claude 실행은 도구·MCP·프로젝트 설정을 모두 끈 상태로 돌아가며, 결과는 길이·카테고리를 검사한 뒤 텍스트로만 표시합니다.
- `claude` 가 PATH 에 없으면 `CLAUDE_CLI_PATH` 환경변수로 실행 파일 위치를 지정하세요.

## 안전장치

- `127.0.0.1` 에서만 열리며, Host 헤더 검사로 DNS 리바인딩 공격을 막습니다.
- 설정을 바꾸는 요청은 같은 출처(Origin)와 `application/json` 요청만 허용합니다.
- `settings.json` 은 바꾸기 직전에 다시 읽고, `settings.json.bak-*` 백업(최근 5개)을 만든 뒤 임시 파일 교체 방식으로 저장합니다. 파일이 깨져 있으면 덮어쓰지 않습니다.
- 플러그인이 제공하는 텍스트는 모두 `textContent` 로만 표시하고, CSP로 인라인 스크립트를 차단합니다.
- 플러그인 옵션 값(토큰 등)은 화면과 API에 노출하지 않습니다.
- `~/.claude.json` 에서는 폴더 경로(projects 의 키)만 읽고, 계정 정보 등 다른 값은 화면·API·HTML 파일에 넣지 않습니다.
- 폴더 설정은 `.claude.json` 에 기록된 폴더에만 쓰며, 경로는 요청 값이 아니라 목록 쪽 경로를 씁니다.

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
src/settings-writer.js  설정 파일 안전 저장(updateJsonFile)·enabledPlugins 수정
src/projects.js         폴더 목록·폴더별 플러그인 상태 계산·폴더 설정 저장
src/service.js          목록·상세·검색·토글·번역 시작 비즈니스 로직
src/categorize.js       한국어 카테고리·훅 이벤트 설명
src/translator.js       번역 프롬프트·응답 검증·claude CLI 실행
src/translation-store.js 번역 결과 저장/읽기
src/translation-jobs.js 백그라운드 번역 작업·진행률
src/snapshot.js         서버 없이 여는 단일 HTML(플러그인 관리.html) 생성
bin/export.js           플러그인 관리.html 만들기 (npm run export)
public/static-api.js    HTML 파일 모드에서 스냅샷으로 API 흉내
public/projects.js      폴더별 켜기/끄기 화면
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
| POST | `/api/plugins/:id/translate` | 한국어 번역·요약 시작 (202) |
| GET | `/api/plugins/:id/translate` | 번역 진행 상태 `{ status, done, total, error }` |
| GET | `/api/projects` | 폴더 목록 `{ folders: [{ path, name, temporary, hasLocalSettings }], warnings }` |
| GET | `/api/projects/plugins?path=` | 그 폴더에서 플러그인별 사용자·팀 공유·폴더 개별 값과 실제 적용값 |
| POST | `/api/projects/plugins` | `{ "path", "id", "state": "inherit" | "on" | "off" }` 로 폴더 개별 설정 변경 |

응답 형식: `{ "success": boolean, "data": ..., "error": string | null }`

## 커밋 메시지 규칙

```
<type>: <한국어 설명>

<선택: 본문>
```

type: `feat`, `fix`, `refactor`, `docs`, `test`, `chore`, `perf`, `ci`
