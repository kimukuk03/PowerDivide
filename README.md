# POWER DIVIDE (가제)

OpenGame Game Jam #1 출품용 3D 쿼터뷰 액션 서바이벌 게임 — **Phase 6.2: Movement Recovery & Physical Armor Salvage** (`main` = 항상 최신 통합 개발 버전)

폐기장의 약한 로봇이 되어 다른 로봇의 배터리를 흡수하고, 그들의 팔과 하체를 뜯어 자신의 몸에 이식하며 성장합니다.
강한 파츠일수록 강하지만 배터리를 더 빨리 소모합니다. 로봇들은 배터리로 살아가며 서로 싸우고, 쓰러진 로봇은 잔해로 남습니다.

- 기술 스택: Three.js · TypeScript · Vite (물리 엔진 미사용 — 단순 원/AABB 충돌)
- 플랫폼: PC 웹 브라우저 (정적 호스팅 가능)
- 게임 내 UI: 한국어 (`src/i18n/` 문자열 표, 영어는 추후 `en.ts` 추가) / 개발 문서: 한국어

## 최신 버전 플레이 (평소)

```powershell
git pull
npm.cmd run dev    # → http://localhost:5173   (package.json이 바뀐 경우에만 먼저 npm.cmd install)
```

시작 화면에서 **게임 시작(Enter)** = 실제 게임(폐기장 → 산업 구역 → 상층 구역 → 중앙 발전 시설), **개발 테스트 맵(T)** = 파츠 보관소가 있는 기존 테스트 맵입니다. 주소에 `?mode=test`를 붙여도 테스트 맵 버튼이 기본이 됩니다.

화면 우측 하단과 시작 화면에 `Phase 6.2 · Development Build · <커밋>`이 표시됩니다(`*` = 커밋되지 않은 변경 포함, 개발 서버 시작 시점 기준).
외형·애니메이션 검수 페이지: 개발 서버 실행 후 http://localhost:5173/art-preview.html — 실제 게임 로봇 리그로 역할 머리, 무기 조합, 장갑 vs 골격, 손상 단계 0~4, 하층/상층 라인업, 조명 비교(기존/Phase 6/좌우), 게임 화면 크기 미리보기(35°·45°·52°·65°), 애니메이션 클립(재생·일시정지·반복·속도)을 봅니다. 프리셋은 `?preset=stages` 형식으로도 열 수 있습니다. Phase 5 초안 페이지는 `art-preview.html?view=phase5`. (아트 규격·Meshy 준비 문서: `ART_GUIDE.md`)

**Phase 6.2 검수 자료**: `npm.cmd run review:62` → `review-out/phase6.2/`(장갑판 지속·회수 순서·장갑이 남은 잔해·회수 장갑 외형·바퀴 선회 프레임·이동 속도 비교 차트, `perf.json`, `README_REVIEW.md`)와 `review-out/PowerDivide_Phase6.2_Review.zip`. 이동 실측은 `npm.cmd run measure:move`(현재 코드) / `npm.cmd run measure:move -- --ref=phase6-backup`(이전 버전, 임시 worktree).

**Phase 7 캠페인**: 시작 화면의 캠페인 = 빈민가(시작) → 산업 구역 → 상층 도시 → 중앙 정련 성역(Phase 8부터는 최종 보스 처치 = 임시 클리어). 주민·정비공·시민은 먼저 공격하지 않으며, 불량배는 경고(위협 자세·붉은 바닥 고리) 후 공격합니다(물러나면 경고 해제). 바닥 장갑판의 바닥 빛: 민트 = 빈자리에 맞음, 호박색 = 교체하면 더 좋음, 회색 = 소용 없음. 검수 자료: `npm.cmd run review:7` → `review-out/phase7/`, `review-out/PowerDivide_Phase7_Review.zip`. 캠페인 길·출구 도달 검사: `npm.cmd run check:campaign`.

