/** Phase 6 review page styles (art-preview.html). */
export const CSS = `
* { box-sizing: border-box; }
html, body { margin: 0; height: 100%; background: #15171a; color: #d8dbe0; font: 13px/1.45 system-ui, "Malgun Gothic", sans-serif; overflow: hidden; }
#art-app { display: grid; grid-template-columns: 300px 1fr; height: 100vh; }
#ctrl { overflow-y: auto; padding: 10px 12px 40px; background: #1c1f23; border-right: 1px solid #2c3036; }
h1 { font-size: 15px; margin: 0 0 4px; color: #fff; letter-spacing: 0.03em; }
h1 span { display: block; font-size: 12px; font-weight: 400; color: #8ab4c8; letter-spacing: 0; }
h2 { font-size: 12px; margin: 12px 0 5px; color: #9fd8ea; font-weight: 600; border-bottom: 1px solid #2c3a40; padding-bottom: 2px; }
.btns { display: flex; flex-wrap: wrap; gap: 4px; }
button { background: #2a2e34; color: #cfd4da; border: 1px solid #3a3f46; border-radius: 4px; padding: 4px 8px; font: inherit; cursor: pointer; }
button:hover { background: #343941; }
button[aria-pressed="true"] { background: #1f5a6a; border-color: #40c0e0; color: #fff; }
button:focus-visible, select:focus-visible, input:focus-visible { outline: 2px solid #ffd040; outline-offset: 1px; }
label.field { display: grid; grid-template-columns: 70px 1fr; align-items: center; gap: 6px; margin: 3px 0; font-size: 12px; color: #aab2ba; }
select { background: #11151a; color: #e0e4e8; border: 1px solid #434a53; border-radius: 3px; padding: 3px 4px; font: inherit; min-width: 0; }
input[type=range] { width: 100%; }
.hint { margin: 4px 0 0; font-size: 11px; color: #7c8590; }
#view { position: relative; overflow: hidden; }
#view canvas { display: block; }
#labels { position: absolute; inset: 0; pointer-events: none; overflow: hidden; }
.rlabel { position: absolute; left: 0; top: 0; transform: translate(-50%, -100%); pointer-events: auto; font-size: 12px; padding: 2px 8px;
  background: rgba(10,12,15,0.75); color: #fff; border: 1px solid #3a3f46; white-space: nowrap; }
.rlabel[aria-pressed="true"] { background: #1f5a6a; border-color: #40c0e0; }
.split-cap { position: absolute; top: 8px; font-size: 13px; color: #fff; background: rgba(10,12,15,0.75); padding: 2px 10px; border-radius: 3px; pointer-events: none; }
#readout { position: absolute; left: 10px; top: 10px; font-size: 12px; color: #d6dde4; background: rgba(10,12,15,0.78);
  padding: 6px 10px; border-radius: 4px; pointer-events: none; display: grid; grid-template-columns: auto auto; gap: 0 10px; max-width: 520px; }
#readout dt { color: #8c96a0; }
#readout dd { margin: 0; }
#status { position: absolute; left: 10px; bottom: 10px; font-size: 12px; color: #ffe08a; background: rgba(10,12,15,0.78); padding: 3px 10px; border-radius: 3px; pointer-events: none; }
#status:empty { display: none; }
#inset { position: absolute; right: 10px; bottom: 10px; display: grid; grid-template-columns: repeat(2, auto); gap: 22px 8px; pointer-events: none; }
#inset[hidden] { display: none; }
#inset .tile { position: relative; border: 1px solid #40c0e0; }
#inset .tile span { position: absolute; left: -1px; top: -18px; font-size: 10px; background: #1f5a6a; color: #fff; padding: 1px 5px; white-space: nowrap; }
#inset-title { position: absolute; right: 10px; font-size: 11px; color: #9fd8ea; background: rgba(10,12,15,0.78); padding: 2px 8px; pointer-events: none; }
.rlabel small { display: block; font-size: 10px; color: #b8c4cc; }
#cap-head { display: none; }
/* Phase 6.1 capture mode (?capture=1): no controls, a caption band on top, bigger labels */
body.capture #art-app { grid-template-columns: 1fr; }
body.capture #ctrl, body.capture #readout, body.capture #status, body.capture #inset, body.capture #inset-title { display: none !important; }
body.capture #cap-head { display: block; position: absolute; left: 0; right: 0; top: 0; height: 72px; padding: 10px 18px; background: #101214; border-bottom: 1px solid #2c3036; }
#cap-head h1 { font-size: 22px; margin: 0; color: #fff; }
#cap-head p { margin: 4px 0 0; font-size: 13px; color: #8ab4c8; }
body.capture .rlabel { font-size: 15px; padding: 3px 10px; text-align: center; border-color: #50606a; }
body.capture .rlabel small { font-size: 12px; }
`;
