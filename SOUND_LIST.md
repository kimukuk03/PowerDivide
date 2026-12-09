# POWER DIVIDE — 사운드 목록 (Phase 10A)

모든 효과음·음악·환경음은 **이 프로젝트에서 직접 작성한 절차적 합성(WebAudio)** 이다. 외부 오디오 파일·샘플·라이선스 에셋은 **사용하지 않는다**.
출처/라이선스 = 전 항목 "원본 절차적 합성 (프로젝트 고유 코드)". 제3자 권리 없음, 웹 배포·대회 제출에 제약 없음.

- 효과음 프리셋: `src/core/audio.ts` (`PRESETS`) — 음성(voice) = 오실레이터 또는 노이즈 + (필터) + 감쇠 엔벌로프
- 음악·지역 환경음: `src/core/music.ts` (룩어헤드 시퀀서, 한 번에 음악 1개 + 환경음 1개)
- 이동 루프(바퀴·궤도·호버): `src/core/soundLoops.ts`
- 게임 상태 → 사운드 연결: `src/core/soundDirector.ts`, 설정/일시정지 UI: `src/ui/settings.ts`
- 검수용 오프라인 렌더: `node scripts/check-audio.mjs --wav` → `review-out/agentC/*.wav`

표기: sin/tri/sq/saw = 사인/삼각/사각/톱니파, noise = 백색 노이즈, LP/HP/BP = 저역/고역/대역 통과 필터, a→b = 주파수 글라이드.

## 1. 무기

| 이름 | 무엇 | 만드는 법 | 상태 |
|---|---|---|---|
| rivetShot | 리벳건 발사(가벼운 금속성 공압음) | noise 버스트 + sq 420→140 + tri 2.1k 금속 틱 | 기존 유지 |
| mgShot | 기관총(빠른 반복 기계음) | noise 크랙 + sq 260→120 + 22ms 뒤 HP 노이즈 "볼트 왕복" 틱 | 10A 보강 |
| cannonShot | 오토캐논(무거운 강한 폭발음) | noise 크랙 + saw 120→42 + sq 클랙 + **sin 68→30 서브 펀치** | 10A 보강 |
| shellBlast / plasmaBoom | 포탄·플라즈마 폭발 | 긴 noise + sin 서브 + saw 럼블 | 기존 유지 |
| hammerSwing | 해머 휘두름(무거운 바람) | BP 380 노이즈 스웰 + sin 95→62 | 10A 신규 |
| hammerHit | 해머 명중(거대한 금속 충격) | sin 78→28 서브 + LP 노이즈 크랙 + 비정수배 tri 312/527 금속 울림 + sq 클랭크 | 10A 신규 (플레이어·NPC 해머) |
| slamGround | 해머가 땅만 침 | sin 72→30 + LP 노이즈 + BP 자갈 | 10A 신규 |
| beamCharge | 빔 충전(상승) | sin 300→600 + LP saw, 충전량에 따라 피치 상승 반복 | 10A 신규 |
| beamRelease | 빔 방출(에너지 해방) | saw 2.2k→300 잽 + HP 노이즈 + sin 110→45 밀어내기 + tri 1.3k 잔향 | 10A 신규 |
| laser / sizzle | 빔 지속 험 / 표적 연소 | saw+sin 재발음 / 노이즈+saw | 기존 유지 |
| harpoon | 작살 발사 | 노이즈 + tri 900→300 + **BP saw 1.5k→650 케이블 풀림** | 10A 보강 |
| cableLink | 작살 박힘·케이블 팽팽 | BP 노이즈 틱 + tri 1.9k 울림 + LP saw 112→96 트왱 + tri 222 | 10A 신규 |
| reel | 감아 당기기 | saw 220→260 모터 + **HP 래칫 클릭** | 10A 보강 |
| block / shieldUp | 방패 막기(금속 블록) / 방패 전개 | 비정수배 tri+sq 클랭 + 노이즈 틱 / tri 상승 | 기존 유지 |
| overheat | 과열(사격 차단·배기·냉각 팬) | sq 200→80 릴레이 차단 + HP 배기 노이즈 + sin 1.2k→300 하강 + LP saw 95→38 팬 감속 | 10A 보강 |
| turret | 등 기관포 | 짧은 노이즈 + sq | 기존 유지 |