**Phase 8 (보스전·전투 심화)**: 진행 = 빈민가 → 산업 → **중간 보스 숙청대장**(산업 구역 관문 아레나, 처치 전 상층 관문 닫힘) → 상층 → **근위대 3기**(성역 관문) → **최종 보스 군주**(성역, 등장 연출 후 전투) → 임시 클리어. 중앙 제어 장치는 더 이상 게임을 끝내지 않습니다. 보스 구역에 들어서면 체크포인트가 저장되고, 쓰러지면 Enter/Space로 보스 체크포인트에서 다시 시작합니다(장비·장갑·배터리 복원, 보스 초기화, 복제 없음). 화면 위 보스 바에 이름·체력·장갑·상태·위험 기술이 나옵니다. 기본 HUD는 간단해졌고 상세 정보는 **F1**. 자동 테스트: `npm.cmd run smoke:p8`(20항목). 검수 자료: `npm.cmd run review:8` → `review-out/phase8/`, `review-out/PowerDivide_Phase8_Review.zip`.

**Phase 9 (외형 개편·컷씬)**: 새 캠페인을 시작하면 **1인칭 오프닝 컷씬**(약 58초, 대사 없음)이 나오고 한 팔 시작 상태로 게임이 이어집니다(같은 브라우저 세션에서 다시 시작하면 생략). 산업 구역 아레나 첫 진입 시 **숙청대장 재등장**(약 5초), 성역 중앙 홀 진입 시 **군주 등장**(약 12초), 군주 처치 후 **엔딩**(약 57초) → 클리어 화면. 컷씬은 **Space / Enter / Esc를 길게(0.7초) 눌러 건너뛰기** — 건너뛰어도 장비·진행 상태는 같습니다. 보스 체크포인트에서 다시 시작하면 컷씬은 다시 나오지 않습니다. 일반 로봇·보스 외형을 개편했고(최종 외형 아님), 계층별 코어 보호판은 실제 장갑판이라 부서지면 코어가 드러납니다. 자동 테스트: `npm.cmd run smoke:p9`(컷씬 흐름 10항목). 검수 자료: `npm.cmd run review:9` → `review-out/phase9/`(이미지·컷씬 영상 MP4·프레임 시트, 연속 프레임은 `review-out/phase9/cine/`), `review-out/PowerDivide_Phase9_Review.zip`. 영상 생성에는 ffmpeg가 필요하며 없으면 프레임만 남습니다. 미구현: 코어 피격 특수 효과, 컷씬 배경 음악(효과음만), 영어 UI(Phase 10).

**자동 테스트 (Phase 6.2)**: `npm.cmd run smoke`(핵심 경로), `npm.cmd run smoke:armor`(장갑 회수 13항목), `npm.cmd run smoke:p7`(Phase 7: NPC 역할·적대, 연쇄 회수, 파츠 장갑 상속, NPC 판 회수 15항목). 모든 브라우저 테스트는 헤드리스 Chrome을 **GPU 하드웨어 가속으로 먼저** 띄우고(`npm.cmd run check:gpu`로 렌더러 확인), GPU를 못 쓰면 SwiftShader(소프트웨어)로 대체하며 결과에 그 사실을 표시합니다. 테스트는 자기 전용 Vite 서버(빈 포트)와 브라우저를 띄우고 끝나면(실패·중단 포함) 자기가 띄운 프로세스와 임시 프로필만 정리합니다. 이미 켜 둔 서버를 쓰려면 `PD_URL=http://localhost:5173/`을 지정하세요(그 서버는 종료하지 않음).

**개발 서버 중복 실행 오류**: `npm.cmd run dev` 시 "Found another Vite dev process … (PID n)"가 나오면, 그 PID가 정말 이 프로젝트의 남은 Vite인지 확인한 뒤(`Get-Process -Id n | Select-Object Path, StartTime`) 그 프로세스만 종료하세요(`Stop-Process -Id n`). 모든 node 프로세스를 한꺼번에 끄거나 `--bypass-lock`을 쓰지 마세요.

**GPU 렌더링 확인**: 평소 Chrome에서는 `chrome://gpu`의 WebGL 항목이 "Hardware accelerated"인지 확인합니다. 게임 우측 하단의 fps는 실제 브라우저 기준입니다.

