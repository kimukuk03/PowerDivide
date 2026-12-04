/** Page styles for art-preview.html (kept in TS so the page stays a single module entry). */
export const CSS = `
* { box-sizing: border-box; }
html, body { margin: 0; height: 100%; background: #15171a; color: #d8dbe0; font: 13px/1.45 system-ui, "Malgun Gothic", sans-serif; overflow: hidden; }
#art-app { display: grid; grid-template-columns: 280px 1fr 330px; height: 100vh; }
aside { overflow-y: auto; padding: 12px 14px; background: #1c1f23; }
#ctrl { border-right: 1px solid #2c3036; }
#notes { border-left: 1px solid #2c3036; }
h1 { font-size: 15px; margin: 0 0 10px; letter-spacing: 0.04em; color: #fff; }
h1 span { display: block; font-size: 12px; font-weight: 400; color: #8ab4c8; letter-spacing: 0; }
h2 { font-size: 14px; margin: 0 0 6px; color: #fff; }
h3 { font-size: 12px; margin: 12px 0 5px; color: #9aa3ad; font-weight: 600; }
section:first-child h3 { margin-top: 0; }
.btns { display: flex; flex-wrap: wrap; gap: 4px; }
button { background: #2a2e34; color: #cfd4da; border: 1px solid #3a3f46; border-radius: 4px; padding: 4px 8px; font: inherit; cursor: pointer; }
button:hover { background: #343941; }
button.on { background: #1f5a6a; border-color: #40c0e0; color: #fff; }
.hint { margin: 4px 0 0; font-size: 11px; color: #7c8590; }
.yaw { margin-top: 8px; font-size: 12px; }
.yaw input { width: 140px; vertical-align: middle; }
#view { position: relative; overflow: hidden; }
#view canvas { display: block; }
#labels { position: absolute; inset: 0; pointer-events: none; overflow: hidden; }
.lbl { position: absolute; left: 0; top: 0; font-size: 10px; color: #fff; background: rgba(10,12,15,0.72); border-left: 3px solid; padding: 1px 4px; white-space: nowrap; }
.rtitle { position: absolute; left: 0; top: 0; font-size: 12px; color: #fff; background: rgba(10,12,15,0.7); padding: 2px 8px; border-radius: 3px; pointer-events: none; white-space: nowrap; }
#readout { position: absolute; left: 10px; top: 8px; font-size: 12px; color: #a9b4be; background: rgba(10,12,15,0.6); padding: 3px 8px; border-radius: 3px; pointer-events: none; }
#legend { position: absolute; left: 10px; bottom: 54px; width: 330px; font-size: 11px; background: rgba(10,12,15,0.82); padding: 8px 10px; border-radius: 4px; pointer-events: none; }
#legend .row { margin-top: 2px; }
#legend i, .sw i { display: inline-block; width: 10px; height: 10px; border-radius: 2px; margin-right: 5px; vertical-align: -1px; }
#legend .sub { margin-top: 6px; color: #8c96a0; }
#inset-frame { position: absolute; right: 12px; bottom: 12px; border: 1px solid #40c0e0; pointer-events: none; }
#inset-frame span { position: absolute; left: -1px; top: -19px; font-size: 10px; background: #1f5a6a; color: #fff; padding: 1px 5px; white-space: nowrap; }
#viewbar { position: absolute; left: 10px; top: 36px; display: flex; flex-wrap: wrap; gap: 4px; }
#viewbar button { white-space: nowrap; }
#viewbar button { background: rgba(42,46,52,0.9); }
#viewbar button.on { background: #1f5a6a; }
article { margin: 10px 0; padding: 8px 10px; background: #22262b; border-radius: 4px; }
article h4 { margin: 0 0 4px; font-size: 13px; color: #fff; }
article h4 em { font-style: normal; font-size: 11px; color: #40c0e0; margin-right: 6px; }
article p { margin: 3px 0; font-size: 12px; color: #c0c6cc; }
article b { color: #e8c070; font-weight: 600; margin-right: 4px; }
.rtitle.sel { background: #1f5a6a; outline: 1px solid #40c0e0; }
article code { font-size: 11px; color: #9fe0f0; }
#ctrl section > button { margin-top: 4px; }
.disclaimer { font-size: 11px; color: #8c96a0; }
.sw { display: flex; flex-wrap: wrap; gap: 6px 10px; font-size: 11px; margin: -4px 0 10px; padding: 0 4px; }
`;
