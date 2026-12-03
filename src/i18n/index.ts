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
// - Static page text in index.html uses data-i18n / data-i18n-html attributes (applyStaticText).
//
// How to add English later:
//   1. Create src/i18n/en.ts exporting EN / EN_PARTS / EN_ENEMIES with the same keys as ko.ts
//      (EN_PARTS / EN_ENEMIES may stay empty: names fall back to config/ English names).
//   2. Extend `Lang` with 'en' and add `en: { strings: EN, parts: EN_PARTS, enemies: EN_ENEMIES }`
//      to PACKS.
//   3. setLang('en') then applyStaticText(); the HUD re-reads strings every frame (Hud.reset()
//      clears its cache so cached panels re-render).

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

/** Legs ability display name ('dash' | 'ram' | 'boost' | 'nitro'). */
export function abilityName(kind: string): string {
  return t(`ability.${kind}`);
}

/**
 * Fills static page text from the table: `data-i18n="key"` sets textContent,
 * `data-i18n-html="key"` sets innerHTML (trusted table strings only). Also sets <html lang> and
 * the document title. Idempotent: call once at startup (Hud's constructor does) and again after
 * setLang().
 */
export function applyStaticText(root: ParentNode = document) {
  if (typeof document === 'undefined') return;
  document.documentElement.lang = lang;
  document.title = t('page.title');
  root.querySelectorAll<HTMLElement>('[data-i18n]').forEach((el) => {
    el.textContent = t(el.dataset.i18n!);
  });
  root.querySelectorAll<HTMLElement>('[data-i18n-html]').forEach((el) => {
    el.innerHTML = t(el.dataset.i18nHtml!);
  });
}