**검수 이미지 일괄 생성 (Phase 6.1)**: `npm.cmd run review:art` → `review-out/phase6.1/`에 실제 게임 리그로 렌더링한 PNG 11장과 `README_REVIEW.md`, 그리고 `review-out/PowerDivide_Phase6.1_Review.zip`이 생깁니다(헤드리스 Chrome 사용, Phase 6 비교용으로 `phase6-backup` 태그를 임시 worktree로 띄움, 몇 분 소요).

Phase 백업은 Git 태그(`phase1-backup` ~ `phase6.1-backup`)로 보관합니다. 예전 상태 확인: `git checkout phase5-backup` (돌아오기: `git checkout main`).

**Phase 10A (혼합형 제작 방식·환경·사운드·최적화)**: 대표 로봇(하층·상층 경비·숙청대장·군주)의 외장을 **Blender 스크립트 → GLB**로 만들어 기존 골격·장갑·파츠 시스템에 붙였습니다(`MODEL_PIPELINE.md`). 이전 Phase 9 모델로 보려면 주소 뒤에 `?art=p9`(특정 모델만: `?art=upper,sovereign`). 빈민가·산업·상층·성역 환경 보강, 무기·신체·지역 환경음과 보스·오프닝·엔딩 음악(전부 WebAudio 절차적 합성, `SOUND_LIST.md`), **P = 일시 정지·음량 설정**. 첫 클릭/키 입력 후 소리가 납니다(브라우저 자동 재생 정책). 검수 자료: `npm.cmd run review:10a` → `review-out/phase10a/`, `review-out/PowerDivide_Phase10A_Review.zip`. 성능 측정: `npm.cmd run perf:10a`.

### 모델 생성 (Blender, 선택 사항)
게임 실행에는 Blender가 필요 없습니다(GLB가 저장소에 포함). 모델을 고치거나 다시 만들 때만 필요합니다.
- 공식 무료 Blender(blender.org) 설치. 기본 경로 `C:\Program Files\Blender Foundation\Blender 5.3\blender.exe`, 다른 경로면 환경변수 `BLENDER`로 지정.
- 생성: `npm.cmd run art:build` (전체) 또는 `node blender/build.mjs upper_guard` (하나). 스크립트 `blender/models/<키트>.py` → `src/assets/models/<키트>.glb`(게임), `blender/source/<키트>.blend`(직접 수정 가능한 원본), `blender/preview/<키트>_*.png`(미리보기).
- 확인: `npm.cmd run check:hybrid`(키트별 크기·삼각형·메시 수), 검수 페이지 `art-preview.html?preset=p10-cmp-warden`(Phase 9와 나란히 비교).
- 적용·복귀: `src/config/art.ts`의 `ART.hybrid` 스위치 또는 `?art=` 주소 옵션. GLB가 없거나 로딩에 실패하면 자동으로 Phase 9 절차적 모델을 씁니다.

## 실행 방법

```powershell
npm install        # 최초 1회
npm run dev        # 개발 서버 → http://localhost:5173
npm run build      # 타입 검사 + 프로덕션 빌드 → dist/ (주소에 ?debug 를 붙이면 디버그 모드 사용 가능)
npm run build:submit  # 제출용 빌드 → dist/ (디버그 모드 코드가 빠짐)
npm run preview    # 빌드 결과 미리보기
```

PowerShell 실행 정책 때문에 `npm`이 막히면 `npm.cmd run dev`처럼 `npm.cmd`를 사용하세요.
`dist/` 폴더는 상대 경로(`base: './'`)로 빌드되므로 itch.io 등 정적 호스팅에 그대로 올릴 수 있습니다.

## 조작법

