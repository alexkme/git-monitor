# Git Monitor — PoC 1 개발 계획

> 여러 프로젝트의 Git 상태(워크트리, 브랜치, 원격, 더티, 스태시, 태그, 커밋 그래프)를 한눈에 파악하는 **경량 읽기 전용 대시보드 + `gmon` CLI + MCP 서버 + AI 스킬**

- **프로젝트 경로:** `~/Projects/git-monitor`
- **핵심 원칙:** 경량 릴리즈(네이티브 바인딩 0개), 읽기 전용 모니터링(저장소 변경 액션 제외), Core 엔진 단일화

---

## 1. 기술 스택 및 아키텍처

```mermaid
flowchart TB
  CFG["공유 설정 (~/.config/git-monitor/config.json)"]
  CORE["packages/core<br/>폴더 스캔 · Git 분석 · 병렬 큐 · 그래프 데이터"]
  CLI["packages/cli (gmon)<br/>터미널 조회 · JSON 출력"]
  MCP["packages/mcp<br/>AI 에이전트용 읽기 전용 MCP 서버"]
  SKILL["skills/git-monitor<br/>AI 워크플로우 SKILL.md"]
  APP["apps/desktop (Electron + React)<br/>경량 대시보드 · 워크트리/브랜치 SVG 그래프"]

  CFG --> CORE
  CORE --> CLI
  CORE --> MCP
  CORE --> APP
  CLI -. 호출 .-> SKILL
  MCP -. 호출 .-> SKILL
```

### 경량 Electron & 읽기 전용 설계
- **모노레포:** `pnpm workspaces` + `TypeScript` + `zod` + `Vitest`
- **Git 분석:** 시스템 `git` 바이너리 직접 실행 (`execFile` + 동시성 제한 풀, `GIT_TERMINAL_PROMPT=0`)
  - 네이티브 C++ 모듈(`libgit2`, `better-sqlite3`)을 배제해 빌드 크기·OS 호환성 부담 제거
  - 사용자의 SSH/인증 설정과 최신 `git worktree` 스펙을 100% 그대로 활용
- **원격 상태 체크(2단계):**
  1. **기본값 (`ls-remote`):** `.git`을 전혀 수정하지 않고 원격 브랜치 최신 해시를 비교해 원격 변경/삭제(`gone`) 여부 감지
  2. **선택 옵션 (`fetch`):** 정확한 `behind` 커밋 수와 원격 커밋 그래프까지 확인하고 싶을 때만 `git fetch --all --prune --no-tags` 실행 (워킹트리 무변경)
- **비파괴적 이동 기능만 허용:** 저장소 상태를 변경하는 기능(체크아웃·푸시·풀·워크트리 생성/삭제)은 두지 않고 경로 복사, Finder, 에디터/터미널 열기만 제공
- **릴리즈 슬림화:** `Tailwind CSS` + 자체 경량 SVG 그래프, `electron-builder` `asar` 압축 및 불필요한 locale/소스맵 제외

---

## 2. GUI 화면 구성 설계

수십 개 프로젝트와 하위 워크트리를 한 화면에서 조망하고 상세 그래프로 내려다보는 **3단 마스터-디테일** 구조입니다.

```mermaid
flowchart TB
  TOP["상단 글로벌 요약 바<br/>전체 · Dirty · Unpushed · Behind · Stash 카운터 필터 | ⌘K 검색 | 새로고침 · 원격체크 · 설정"]
  subgraph BODY["메인 작업 영역"]
    direction LR
    LEFT["좌측 사이드바 (접기 가능)<br/>• 감시 루트 폴더 목록 (+추가)<br/>• 스마트 뷰 (주의 필요 / 멀티 워크트리 / 스태시 보유 / Clean)"]
    CENTER["중앙 프로젝트 목록<br/>• 테이블 뷰(기본) / 카드 뷰 전환<br/>• 프로젝트 행 펼침 → 하위 워크트리별 상태 즉시 확인<br/>• 정렬: 주의 필요순 / 최근 활동순 / 이름순"]
    RIGHT["우측 상세 인스펙터 (선택 시 열림)<br/>• [탭1] 워크트리·브랜치 SVG 그래프<br/>• [탭2] 워크트리 상세 목록<br/>• [탭3] 변경 파일 & 스태시 (읽기 전용)<br/>• [탭4] 브랜치 & 태그 목록"]
  end
  TOP --> BODY
```

