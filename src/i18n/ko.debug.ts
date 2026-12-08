/** Phase 6 developer debug panel strings (Agent D owns this file). Keys: 'debug.*'. */
export const KO_DEBUG: Record<string, string> = {
  'debug.title': '디버그 모드 (F2)',
  'debug.hint': 'F2로 열기/닫기. 패널 위 클릭·입력은 게임 조작(공격·숫자 단축키)으로 전달되지 않습니다.',
  'debug.close': '닫기',

  // status
  'debug.sec.status': '상태',
  'debug.st.fps': 'FPS',
  'debug.st.durability': '내구도',
  'debug.st.battery': '배터리',
  'debug.st.steel': '장갑',
  'debug.st.upkeep': '유지비 / 실소모',
  'debug.st.perSec': '{upkeep}/초 · 실제 {drain}/초',
  'debug.st.parts': '장착 파츠',
  'debug.st.held': '든 물건',
  'debug.st.legs': '하체 종류',
  'debug.st.action': '애니메이션 상태',
  'debug.st.clip': '강제 클립',
  'debug.st.armor': '장갑 단계',
  'debug.st.armorForced': '{stage} (강제)',
  'debug.st.camera': '카메라',
  'debug.st.npc': '활성 NPC',
  'debug.st.wrecks': '잔해',
  'debug.st.region': '지역',
  'debug.st.testMap': '테스트 맵 (지역 없음)',
  'debug.st.between': '지역 밖',
  'debug.st.dead': '사망',
  'debug.none': '없음',

  // resources
  'debug.sec.res': '내구도 · 배터리',
  'debug.res.setDur': '내구도 설정',
  'debug.res.setBat': '배터리 설정',
  'debug.res.apply': '적용',
  'debug.res.repair': '즉시 수리 (최대)',
  'debug.build.start': '빌드: 시작 상태',
  'debug.build.brawler': '빌드: 2족 해머+작살',
  'debug.build.gunner': '빌드: 바퀴 기관총+포탑',
  'debug.build.fortress': '빌드: 궤도 요새',
  'debug.build.skimmer': '빌드: 호버 레이저+정비',
  'debug.res.armorFull': '장갑 전부',
  'debug.res.armorNone': '장갑 제거',
  'debug.res.steel': '강철 +20',
  'debug.res.stageCompare': '장갑 단계 비교 (내구도 %)',
  'debug.res.forceStage': '강제 단계',
  'debug.res.forceAuto': '자동 (내구도)',
  'debug.res.infinite': '무한 배터리',
  'debug.res.invincible': '무적',
  'debug.res.aiPause': 'NPC AI 정지',

  // parts
  'debug.sec.parts': '파츠',
  'debug.parts.equip': '즉시 장착',
  'debug.parts.empty': '(비움)',
  'debug.parts.drop': '바닥에 생성',
  'debug.parts.dropHint': '든 물건(찌그러진 철판)은 바닥에 생성한 뒤 E로 집습니다.',
  'debug.parts.deadHint': '플레이어가 사망한 상태에서는 장착할 수 없습니다.',

  // enemies
  'debug.sec.spawn': 'NPC 생성',
  'debug.spawn.one': '조준 방향에 1기',
  'debug.spawn.three': '3기',

  // world
  'debug.sec.boss': '보스 (캠페인)',
  'debug.boss.gotoPurge': '중간 보스 입구로',
  'debug.boss.gotoSov': '최종 보스 입구로 (근위대 제거·관문 개방)',
  'debug.boss.purgeArmor': '중간 보스 장갑 0%',
  'debug.boss.killPurge': '중간 보스 즉시 처치',
  'debug.boss.killSov': '최종 보스 즉시 처치',
  'debug.sec.world': '지역 · 카메라',
  'debug.world.teleport': '지역 이동 (중심)',
  'debug.world.camera': '카메라 시점',

  // ecosystem
  'debug.sec.eco': '생태계 · 잔해',
  'debug.eco.summary': 'NPC {npc} · 잔해 {wrecks} (배터리 있음 {withBat}, 고철 있음 {withScrap}) · 잔해 배터리 합 {bat}',
  'debug.eco.row': '{name} · 배터리 {bat} · 고철 {scrap} · {dist}m',
  'debug.eco.more': '외 {n}개',

  // animation
  'debug.sec.anim': '애니메이션 강제 재생',
  'debug.anim.play': '재생',
  'debug.anim.stop': '정지',
  'debug.anim.note': '클립은 제자리에서 재생됩니다(보행은 러닝머신처럼). 정지하면 일반 조작으로 돌아갑니다.',
};