| 입력 | 동작 |
| --- | --- |
| WASD | 화면 기준 이동 |
| 마우스 커서 | 조준 (이동 방향과 독립) |
| 좌클릭 / 우클릭 | 왼팔 / 오른팔 사용 (누르고 있으면 연속 공격 · 레이저 조사 · 방패 들기) |
| Shift (누르고 있기) | **오버드라이브** — 이동·공격·작업 속도 증가, 배터리 소모 수 배, 코어 열이 차면 강제 냉각, 무적 없음 (하체별 효과는 다름) |
| Q | 견인 작살 발사 (보조 슬롯에 작살이 있을 때) |
| (자동) | 배터리가 남은 잔해 근처에 서면 배터리 자동 흡수 (최대치까지) |
| E (짧게) | **가장 가까운 대상 하나**(Phase 7: 마우스가 가리키는 쪽 우선 — 판과 잔해가 겹치면 원하는 쪽을 가리키세요) — 바닥 장갑판 → 한 장 주워 몸의 빈자리에 장착(빈자리가 없으면 E 한 번 더 = 교체) / 로봇 잔해 → 살펴보기(실제 파츠 썸네일·현재 장착 비교, 이식 또는 떼어내기, 코어 교체, 잔해에 실제로 남은 장갑 **모듈** 하나씩 떼기 — 맞지 않는 판은 잔해 옆에 내려놓음) / 바닥 파츠 → 이식 슬롯 선택 / 철판 → 들 팔 선택. 하단 안내에 지금 대상과 결과가 표시됩니다 |
| E (길게) | **대상이 바닥 장갑판이면 연쇄 회수**(Phase 7): 4m 안의 빈자리에 맞는 판을 하나씩 계속 붙임 — 교체 없음, E를 놓으면 멈춤. **대상이 잔해면** 그 잔해의 고철로 용접 수리 — 골격(50% 미만이면 먼저)과 **이미 붙어 있는** 장갑판의 내구도만 복원. 고철로 장갑판이 새로 생기지는 않습니다(판은 바닥·잔해에서 실제로 회수). 움직이면 중단 |
| 1 ~ 5 | 메뉴 항목 선택 |
| X | 비상 분리 메뉴 → 번호 선택 즉시 파츠가 튕겨 나감 (이식 중에도 다른 슬롯 가능) / 들고 있는 철판 버리기 |
| F1 | (Phase 8) 상세 정보 펼치기/접기 — 유지 전력·소모·가동 시간·코어 수치·무기 상세·조작 목록·FPS. 기본은 플레이 정보만 표시 |
| L | (개발 빌드만) NPC 상태 표시 전환 (근처만 → 전체 → 끄기) |
| V | (개발 빌드만) 카메라 구도 후보 전환 (선택값은 브라우저에 저장) |
| ESC | 이식/제거 취소, 메뉴 닫기 |
| 마우스 휠 | 카메라 확대/축소 |
| Space / Enter / Esc 길게 | (Phase 9) 컷씬 건너뛰기 (0.7초 유지, 오른쪽 아래 막대) |
| P | (Phase 10A) 일시 정지 + 사운드 설정(전체·효과음·음악 음량, 브라우저에 저장). P·ESC·버튼으로 재개. 타이틀 화면의 "사운드 설정" 버튼으로도 열 수 있음 |
| Enter | 시작 / 게임오버 후 재시작 (Phase 8: 보스 체크포인트가 있으면 Enter/Space = **보스 체크포인트에서 다시**, 버튼으로 처음부터 다시 시작도 가능) |

## 개발자 디버그 모드 (F2)

개발 서버(`npm.cmd run dev`)에서 **F2**로 디버그 패널을 엽니다(일반 빌드는 주소에 `?debug`, 제출용 빌드에는 포함되지 않음). 패널을 누르거나 입력해도 무기가 발사되지 않습니다.

- 상태: FPS, 내구도, 배터리, 유지 전력·실제 소모, 장착 파츠·하체, 애니메이션 상태, 장갑 손상 단계, 카메라, NPC·잔해 수, 지역
- **테스트 빌드 프리셋 (Phase 6.1)**: 시작 상태 / 근접 작살 / 기관총 포탑 바퀴 / 요새(방패·궤도) / 부유 레이저 — 버튼 하나로 장비·코어·장갑 비율을 바꿉니다. 파츠 장착 목록에 코어 슬롯이 추가되었습니다.
- **컷씬 (Phase 9, 캠페인)**: 오프닝 재생(시작 지점으로 이동), 중간 보스 등장 재생, 최종 보스 등장 재생(결전장 진입), 엔딩(최종 보스 즉시 처치 → 엔딩). 테스트 스크립트는 `g.debug.noCine`으로 컷씬을 건너뜁니다.
- **보스 (Phase 8, 캠페인)**: 중간 보스 입구로 이동, 최종 보스 입구로 이동(근위대 제거·관문 개방), 중간 보스 장갑 0%, 중간 보스·최종 보스 즉시 처치. 보스는 NPC 소환 목록에서 빠졌습니다(보스 진행기만 생성).
- 조작: 내구도·배터리 설정, 장갑 단계 비교(내구도 100/75/50/25/10%), 강제 손상 단계, 즉시 수리, 고철 +20, 배터리 무한, 무적, NPC AI 정지, 파츠 즉시 장착/바닥 생성, NPC 소환, 지역 이동(캠페인), 카메라 구도, 잔해 정보, 애니메이션 클립 강제 재생

