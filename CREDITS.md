# POWER DIVIDE — 출처·라이선스 (Credits)

기준: Phase 10A (2026-12-09). 게임잼 제출·웹 배포 전 다시 확인한다.

## 코드·모델
- 게임 코드·절차적 로봇/환경 모델: 자체 제작(이 저장소).
- 혼합형 로봇 외장(`src/assets/models/*.glb`): 자체 제작. `blender/models/*.py` 스크립트로 Blender에서 생성, 원본 `blender/source/*.blend` 보존. 외부 메시·스캔·생성형 AI 메시·Meshy 크레딧 미사용.
- Blender(GPL): 제작 도구로만 사용. Blender로 만든 결과물(GLB)은 GPL 적용 대상이 아니다.

## 라이브러리
- three.js — MIT License (https://github.com/mrdoob/three.js)
- Vite, TypeScript — MIT / Apache-2.0 (개발 도구)

## 소리·음악
- 모든 효과음·환경음·음악: WebAudio 절차적 합성, 자체 제작(`src/core/audio.ts`, `music.ts`, `soundLoops.ts`). 외부 음원·샘플 미사용. 목록은 `SOUND_LIST.md`.

## 글꼴
- 시스템 글꼴만 사용(외부 웹폰트 미포함).
