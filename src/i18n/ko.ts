// Korean (default) UI strings. Owned by the i18n/HUD work; keys are listed by area.
// See i18n/index.ts for the rules.

export const KO: Record<string, string> = {
  // ---- slots
  'slot.armL': '왼팔',
  'slot.armR': '오른팔',
  'slot.extra': '보조 슬롯',
  'slot.legs': '하체',

  // ---- player toasts (player.ts)
  'toast.battery': '+{n} 배터리',
  'toast.steel': '+{n} 고철',
  'toast.repairFull': '내구도가 이미 가득 찼습니다',
  'toast.repairNeed': '수리하려면 고철 {n}개가 필요합니다',
  'toast.repaired': '수리 완료: 내구도 +{n}',
  'toast.installing': '{part} → {slot} 이식 중  [ESC] 취소',
  'toast.detaching': '{part} 떼어내는 중  [ESC] 취소',
  'toast.cancelled': '취소했습니다',
  'toast.installed': '{part} 이식 완료 ({slot})',
  'toast.removed': '{part} 제거 완료 ({slot})',
  'toast.detached': '{part}을(를) 잔해에서 떼어내 바닥에 두었습니다',
  'toast.nothingToRemove': '제거할 파츠가 없습니다',
  'toast.wreckBattery': '잔해 배터리 회수 +{n}',
  'toast.wreckScrap': '잔해 고철 회수 +{n}',
  'toast.batteryFull': '배터리가 가득 차서 잔해에 남겨 두었습니다',
  'toast.wreckEmpty': '이 잔해에는 회수할 자원이 없습니다',
  'toast.partTaken': '다른 로봇이 이미 회수 중인 파츠입니다',
  'toast.partGone': '파츠가 이미 사라졌습니다',
  'death.power': '전력 고갈',
  'death.frame': '기체 파괴',

  // ---- game (game.ts / ecosystem.ts)
  'toast.camera': '카메라: {name}  [V]',
  'hud.fps': '{fps} fps · 시점: {name} [V]',
  'go.stats': '생존 시간 {time} · 처치한 로봇 {kills}대',
  'toast.labels': 'NPC 상태 표시: {mode}  [L]',
  'labels.near': '근처만',
  'labels.all': '전체',
  'labels.off': '끄기',
  'toast.reinforce': '외부 로봇이 구역에 진입했습니다',
  'toast.supply': '보급 배터리가 투하되었습니다',
};

/** Part names and descriptions by part id (config/parts.ts). */
export const KO_PARTS: Record<string, { name: string; desc: string }> = {};

/** Enemy type names by enemy id (config/enemies.ts). */
export const KO_ENEMIES: Record<string, string> = {};