## 폴더 구조

```
src/
  config/      모든 수치 데이터 (balance, parts, enemies, npc, level)
  core/        입력, 카메라(프리셋), 충돌(지형 종류), 효과음, 유틸
  robot/       모듈형 로봇 리그(rig.ts), 공통 계약(contract.ts), 파츠 모델 조립(partModels.ts), 하체 모델(legModels.ts), 장갑 손상(armorDamage.ts)
  robot/anim/  팔 관절 자세(armPose), 몸통·이식 자세(bodyPose), 정비 매니퓰레이터 IK, 검수용 애니메이션 클립(clips)
  robot/models/ 몸통·골격·장갑(body, bodyKit), 역할 머리(heads), 팔 골격(armFrame), 무기·공구(tools)
  debug/       개발자 디버그 플래그·패널(F2, 제출 빌드에서 제외)
  art/         검수 페이지(review/), Phase 5 초안(phase5/)
  game/        게임 루프, 플레이어, NPC(enemy.ts), 투사체, 픽업, 이펙트, 맵 생성, 지형
  game/combat.ts      공용 전투 대상(Combatant)·세력 규칙
  game/wreck.ts       로봇 잔해 (자원·파츠 소유권, 붕괴 연출, 정리)
  game/ecosystem.ts   테스트 맵 보충 (제한적 증원·보급 배터리)
  game/npc/           NPC 파츠 기반 공격·점수 계산
  game/locomotion.ts  하체별 이동 로직 (플레이어·NPC 공용)
  game/weapons/       무기 종류별 동작 모듈 (melee, projectile, laser, blaster, shield)
  i18n/        UI 문자열 표 (index.ts, ko.ts)
  ui/          DOM HUD, NPC 상태 라벨(npcLabels.ts)
GAME_DESIGN.md      전체 게임 기획
ROADMAP.md          진행 상태와 우선순위
DEVELOPMENT_LOG.md  개발 단계 및 변경 이력
```

## 수치 수정

밸런스 조정은 코드 로직을 건드리지 않고 `src/config/` 파일만 수정하면 됩니다.

- `balance.ts` — 배터리/내구도/고철/카메라, 잔해(`wreck`), 생태계 보충(`ecosystem`)
- `parts.ts` — 팔·보조·하체 파츠별 수치 (공격력, 속도, 사거리, 전력, 유지 전력, 이식/제거 시간, 하체 이동 특성)
- `enemies.ts` — 적 체력, 공격, 배터리 용량, 파츠 보존 확률
- `npc.ts` — NPC 생존 AI (배터리 소모 배율, 사냥·도주·회수·이식 조건, 교체 파츠용 공격 프로필)
- `damage.ts` — 장갑 손상 단계 경계, 부위별 탈락 단계, 파편 수명·상한
- `looks.ts` / `lighting.ts` — 역할별 외형(머리·체급·티어) / 조명 프리셋
- `level.ts` — 테스트 맵 배치, 세력, 생태계 테스트 구역, 사전 배치 잔해, 보급 지점

UI 문구는 `src/i18n/ko.ts`, 게임 버전 표시는 `src/version.ts`에서 수정합니다.
NPC 무리·잔해 수집형 수치는 `src/config/npc.ts`의 `pack`, `scavenger` 항목, 소리 감지 거리는 `balance.ts`의 `noise`입니다.

## 보안

클라이언트 코드에 API 키나 비밀 정보는 없습니다. Meshy API는 사용하지 않았습니다.
