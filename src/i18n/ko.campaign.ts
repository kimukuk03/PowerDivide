// Phase 5 campaign strings: region names (zone.<id>), objectives (objective.<id>) and floor labels
// of the campaign map. Owned by the campaign-map work. Merged into KO by ko.ts.
// Phase 7: region 1 = slum, region 4 = central refining sanctum; new landmark labels.

export const KO_CAMPAIGN: Record<string, string> = {
  // regions
  'zone.c_junk': '구역 1 · 빈민가',
  'zone.c_ind': '구역 2 · 산업 구역',
  'zone.c_upper': '구역 3 · 상층 도시',
  'zone.c_plant': '구역 4 · 중앙 정련 성역',
  // landmark floor labels — slum
  'zone.c_startPlate': '버려진 철판 — E로 줍기',
  'zone.c_purge': '숙청 흔적',
  'zone.c_outer': '외곽 고철장',
  'zone.c_living': '공동 수리소 · 충전소',
  'zone.c_market': '고철 시장',
  'zone.c_alley': '뒷골목 (패거리 구역)',
  'zone.c_yardOpen': '수거장',
  'zone.c_check': '검문소',
  // industrial
  'zone.c_yard': '하역장',
  'zone.c_detour': '우회로 (도보)',
  'zone.c_walk': '끊어진 통로 (추진기)',
  'zone.c_heap': '고철 더미 지대 (궤도)',
  'zone.c_road': '운송 도로 (바퀴)',
  'zone.c_post': '관문 앞 광장',
  // upper city
  'zone.c_street': '상층 도시 정문 거리',
  'zone.c_plaza': '중앙 광장',
  'zone.c_plantGate': '성역 정문',
  // sanctum
  'zone.c_royal': '친위대 회랑',
  'zone.c_arena': '정련로 대전 — 수호자',
  'zone.c_console': '정련 제단 (최종 결전장)',
  // legacy labels (Phase 5-6 layout; kept for older saves / tests)
  'zone.c_grave': '잔해 무덤',
  'zone.c_nest': '사수 둥지',
  'zone.c_pack': '약탈꾼 무리 출몰',
  // objectives
  'objective.c_junk': '빈민가를 지나 북쪽 검문소 너머 관문으로 향하라',
  'objective.c_ind': '산업 구역을 돌파해 상층 도시 관문으로 향하라',
  'objective.c_upper': '경비대를 뚫고 중앙 정련 성역으로 진입하라',
  'objective.c_plant': '중앙 제어 장치에 도달하라 [E]',
};
