// Phase 5 campaign strings: region names (zone.<id>), objectives (objective.<id>) and floor labels
// of the campaign map. Owned by the campaign-map work. Merged into KO by ko.ts.

export const KO_CAMPAIGN: Record<string, string> = {
  'zone.c_junk': '구역 1 · 폐기장',
  'zone.c_ind': '구역 2 · 산업 구역',
  'zone.c_upper': '구역 3 · 상층 구역',
  'zone.c_plant': '구역 4 · 중앙 발전 시설',
  'objective.c_junk': '폐기장을 벗어나 북쪽 산업 구역으로 이동하라',
  'objective.c_ind': '산업 구역을 돌파해 상층 구역 관문으로 향하라',
  'objective.c_upper': '경비대를 뚫고 중앙 발전 시설로 진입하라',
  'objective.c_plant': '중앙 제어 장치에 도달하라 [E]',
};
