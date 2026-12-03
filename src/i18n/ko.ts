// Korean (default) UI strings. Owned by the i18n/HUD work; keys are listed by area.
// See i18n/index.ts for the rules. Values may contain {param} placeholders; keys ending in a
// `data-i18n-html` use in index.html may contain simple inline HTML (<b>, <br>).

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
  // Phase 4: emergency ejection / scrap plate
  'toast.ejected': '{part} 비상 분리! ({slot})',
  'toast.droppedHeld': '{part}을(를) 버렸습니다',
  'toast.grabbed': '{part}을(를) {slot}으로 들었습니다',
  'progress.grab': '{slot}으로 {part} 줍는 중 · 이동 불가 · [ESC] 취소',
  'menu.grab.title': '<b>{part}</b> 줍기 — 들 팔 선택',
  'menu.grab.opt': '{arm}(으)로 들기 (팔은 그대로 유지, 버튼을 누르면 방어)',
  'menu.remove.held': '{part} 버리기 (팔은 유지)',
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

  // ---- floor labels (config/level.ts zones)
  'zone.start': '시작 지점',
  'zone.depot': '파츠 보관소 (테스트)',
  'zone.field': '고철 들판',
  'zone.yard': '고철 야적장',
  'zone.gap': '단절 통로',
  'zone.nest': '사격 진지',
  'zone.road': '도로',
  'zone.combat': '복합 전투 구역',
  'zone.arena': '위험 — 중무장 구역',
  'zone.eco': '생태계 테스트 구역',
  'zone.ecoBrawl': '① 약한 로봇끼리 전투',
  'zone.ecoHunt': '② 강한 로봇 vs 약한 로봇',
  'zone.ecoStarve': '③ 배터리 부족 로봇',
  'zone.ecoGraft': '④ NPC 파츠 교체',
  'zone.ecoGrave': '⑤ 잔해 무덤 (자원 경쟁)',
  // Phase 4 test area + start plate
  'zone.startPlate': '버려진 철판 — E로 줍기',
  'zone.pack': '약탈 테스트 구역',
  'zone.packHome': '① 약탈꾼 무리 서식지',
  'zone.packHeavy': '② 부상당한 집행자 (처치 후 쟁탈 관찰)',
  'zone.packScav': '③ 넝마주이 (잔해 수집형)',
  'zone.packPrey': '④ 무리 사냥감 · 강적 회피 관찰',

  // ---- camera presets (core/cameraRig.ts)
  'camera.persp52': '원근 52° (Phase 1)',
  'camera.persp60': '원근 60°',
  'camera.persp65': '원근 65°',
  'camera.persp70': '원근 70°',
  'camera.ortho60': '직교 60°',

  // ---- static page text (index.html, applied by applyStaticText)
  'page.title': 'POWER DIVIDE — 프로토타입',
  'title.tag': 'Phase 3 프로토타입 — 고철장 생태계',
  'title.intro':
    '당신은 고철장에 버려진 로봇입니다. 배터리는 쉬지 않고 닳아 갑니다.<br />' +
    '로봇들은 서로 싸우고, 쓰러진 자리에 <b>잔해</b>를 남깁니다.<br />' +
    '잔해에서 <b>배터리와 고철</b>을 회수하고, 실제로 달려 있던 <b>팔과 하체를 떼어 몸에 이식</b>하세요.<br />' +
    '강한 파츠일수록 강하지만 전력을 더 빨리 소모합니다. 오래 버티려면 파츠를 떼어내세요.',
  'title.start': '시작 (Enter)',
  'go.title': '기체 정지',
  'go.restart': '다시 시작 (Enter)',

  // ---- controls (title grid + in-game panel)
  'ctl.title': '조작',
  'key.wasd': 'WASD',
  'key.mouse': '마우스',
  'key.lmbRmb': '좌 / 우 클릭',
  'key.shift': 'Shift',
  'key.e': 'E',
  'key.x': 'X',
  'key.r': 'R',
  'key.esc': 'ESC',
  'key.wheel': '휠',
  'key.v': 'V',
  'key.l': 'L',
  'ctl.move': '이동 (화면 기준)',
  'ctl.moveShort': '이동',
  'ctl.aim': '조준',
  'ctl.arms': '왼팔 / 오른팔 공격',
  'ctl.ability': '하체 능력 (대시 · 돌진 · 추진 점프 · 니트로)',
  'ctl.abilityShort': '하체 능력',
  'ctl.interact': '파츠 이식 / 잔해 조사 · 회수',
  'ctl.remove': '파츠 제거',
  'ctl.repair': '고철로 수리',
  'ctl.cancel': '취소 · 닫기',
  'ctl.zoom': '확대 / 축소',
  'ctl.camera': '카메라 시점 (개발용)',
  'ctl.labels': 'NPC 상태 표시 전환',

  // ---- vitals HUD
  'hud.battery': '배터리',
  'hud.durability': '내구도',
  'hud.scrap': '고철',
  'hud.upkeep': '유지 전력',
  'hud.drain': '실제 소모',
  'hud.runtime': '예상 가동 시간',
  'hud.runtimeNote': '(현재 유지 전력, 정지 기준)',
  'hud.perSec': '{n}/s',
  'hud.repairHint': '[R] 수리 (고철 -{n})',
  'hud.lowPower': '⚠ 전력 부족 — 배터리를 흡수하거나 파츠를 제거하세요 [X]',

  // ---- loadout panel
  'key.lmb': '좌클릭',
  'key.rmb': '우클릭',
  'key.extra': '보조',
  'tag.installing': '[이식 중]',
  'tag.removing': '[제거 중]',
  'tag.working': '[작업 중]',
  'tag.raised': '[방패 전개]',
  'tag.ability': '[{name}]',
  'hud.extraEmpty': '(비어 있음)',
  'hud.extraHint': '바닥이나 잔해에서 보조 파츠를 이식하세요',
  'hud.upkeepShort': '유지 {n}/s',

  // weapon kinds + one-line summaries
  'wkind.melee': '근접',
  'wkind.projectile': '원거리',
  'wkind.laser': '빔',
  'wkind.blaster': '폭발',
  'wkind.shield': '방패',
  'wsum.melee': '{kind} · 피해 {dmg} · 초당 {rate}회 · 사거리 {range}m · 타격당 {e}E',
  'wsum.projectile': '{kind} · 피해 {dmg} · 초당 {rate}회 · 사거리 {range}m · 발당 {e}E',
  'wsum.blaster': '{kind} · 피해 {dmg} (반경 {radius}m) · 초당 {rate}회 · 사거리 {range}m · 발당 {e}E',
  'wsum.laser': '{kind} · 초당 피해 {min}→{max} (한 대상 {ramp}초 조사 시 증가) · 사거리 {range}m · 발사 중 {e}E/s',
  'wsum.shield': '{kind} · 정면 피해 -{red}% ({arc}°) · 이동 x{move} · 전개 중 {e}E/s',

  // legs traits
  'legs.speed': '최고 {n} m/s',
  'legs.turnPenalty': '급회전 시 감속',
  'legs.slowAccel': '안정적 (느린 가속)',
  'legs.rough': '험지에서 느려짐',
  'legs.low': '낮은 벽 통과',
  'legs.crush': '고철 더미 분쇄',
  'legs.hop': '벽·고철·틈 도약',
  'legs.ability': '[Shift] {name} (재사용 {cd}s, {e}E)',
  'ability.dash': '대시',
  'ability.ram': '돌진',
  'ability.boost': '추진 점프',
  'ability.nitro': '니트로',

  // extra-slot modifiers
  'mod.damage': '피해 +{n}%',
  'mod.rate': '공격 속도 +{n}%',

  // short part previews (prompt)
  'preview.legs': '하체 · 최고 {speed} m/s · {ability} · 유지 전력 {up}/s',
  'preview.arm': '{kind} 팔 · 유지 전력 +{up}/s',
  'preview.extra': '{mods} · 유지 전력 +{up}/s',

  // ---- install / remove / detach progress bar
  'progress.install': '{part} → {slot} 이식 중 · 이동 불가 · [ESC] 취소',
  'progress.remove': '{part} 제거 중 ({slot}) · 이동 불가 · [ESC] 취소',
  'progress.detach': '잔해에서 {part} 떼어내는 중 · 이동 불가 · [ESC] 취소',

  // ---- interaction prompt
  'prompt.part': '{part} 이식',
  'prompt.wreck': '잔해 조사 — {name}',
  'loot.battery': '배터리 {n}',
  'loot.scrap': '고철 {n}',
  'loot.parts': '파츠 {n}',

  // ---- menus
  'menu.install.title': '<b>{part}</b> 이식 — 슬롯 선택',
  'menu.install.fromWreck': '{name} 잔해에서',
  'menu.install.desc': '{desc} · 이식 시간 {time}s',
  'menu.install.legsNote': '이식 중 이동 불가, 양팔은 사용 가능',
  'menu.install.armNote': '이식 중 이동 불가, 해당 슬롯 공격 불가',
  'menu.now': '현재',
  'menu.new': '변경',
  'menu.dropNote': '(기존 {part}은(는) 바닥에 떨어짐)',
  'menu.empty': '(비어 있음)',
  'menu.dps': '초당 피해',
  'menu.upkeepCmp': '유지 전력 {a} → {b}/s ({d})',
  'menu.runtimeCmp': '예상 가동 시간 {a} → {b}',
  'menu.detach': '떼어내 바닥에 두기',
  'menu.detachNote': '(설치하지 않고 회수, {time}s)',
  'menu.remove.title': '비상 분리 — 슬롯 선택 (즉시)',
  'menu.remove.desc': '선택 즉시 파츠가 튕겨 나갑니다. 능력과 유지 전력도 즉시 사라집니다. 다시 장착하려면 이식 시간이 필요합니다.',
  'menu.remove.time': '({time}s)',
  'menu.wreck.title': '<b>{name}</b> 잔해 — 회수할 파츠 선택',
  'menu.wreck.desc': '배터리와 고철은 열 때 자동으로 회수했습니다.',
  'menu.wreck.reserved': '(다른 로봇이 회수 중)',
  'menu.wreck.broken': '(파손 — 회수 불가)',
  'menu.upkeepShortPlus': '유지 전력 +{n}/s',
  'menu.wreck.none':'회수 가능한 파츠가 없습니다',
  'menu.foot': '[1-{n}] 선택 · [ESC] 닫기',
  'menu.foot.wreck': '[1-{n}] 선택 · [E/ESC] 닫기',

  // ---- NPC overhead labels (ui/npcLabels.ts) — one per NpcStateKey (game/combat.ts)
  'npc.state.wander': '배회',
  'npc.state.search': '탐색',
  'npc.state.hunt': '사냥',
  'npc.state.fight': '전투',
  'npc.state.flee': '도주',
  'npc.state.salvage': '회수',
  'npc.state.graft': '이식',
  'npc.state.dormant': '절전',
  'npc.state.return': '귀환',
  'npc.targetsPlayer': '!',
};

