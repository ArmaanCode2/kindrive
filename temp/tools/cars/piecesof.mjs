// Every connected piece of the meshes of a model whose path fits a pattern: triangles, box in the FILE's own axes (the recipe's `place` is not added), and the colours its triangles take from their picture.
// node temp/tools/cars/piecesof.mjs <id> <pattern, as 'Object_84$'> [least triangles]
import { readModel } from '../../../tools/models/gltf.mjs';
const re=new RegExp(process.argv[3]), min=Number(process.argv[4]??1);
const { parts, colorAt } = readModel(`car_models/raw/${process.argv[2]}`);
for(const q of parts){ if(!re.test(q.path)) continue; const n=q.p.length/3,ids=new Map(),of=[],up=[],root=i=>{while(up[i]!==i)i=up[i]=up[up[i]];return i;};
 for(let i=0;i<n;i++){const k=[0,1,2].map(a=>Math.round(q.p[i*3+a]*4000)).join();let a=ids.get(k);if(a===undefined){ids.set(k,a=up.length);up.push(a);}of[i]=a;}
 for(let t=0;t<q.i.length;t+=3){up[root(of[q.i[t+1]])]=root(of[q.i[t]]);up[root(of[q.i[t+2]])]=root(of[q.i[t]]);}
 const m=new Map();for(let t=0;t<q.i.length;t+=3){const r=root(of[q.i[t]]);let e=m.get(r);if(!e)m.set(r,e={n:0,lo:[9,9,9],hi:[-9,-9,-9],c:new Map()});e.n++;const k=[q.i[t],q.i[t+1],q.i[t+2]];for(const i of k)for(let a=0;a<3;a++){e.lo[a]=Math.min(e.lo[a],q.p[i*3+a]);e.hi[a]=Math.max(e.hi[a],q.p[i*3+a]);}
  const c=q.uv?colorAt(q,k.reduce((s,i)=>s+q.uv[i*2],0)/3,k.reduce((s,i)=>s+q.uv[i*2+1],0)/3)[0].toFixed(2):'-';e.c.set(c,(e.c.get(c)??0)+1);}
 console.log(q.path.split('/').slice(-2).join('/'),q.material.slice(-24),m.size,'pieces');
 for(const e of [...m.values()].filter(e=>e.n>=min).sort((a,b)=>b.n-a.n))console.log('  ',String(e.n).padStart(5),e.lo.map(x=>x.toFixed(2)).join(' '),'..',e.hi.map(x=>x.toFixed(2)).join(' '),[...e.c].sort((a,b)=>b[1]-a[1]).map(([k,v])=>k+':'+v).slice(0,4).join(' '));}
