// Phase 5 campaign strings: region names (zone.<id>), objectives (objective.<id>) and floor labels
// of the campaign map. Owned by the campaign-map work. Merged into KO by ko.ts.

export const KO_CAMPAIGN: Record<string, string> = {
  // regions
  'zone.c_junk': '구역 1 · 폐기장',
  'zone.c_ind': '구역 2 · 산업 구역',
  'zone.c_upper': '구역 3 · 상층 구역',
  'zone.c_plant': '구역 4 · 중앙 발전 시설',
  // landmark floor labels
  'zone.c_startPlate': '버려진 철판 — E로 줍기',
  'zone.c_grave': '잔해 무덤',
  'zone.c_nest': '사수 둥지',
  'zone.c_pack': '약탈꾼 무리 출몰',
  'zone.c_alley': '고철 골목 (도보)',
  'zone.c_yard': '하역장',
  'zone.c_detour': '우회로 (도보)',
  'zone.c_walk': '끊어진 통로 (추진기)',
  'zone.c_heap': '고철 더미 지대 (궤도)',
  'zone.c_road': '직선 도로 (바퀴)',
  'zone.c_post': '검문소',
  'zone.c_street': '상층 구역 검문 거리',
  'zone.c_plaza': '중앙 광장',
  'zone.c_plantGate': '발전소 관문',
  'zone.c_arena': '발전기 홀 — 수호자',
  'zone.c_console': '중앙 제어 장치',
  // objectives
  'objective.c_junk': '폐기장을 벗어나 북쪽 관문으로 이동하라',
  'objective.c_ind': '산업 구역을 돌파해 상층 구역 관문으로 향하라',
  'objective.c_upper': '경비대를 뚫고 중앙 발전 시설로 진입하라',
  'objective.c_plant': '중앙 제어 장치에 도달하라 [E]',
};
