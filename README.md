# POWER DIVIDE (가제)

OpenGame Game Jam #1 출품용 3D 쿼터뷰 액션 서바이벌 게임 — **Phase 1: Core Gameplay Prototype**

폐기장의 약한 로봇이 되어 다른 로봇의 배터리를 흡수하고, 그들의 팔을 뜯어 자신의 몸에 이식하며 성장합니다.
강한 파츠일수록 강하지만 배터리를 더 빨리 소모합니다.

- 기술 스택: Three.js · TypeScript · Vite (물리 엔진 미사용 — 단순 원/AABB 충돌)
- 플랫폼: PC 웹 브라우저 (정적 호스팅 가능)
- 게임 내 UI: 영어 / 개발 문서: 한국어

## 실행 방법

```powershell
npm install        # 최초 1회
npm run dev        # 개발 서버 → http://localhost:5173
npm run build      # 타입 검사 + 프로덕션 빌드 → dist/
npm run preview    # 빌드 결과 미리보기
```

PowerShell 실행 정책 때문에 `npm`이 막히면 `npm.cmd run dev`처럼 `npm.cmd`를 사용하세요.
`dist/` 폴더는 상대 경로(`base: './'`)로 빌드되므로 itch.io 등 정적 호스팅에 그대로 올릴 수 있습니다.

## 조작법

| 입력 | 동작 |
| --- | --- |
| WASD | 화면 기준 이동 |
| 마우스 커서 | 조준 (이동 방향과 독립) |
| 좌클릭 / 우클릭 | 왼팔 / 오른팔 공격 (누르고 있으면 연속 공격) |
| Shift | 대시 (짧은 무적, 배터리 소모) |
| E | 바닥의 파츠와 상호작용 → 슬롯 선택 메뉴 |
| 1 / 2 / 3 | 메뉴에서 슬롯 선택 |
| X | 장착 파츠 제거 메뉴 |
| R | 강철로 내구도 수리 |
| ESC | 이식/제거 취소, 메뉴 닫기 |
| 마우스 휠 | 카메라 확대/축소 |
| Enter | 시작 / 게임오버 후 재시작 |

## 폴더 구조

```
src/
  config/      모든 수치 데이터 (balance, parts, enemies, level)
  core/        입력, 카메라, 충돌, 유틸
  robot/       모듈형 로봇 리그(rig.ts)와 파츠 임시 모델(partModels.ts)
  game/        게임 루프, 플레이어, 적, 투사체, 픽업, 이펙트, 맵 생성
  ui/          DOM HUD
GAME_DESIGN.md      전체 게임 기획
DEVELOPMENT_LOG.md  개발 단계 및 변경 이력
```

## 수치 수정

밸런스 조정은 코드 로직을 건드리지 않고 `src/config/` 파일만 수정하면 됩니다.

- `balance.ts` — 배터리/내구도/강철/이동/대시/카메라
- `parts.ts` — 파츠별 공격력, 속도, 사거리, 전력, 유지 전력, 이식/제거 시간
- `enemies.ts` — 적 체력, 공격, 드롭
- `level.ts` — 테스트 맵 배치

## 보안

클라이언트 코드에 API 키나 비밀 정보는 없습니다. Meshy API는 이번 Phase에서 사용하지 않습니다.