## 2. 몸체·피해·이동

| 이름 | 무엇 | 만드는 법 | 상태 |
|---|---|---|---|
| armorHit | 장갑 피격(밝은 금속 클랭크) | tri 1650→1250 + 노이즈 틱 | 기존 유지 (음높이 변주 추가) |
| frameHit | 맨 골격 피격(전기 지직 + 둔탁) | saw 2.6k→900 + 노이즈 + sin 160→70 | 기존 유지 |
| plateFall | 장갑판 떨어짐(금속 달그락) | 이탈 클랭크 후 0.28~0.47초에 tri/BP 노이즈 3~4회 튐 | 10A 신규 (리그 armorBreak) |
| heavyFall | 무거운 파츠 낙하 | sin 110→45 + LP 노이즈 + tri 620 울림 + 튀는 BP 노이즈 | 10A 신규 (파츠 착지) |
| plateFit | 장갑판 장착 | HP 래칫 클릭 3회 + sq 160→120 클램프 + tri 700 안착 | 10A 신규 |
| grab | 장갑판 줍기 | tri 260→180 + 노이즈 | 기존 유지 |
| weld | 용접·수리 | 노이즈 + sin 2.4k | 기존 유지 (리그 용접도 이 소리로) |
| servo | 관절 서보(이식 시작) | BP saw 380→520 + sin 760→1040 | 10A 신규 |
| stepLight / stepMid / stepHeavy | 발소리(무게 등급) | 가벼움: BP 노이즈 틱 / 중간: sin 130→70 + LP 노이즈 / 무거움: sin 80→36 + LP 노이즈 + tri 유압음 + HP 쉭 | 10A 신규 (질량 24 / 45 기준) |
| loop: wheeled | 바퀴 주행 루프 | saw 모터(45~120Hz, 속도 비례) → LP(속도에 따라 열림) + BP 노이즈 타이어 | 10A 신규 |
| loop: tracked | 궤도 주행 루프 | LP saw 엔진 + BP 노이즈를 사각 LFO(2.5~14.5Hz, 속도 비례)로 잘라 링크 소리 | 10A 신규 |
| loop: thruster | 호버 추진 루프 | BP 노이즈 제트(속도·오버드라이브로 밝아짐) + sin 터빈 휘슬, 정지 중에도 작게 | 10A 신규 |
| hit / heavyHit / crush / eject / explosion / boost / odStart / odEnd / install / pickup / absorb / alert / shot / plasmaShot | 기타 기존 효과 | (Phase 1~8 프리셋) | 기존 유지 |

## 3. 컷씬 월드 사운드 (Phase 9, 그대로 유지)

scrapCut, chirp, hammerImpact, metalCrush, oldGun, ricochet, truckEngine, coatRelease, energyCharge, wind, maintain, whoosh, thud, powerDown — 모두 원본 절차적 합성 (`audio.ts` Phase 9 섹션).

## 4. 지역 환경음 (효과음 볼륨에 포함)