/** Part names and descriptions by part id (config/parts.ts). */
export const KO_PARTS: Record<string, { name: string; desc: string }> = {
  scrap_plate: { name: '찌그러진 철판', desc: '버려진 장갑판. 한 팔로 들고 버튼을 누르면 정면 공격 일부를 막습니다. 정식 방패보다 약하고 막는 범위가 좁습니다. 팔은 그대로 유지됩니다.' },
  stub: { name: '빈 소켓', desc: '비어 있는 팔 소켓. 노출된 배선으로 약하게 찌릅니다.' },
  basic_arm: { name: '고철 팔', desc: '빠르고 값싼 주먹질. 피해는 낮지만 전력 소모가 매우 적습니다.' },
  hammer_arm: { name: '분쇄 팔', desc: '거대한 내려찍기. 넓은 범위, 강한 넉백, 고철 더미 파괴. 유지 전력이 높습니다.' },
  gun_arm: { name: '리벳건 팔', desc: '꾸준한 원거리 리벳 사격. 믿을 만한 만능형입니다.' },
  laser_arm: { name: '집속 레이저 팔', desc: '누르고 있으면 지속 빔을 발사합니다. 한 대상을 오래 비출수록 피해가 커집니다.' },
  blaster_arm: { name: '플라스마 블래스터 팔', desc: '느린 에너지 구체가 충돌 시 폭발합니다. 무리를 상대하는 범위 피해.' },
  shield_arm: { name: '방벽 방패 팔', desc: '버튼을 누르고 있으면 정면 방패를 전개합니다. 정면 피해 대부분을 막지만 측면·후면은 막지 못합니다.' },
  overclock_coil: { name: '오버클럭 코일', desc: '등에 장착하는 코일. 피해 +30%, 공격 속도 +25%. 유지 전력이 매우 높습니다.' },
  legs_biped: { name: '2족 다리', desc: '민첩한 만능형. 즉시 방향 전환, 대시, 저렴한 유지 비용.' },
  legs_tracked: { name: '무한궤도 하체', desc: '일정한 속도, 험지 무시, 낮은 벽을 넘고 고철 더미를 분쇄합니다. 돌진 가능.' },
  legs_thruster: { name: '추진기 하체', desc: '떠다니는 하체. 추진 점프로 낮은 벽·고철·틈을 넘습니다. 점프에 전력이 더 듭니다.' },
  legs_wheeled: { name: '바퀴 하체', desc: '트인 곳에서 가속과 최고 속도가 뛰어납니다. 급회전 시 속도를 잃고 잡동사니에 느려집니다.' },
};

/** Enemy type names by enemy id (config/enemies.ts). 'player' = the player's own wreck. */
export const KO_ENEMIES: Record<string, string> = {
  scrapper: '고철꾼',
  raider: '약탈꾼',
  scavenger: '넝마주이',
  gunner: '사수',
  enforcer: '집행자',
  rover: '로버',
  lancer: '창병',
  hopper: '호퍼',
  juggernaut: '저거노트',
  player: '내 기체',
};