| 영역 | 표시 정보 및 동작 |
| --- | --- |
| **상단 요약 바** | 상태별 카운트 배지(`Dirty`, `Unpushed`, `Behind/Remote`, `Stash`, `Conflict`) 클릭으로 즉시 필터링. `⌘K` 통합 검색(프로젝트명·브랜치·워크트리 경로·태그). 로컬 새로고침 / 원격 체크 버튼 및 마지막 스캔 시각 표시. |
| **좌측 사이드바** | 감시 폴더 추가/삭제 및 폴더별 저장소 수 표시(클릭 시 필터링). 스마트 뷰(주의 필요, 멀티 워크트리, 스태시 보유, Clean) 빠른 전환. |
| **중앙 프로젝트 목록** | 프로젝트명 · 현재 브랜치 · 워크트리(개수+상태 점) · 더티(`M/A/D/?`) · 원격(`↑ahead / ↓behind / 원격변경`) · 스태시 수 · 마지막 태그(`v1.2.0 +3`) · 최근 커밋 시각. 멀티 워크트리 프로젝트는 행 펼침으로 하위 워크트리 상태 즉시 확인. |
| **우측 인스펙터 — 그래프 탭** | 최근 커밋(기본 30~50개)을 경량 커스텀 SVG DAG로 표시. 커밋 노드마다 로컬/원격 브랜치·워크트리 배지(폴더명+더티 점)·태그 배지 표시. "활성 워크트리 브랜치만 보기 / 전체 보기" 토글 지원. |
| **우측 인스펙터 — 나머지 탭** | 워크트리 목록(`locked`/`prunable` 경고, Finder/터미널/에디터 열기), 변경 파일 & 스태시 목록(읽기 전용), 전체 브랜치(`upstream`/`gone`) & 최근 태그 이력. |
| **설정 & 메뉴바 트레이** | 감시 폴더·탐색 깊이·제외 패턴, 원격 조회 모드(`ls-remote` vs `fetch`), 외부 에디터/터미널 지정, MCP 설정 JSON 원클릭 복사. 메뉴바 트레이(선택)로 전체 요약 상시 표시. |

---

## 3. CLI (`gmon`) · MCP · AI 스킬 구성

### `gmon` CLI (`packages/cli`)
- `gmon roots add|remove|list` — 감시 루트 폴더 관리
- `gmon status [--dirty] [--unpushed] [--behind] [--worktrees] [--json]` — 전체 현황 요약
- `gmon inspect <repo> [--json]` — 단일 프로젝트 워크트리·브랜치·스태시·태그 상세
- `gmon graph <repo>` — 터미널용 브랜치·워크트리 그래프 요약
- `gmon remote-check [--fetch]` — 원격 상태 비교

### MCP 서버 (`packages/mcp`, `stdio`)
- 읽기 전용 도구: `list_watched_roots`, `scan_repositories`, `get_repository_detail`, `get_worktree_summary`, `get_branch_graph`, `check_remote_status`, `find_attention_needed`

### AI 스킬 (`skills/git-monitor/SKILL.md`)
- 에이전트가 MCP 또는 `gmon --json`을 통해 전체 프로젝트 브리핑, 미커밋·미푸시 점검, 방치된 워크트리·스태시 리포트를 일관되게 생성하도록 지침 제공

---

## 4. 디렉터리 구조

```text
~/Projects/git-monitor/
├── plans/
│   └── poc-1.md
├── packages/
│   ├── core/          # 설정, .git 재귀 스캔, 워크트리 그룹핑, 병렬 Git 분석, 그래프 빌더
│   ├── cli/           # gmon CLI
│   └── mcp/           # 읽기 전용 MCP 서버 (stdio)
├── apps/
│   └── desktop/       # 경량 Electron + React + Tailwind 대시보드
└── skills/
    └── git-monitor/   # AI 스킬 (SKILL.md)
```

---

## 5. 단계별 실행 계획

- [x] **Phase 1 — 기반 & Core 엔진 (`packages/core`)**
  - `pnpm` 모노레포 초기화 (`TypeScript`, `zod`, `Vitest`)
  - 설정 관리(`~/.config/git-monitor/config.json`)
  - `.git` 재귀 탐색 및 메인 저장소-워크트리 자동 그룹핑
  - 병렬 Git 상태 수집기(더티·브랜치·원격·워크트리·스태시·태그)
  - 원격 체크(`ls-remote` 기본 + `fetch` 옵션) 및 커밋/워크트리 DAG 그래프 빌더
  - 실제 임시 Git 저장소(멀티 워크트리·스태시·태그·원격 포함) 기반 자동화 테스트
- [x] **Phase 2 — `gmon` CLI (`packages/cli`)**
  - 커맨드 구현, 터미널 표/그래프 포맷 + `--json`, 로컬 `gmon` 실행 확인
- [x] **Phase 3 — MCP 서버 & AI 스킬 (`packages/mcp`, `skills/git-monitor`)**
  - 읽기 전용 MCP 도구 구현 및 프로토콜 테스트, `SKILL.md` 작성
- [x] **Phase 4 — Electron 대시보드 (`apps/desktop`)**
  - 3단 마스터-디테일 UI, 경량 SVG 워크트리/브랜치 그래프, `.git` 실시간 감시(`chokidar`), 설정 및 MCP 복사
- [x] **Phase 5 — 경량 패키징 & 검증**
  - `electron-builder` 슬림 패키징(macOS), 메뉴바 트레이(선택), 실제 프로젝트 대상 성능·번들 크기 점검
