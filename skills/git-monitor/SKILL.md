---
name: git-monitor
description: 여러 Git 프로젝트의 워크트리, 브랜치, 원격 상태, 더티(미커밋), 스태시, 마지막 태그, 커밋 그래프를 읽기 전용으로 일괄 조회하고 브리핑한다. "전체 프로젝트 깃 상태 봐줘", "미커밋/미푸시 정리 점검", "오래된 워크트리·스태시 찾아줘", "브랜치 그래프 요약해줘" 같은 요청에 사용한다.
---

# Git Monitor Skill

수십 개 프로젝트의 Git 형상 상태를 **읽기 전용(Read-Only)** 으로 빠르게 점검하고 요약하는 워크플로우입니다.

## 원칙

1. **읽기 전용 우선:** 저장소 상태를 변경하는 명령(`checkout`, `push`, `pull`, `reset`, `worktree remove` 등)을 임의로 실행하지 않습니다.
2. **원격 체크 기본값은 `ls-remote`:** `.git`을 건드리지 않고 원격 변경 여부만 확인합니다. 정확한 `behind` 수나 원격 그래프가 꼭 필요할 때만 `fetch` 옵션을 사용합니다.
3. **도구 우선순위:**
   - 1순위: `git-monitor` MCP 서버 도구 (`list_watched_roots`, `scan_repositories`, `get_repository_detail`, `get_worktree_summary`, `get_branch_graph`, `check_remote_status`, `find_attention_needed`)
   - 2순위(MCP 미연동 시): `gmon` CLI의 `--json` 출력 (`gmon status --json`, `gmon inspect <repo> --files --json`, `gmon graph <repo> --json`, `gmon remote-check --json`)

---

## 주요 워크플로우

### 1. 전체 프로젝트 상태 브리핑
사용자가 "내 프로젝트들 깃 상태 요약해줘", "지금 작업 중인 것들 정리해줘"라고 요청할 때:
1. `list_watched_roots`로 감시 폴더가 등록돼 있는지 확인합니다. 비어 있으면 감시할 폴더를 물어보거나, 사용자가 언급한 경로를 `rootPath`(또는 `gmon status --path <dir> --json`)로 즉시 스캔합니다.
2. `find_attention_needed`와 `scan_repositories`를 호출합니다.
3. 아래 순서로 간결하게 보고합니다:
   - **한 줄 요약:** 전체 저장소 수, 총 워크트리 수, 주의 필요(충돌/더티/미푸시/뒤처짐/스태시) 건수
   - **즉시 확인 필요(높은 우선순위):** 충돌(`conflicted`), 원격 삭제(`upstream-gone`), 깨진 워크트리(`worktree-prunable`)
   - **작업 진행 중:** 더티 파일이 있는 저장소·워크트리, 미푸시(`ahead`)·뒤처짐(`behind`) 브랜치
   - **정리 후보:** 스태시 보유 저장소, 오래된 멀티 워크트리

### 2. 퇴근 전 / 릴리즈 전 미커밋·미푸시 점검
1. `scan_repositories`에서 `dirtyOnly: true`와 `unpushedOnly: true`를 확인하거나, `find_attention_needed`의 `reasons: ["conflicted", "dirty", "unpushed"]`로 조회합니다.
2. 변경 파일 목록이 필요하면 해당 저장소에 대해 `get_repository_detail` (`includeFiles: true`)을 호출합니다.
3. 저장소별로 **브랜치 · 워크트리 경로 · staged/unstaged/untracked 건수 · ahead 커밋 수**를 표로 정리합니다.

### 3. 방치된 워크트리 & 스태시 위생 점검
1. `get_worktree_summary`로 전체 워크트리를 조회합니다.
2. `scan_repositories` (`stashedOnly: true`)로 스태시 목록과 작성 시점을 확인합니다.
3. 아래 항목을 분류해 정리 제안을 작성합니다(실제 삭제는 실행하지 않음):
   - `prunable` 또는 경로 유실(`missing`) 워크트리
   - `locked` 상태 워크트리
   - 메인 외 오래된 링크드 워크트리(최근 커밋 일자 기준)
   - 누적된 스태시 항목(브랜치명·메시지·경과 일수)

### 4. 단일 프로젝트 심층 분석 & 그래프 요약
1. `get_repository_detail` (`includeFiles: true`)과 `get_branch_graph` (`limit: 40`)를 함께 호출합니다.
2. 원격 최신화가 궁금한 경우 `check_remote_status` (`mode: "ls-remote"`)를 추가 호출합니다.
3. 보고 항목:
   - 현재 브랜치·마지막 태그(+태그 이후 커밋 수)·원격 동기화 상태
   - 연결된 모든 워크트리와 각각의 분기 위치·더티 여부
   - 브랜치 분기/병합 흐름 요약 및 원격 변경 감지 결과

---

## MCP 설정 예시

```json
{
  "mcpServers": {
    "git-monitor": {
      "command": "node",
      "args": ["/Users/alex/Projects/git-monitor/packages/mcp/dist/bin.js"]
    }
  }
}
```
