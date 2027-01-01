// Light through skin (src/render/flesh.ts), close by: each moment of SCENES (focus.mjs says how; `cam` is a place beside the car) with it and without. BARE=1: the people alone, without car and glass. CROP=, SIZE=, TIER= as there.
// BASE=http://127.0.0.1:5173 node temp/tools/skin.mjs <name>: temp/tools/out/focus/<name>.jpg. Without SCENES: every character, by day.
const W = 'const W=(await import("/src/render/worldShading.ts")).WORLD;', bare = '__game.cabins.glass.forEach((g)=>{g.material.visible=false});__game.carView.root.traverse((o)=>{if(o.isMesh)Object.defineProperty(o,"visible",{configurable:true,get:()=>false,set(){}})});';
process.env.OFFS = JSON.stringify([['without', `${W}W.kdFlesh.value=0;return ()=>{W.kdFlesh.value=1}`], ...(process.env.MARKS ? [['marks', `${W}W.kdFlesh.value=2;return ()=>{W.kdFlesh.value=1}`]] : [])]);
process.env.COLS ??= process.env.MARKS ? '3' : '4'; process.env.SIZE ??= '900x900';
const scenes = process.env.SCENES ? JSON.parse(process.env.SCENES) : ['jett', 'gekko', 'neon', 'iso', 'sage', 'driver'].map((look) => [look, process.env.SKY ?? 'clear-day', { at: 6, look, cam: JSON.parse(process.env.CAM ?? '[35,1.35,1.9,0.36,1.02,-0.1,26]'), wait: 2200 }]);
if (process.env.BARE) for (const s of scenes) s[2].js = bare + (s[2].js ?? '');
process.env.SCENES = JSON.stringify(scenes);
await import('./focus.mjs');
