// Phase 3: tiny string table. Game logic and HUD code ask for text by key; the language data
// lives in one file per language (ko.ts now, en.ts later). Adding English = add en.ts with the
// same keys + call setLang('en'). No game logic needs to change.
//
// Rules:
// - Keys are dotted English ids: 'toast.installed', 'hud.battery', ...
// - `{name}` placeholders are filled from `params`.
// - Part / enemy / slot names go through partName(), partDesc(), enemyName(), slotLabel()
//   (falls back to the English names in config/ when a translation is missing).
// - Source code identifiers, part ids and config keys stay English.

import { PARTS, type SlotId } from '../config/parts';
import { ENEMIES } from '../config/enemies';
import { KO, KO_ENEMIES, KO_PARTS } from './ko';

export type Lang = 'ko';

export interface LangPack {
  strings: Record<string, string>;
  parts: Record<string, { name: string; desc: string }>;
  enemies: Record<string, string>;
}

const PACKS: Record<Lang, LangPack> = {
  ko: { strings: KO, parts: KO_PARTS, enemies: KO_ENEMIES },
};

let lang: Lang = 'ko';
let pack = PACKS[lang];
const warned = new Set<string>();

export function setLang(l: Lang) {
  lang = l;
  pack = PACKS[l];
}

export function getLang(): Lang {
  return lang;
}

/** Translated string for `key` with `{param}` substitution. Missing keys return the key itself. */
export function t(key: string, params?: Record<string, string | number>): string {
  let s = pack.strings[key];
  if (s === undefined) {
    if (!warned.has(key)) {
      warned.add(key);
      console.warn(`[i18n] missing key: ${key}`);
    }
    s = key;
  }
  if (params) s = s.replace(/\{(\w+)\}/g, (m, k: string) => (k in params ? String(params[k]) : m));
  return s;
}

export function partName(id: string): string {
  return pack.parts[id]?.name ?? PARTS[id]?.name ?? id;
}

export function partDesc(id: string): string {
  return pack.parts[id]?.desc ?? PARTS[id]?.description ?? '';
}

export function enemyName(typeId: string): string {
  return pack.enemies[typeId] ?? ENEMIES[typeId]?.name ?? typeId;
}

export function slotLabel(slot: SlotId): string {
  return t(`slot.${slot}`);
}
