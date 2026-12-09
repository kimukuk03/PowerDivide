# POWER DIVIDE — 혼합형 모델 제작 규격 (Phase 10A)

Blender(Python 스크립트)로 로봇의 **외장과 기계 부품**을 만들고, 기존 Three.js **골격·관절·애니메이션·게임 로직**에 GLB로 결합한다.
전신을 하나의 메시로 만들지 않는다. 부위(세그먼트)와 장갑판 단위로 나눈다.

## 1. 역할 분담

| 층 | 담당 |
|---|---|
| Three.js (`src/robot/rig.ts`, `anim/`) | 골격 노드, 관절 회전, 애니메이션, 소켓, 게임 로직 (변경 없음) |
| Blender (`blender/models/<kit>.py`) | 외장, 장갑판, 기계 부품의 형상·베벨·곡면·AO |
| GLB (`src/assets/models/<kit>.glb`) | 세그먼트별 메시 + 장갑 태그(extras) + 이름 있는 노드 |
| 하이브리드 모듈 (`src/robot/hybrid/models/<model>.ts`) | GLB 세그먼트를 리그 노드에 붙이고 `BodyBuild` / `ArmFrame` / `LegGeoKit` 반환 |
| 기존 파츠 시스템 (`armorDamage.ts` 등) | 장착·분리·파괴·회수·색상 계승·소유권 (변경 없음) |

## 2. 좌표·단위
- 1 unit = 1 m. 게임 좌표 +Y 위, +Z 로봇 정면, +X 로봇 왼쪽.
- Blender 스크립트는 항상 `G(x, y, z)`(게임 좌표 → Blender 좌표)로 위치를 지정한다. glTF 내보내기(+Y up)가 게임 좌표로 되돌린다.
- 리그 스케일(체급)은 `config/enemies.ts`의 `scale`이 적용되므로 모델은 기본 체급(일반 로봇 약 2.0 m)으로 만든다.

## 3. GLB 구조
- **세그먼트** = 최상위 Empty. 이름은 하이브리드 모듈이 정하며 원점은 붙을 리그 노드의 원점이다.

  | 세그먼트(예) | 붙는 리그 노드 | 원점 |
  |---|---|---|
  | `torso` | `spine` | 허리 관절 |
  | `head` | `head` | 목 관절(`SOCKET_LAYOUT.head`) |
  | `armU_L` / `armF_L` / `hand` | 팔 모델 루트 / `elbow` / `wrist` | 어깨 / 팔꿈치 / 손목 관절 |
  | `pelvis` / `thigh` / `shin` / `foot` | 다리 `pelvis` / `hip` / `knee` / `ankle` | 각 관절 중심 |

  좌우가 다른 부품은 `thigh_L` / `thigh_R` 같은 별도 세그먼트(**세그먼트 이름에 `.` 금지**: GLTFLoader가 노드 이름의 점을 제거한다. 태그 id·`pd_node`는 extras라 점 허용)를 쓰거나 좌측만 만들고 모듈에서 `scale.x = -1` 대신 **별도 세그먼트**를 쓴다(음수 스케일은 법선·그림자 문제).
- **장갑판**: 세그먼트의 자식 메시에 커스텀 속성 `pd_tag`(id), `pd_zone`, `pd_region`, `pd_order`. 오브젝트 원점 = 떨어질 때 회전 중심 / 용접 복귀 중심. 한 판 = 한 오브젝트(재질 여러 개 가능).
  - 기존 id를 유지한다: 코어 보호판 `guard.L` / `guard.R`(zone `chest`), 가슴 `chest.*`, 어깨 `shoulder.*`, 상완 `upperArm*`, 전완 `forearm*`, 골반 `pelvis.*`, 허벅지 / 정강이 / 발 등. 존 단계(`config/damage.ts`)와 모듈 그룹(`armorDamage.ts`)이 id·zone으로 동작한다.
- **골격(내부 프레임)**: 태그 없는 메시. 장갑이 모두 떨어져도 남는다(코어·배관·실린더·관절).
- **이름 있는 노드**: `pd_node` 속성의 Empty(또는 메시). 예: `eyes`(컷씬 미소), `core`(코어 위치), `muzzle`, 소켓 위치 확인용 앵커.
- **재질 이름 = 팔레트 키** (`armor`, `armor2`, `frame`, `inner`, `rod`, `trim`, `paint`, `eye`, `glow`, `lamp`, `rubber`, `rust`, `hazard`, `part`, `part2`, `accent`, `energy`, `gold`, `cloth`, `cloth2`, `core`). GLB 재질 색은 미리보기용이며 게임은 로봇마다 **자기 팔레트 재질**을 새로 쓴다(계층 마감·기증자 색 계승·공격 예고 틴트 유지, 다른 로봇으로 색이 번지지 않음). `core` = 몸체 코어 발광 재질(배터리 색).
- **정점색 `COLOR_0`** = Blender에서 베이크한 앰비언트 오클루전(0.42~1.0). 게임은 `Palette.getVC()`(정점색 곱) 재질로 그린다.

## 4. 제작 방법
- 형상: 프로파일 돌출(`extrude`), 매개변수 곡면 셸(`grid_surface`), 로프트(`loft`), 불리언 절단(`cut`), 베벨(`bevel`, harden normals), 서브디비전(`subsurf`), 대칭(`mirror_x`).
- 베벨과 AO가 기존 절차적 모델과의 핵심 차이다(모서리 하이라이트, 틈새 그늘, 매끈한 곡면).
- 정적인 부품은 세그먼트 안에서 재질별로 합친다(`join`): 골격 메시는 세그먼트당 재질 수만큼만 남긴다. 장갑판은 판 단위로 분리한다.
- 예산(체급 기본 기준): 일반 로봇 전신 1.2만~2.5만 삼각형, 보스 3만~6만. 세그먼트당 메시(재질) 수 최소화.

## 5. 빌드
```
node blender/build.mjs              # 전체 키트
node blender/build.mjs upper_guard  # 하나만
```
- 출력: `src/assets/models/<kit>.glb`(게임), `blender/source/<kit>.blend`(수정 가능한 원본), `blender/preview/<kit>_*.png`(정면·측면·후면·3/4·45° 미리보기).
- Blender 경로: 환경변수 `BLENDER` 또는 `C:/Program Files/Blender Foundation/Blender 5.3/blender.exe`. Blender는 공식 무료 프로그램(blender.org).
- 게임 확인: `node scripts/check-hybrid.mjs`(키트 로딩·세그먼트·태그 요약).

## 6. 전환 / 복귀
- `src/config/art.ts` `ART.hybrid.{lower, upper, purge, sovereign}`. URL `?art=p9` = 전부 Phase 9 절차적 모델, `?art=upper,sovereign` = 지정 모델만 하이브리드.
- 키트 로딩 실패·스위치 꺼짐 → 자동으로 Phase 9 절차적 모델(`buildProceduralBody`, 기존 팔·다리 빌더).
- 적용 범위(`hybrid/index.ts` `hybridOf`): purge / sovereign 보스, 상층 일반 몸체, 하층 일반 몸체(플레이어 포함). 팔·다리는 **파츠의 기증자 계층**을 따른다.

## 7. 성능 기록 항목
`scripts/check-hybrid.mjs`가 키트별 파일 크기, 노드·메시 수, 삼각형 수, 재질 수, 로딩 시간을 출력한다. 게임 FPS·드로우콜은 성능 측정 스크립트로 기록한다.