| 이름 | 지역 | 만드는 법 |
|---|---|---|
| slum | 빈민가 (c_junk) | LP 노이즈 바람(LFO 0.07Hz로 필터 이동) + BP 돌풍층 + sin 55/82Hz 차가운 저음 · 무작위: 고철 삐걱(BP saw 글라이드), 먼 수리 망치질 2~4회, 고철 달그락 |
| industrial | 산업 지구 (c_ind) | LP saw 50Hz 기계 험 + sin 100Hz + 사각 LFO 7Hz로 자른 BP 노이즈 컨베이어 · 2초 주기: 프레스 쿵 → 공압 쉭 → 금속 클랭크, 8초마다 2차 기계, 가끔 증기 |
| upper | 상층 도시 (c_upper) | sin 110/220/330.6Hz 안정된 정밀 험 + 아주 약한 HP 공기 · 정확히 1초마다 틱, 8초마다 2음 차임, 가끔 먼 자기부상 휙 |
| sanctum | 성역·발전소 (c_plant) | sin 41.2/41.7Hz(맞놀이로 불안한 울림) + 61.8 + 123.6 + LP 노이즈 용광로(느린 LFO) · 12초마다 깊은 종(비정수배 배음), 정제 거품, 금속 신음 |

## 5. 음악 (음악 볼륨)

| 이름 | 언제 | 성격 / 만드는 법 |
|---|---|---|
| opening | 오프닝 컷씬 시작 → 해머 타격 순간 **하드 컷** | D장조 80BPM. 삼각파 패드(D–Bm–G–A) + 사인 베이스 + 8분음 뮤직박스 + "친구 모티프"(F#–A–B–A–F#–E–D–E–F#). 긴장·예고 없음 |
| ending | 엔딩 컷씬 ~ 클리어 화면 | 같은 모티프를 64BPM으로 느리고 따뜻하게: 넓은 톱니 패드(Gmaj7–A–D/F#–Bm7–G–Asus4–A7–D) + 하프 아르페지오 + 플루트 모티프와 응답 악구, 두 번째 순환에서 오프닝의 뮤직박스가 모티프를 다시 울림 |
| captain | 숙청대장 전투 (컷씬에서는 해머가 바닥을 찍는 순간 시작) | E 프리지안 138BPM. 킥 + 비정수배 모루 백비트 + 유압 하이햇 + 디튠 톱니 베이스 리프 + 4마디마다 파워 스탭·거대 프레스, 경보 혼 E→F |
| sovereign | 군주 전투 (컷씬에서는 자세를 잡는 순간 상승) | C 화성단음계 104BPM. 톱니 합창 패드(Cm–Ab–Fm–G) + 팀파니형 저음 + 2마디마다 종 + 좌우 교대 정밀 16분 아르페지오 + 시계 틱 + 후반부 장중한 리드(5도 오르간) |

## 6. 소음 방지 · 구조

- 소리별 동시 재생 수 제한(기본 5, 발소리 3~4, 빔 2~3) + 전체 40개 상한 → 대규모 전투에서 소리가 뭉개지지 않음.
- `playAt`: 청취자(플레이어/컷씬 초점)로부터 거리 감쇠(선형, NPC는 14~40m) + 좌우 팬. NPC 소리는 플레이어 소리와 별도 반복 제한.
- 음높이 변주: 소리별 ±2~10%(컷씬·연출 소리는 0).
- 마스터 리미터(DynamicsCompressor)로 클리핑 방지.
- 음악 컨트롤러 1개: `setTrack`/`setAmbience`는 같은 곡이면 아무 일도 하지 않고(멱등), 다르면 크로스페이드. 모든 루프 노드는 곡 객체가 소유하고 곡이 끝날 때 함께 정지 → 일시정지·체크포인트 재시작·재시작·컷씬 건너뛰기·게임 오버 후 중복 없음(`check-audio.mjs`로 확인).
- 일시정지([P]): 시뮬레이션 정지, 효과음·환경음·루프 0, 음악 30%로 낮춤. 탭이 숨겨지면 AudioContext 일시 중단.
- 볼륨: 전체 / 효과음(환경음 포함) / 음악 슬라이더, localStorage `pd.audio.v1`에 저장. 슬라이더 값² = 게인.
- 자동재생 정책: 첫 클릭/키 입력에서 AudioContext 생성(타이틀 화면부터 환경음).
