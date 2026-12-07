/** Debug panel styles, injected from TS (src/style.css stays untouched). Scoped to #debug-panel. */
export const PANEL_CSS = `
#debug-panel { position: fixed; top: 8px; right: 8px; width: 340px; max-height: calc(100vh - 16px); overflow-y: auto;
  z-index: 10000; background: rgba(18, 21, 25, 0.94); color: #d8dde3; border: 1px solid #3c6a78; border-radius: 6px;
  padding: 8px 10px; font: 12px/1.4 system-ui, "Malgun Gothic", sans-serif; box-shadow: 0 4px 18px rgba(0,0,0,0.5); }
#debug-panel[hidden] { display: none; }
#debug-panel .dbg-head { display: flex; align-items: center; justify-content: space-between; }
#debug-panel h2 { font-size: 14px; margin: 0; color: #fff; }
#debug-panel h3 { font-size: 12px; margin: 10px 0 4px; color: #8fd4ea; border-bottom: 1px solid #2c3a40; padding-bottom: 2px; }
#debug-panel h4 { font-size: 11px; margin: 6px 0 3px; color: #9aa3ad; font-weight: 600; }
#debug-panel .dbg-hint { margin: 4px 0; font-size: 11px; color: #848e98; }
#debug-panel .dbg-row { display: flex; flex-wrap: wrap; align-items: center; gap: 4px; margin: 3px 0; }
#debug-panel .dbg-row label { min-width: 64px; color: #aab2ba; }
#debug-panel button { background: #2a2f36; color: #d6dbe0; border: 1px solid #434a53; border-radius: 4px; padding: 3px 7px;
  font: inherit; cursor: pointer; }
#debug-panel button:hover { background: #353b43; }
#debug-panel button.on, #debug-panel button[aria-pressed="true"] { background: #1f5a6a; border-color: #40c0e0; color: #fff; }
#debug-panel input, #debug-panel select { background: #11151a; color: #e0e4e8; border: 1px solid #434a53; border-radius: 3px;
  padding: 2px 4px; font: inherit; }
#debug-panel input[type=number] { width: 64px; }
#debug-panel select { max-width: 190px; }
#debug-panel .dbg-dl { display: grid; grid-template-columns: 96px 1fr; gap: 1px 8px; margin: 0; }
#debug-panel .dbg-dl dt { color: #8c96a0; }
#debug-panel .dbg-dl dd { margin: 0; color: #e8ecf0; word-break: break-all; }
#debug-panel .dbg-list { margin: 2px 0; padding-left: 16px; font-size: 11px; color: #c0c6cc; }
#debug-panel p { margin: 3px 0; }
`;
