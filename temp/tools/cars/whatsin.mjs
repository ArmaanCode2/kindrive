// What of the AMG GT's inside lies in a box: node temp/tools/cars/whatsin.mjs x0,x1,y0,y1,z0,z1
// what of the inside lies in a box: material, node, count; and an occupancy map (side view) of a slab in x.
import {parts,P,S,f} from './pieces.mjs';
const [x0,x1,y0,y1,z0,z1]=process.argv[2].split(',').map(Number), out=new Map();
for(const q of parts){const n=S(q.material);if(/^(Livery|windows|MI_Vehicle|Exterior|C_Exterior|Rim|Tyre|Lights|Suspension|C_Susp|C_Engine|Engine|Brake|Caliper)/.test(n))continue;for(let t=0;t<q.i.length;t+=3){const c=[0,1,2].map(j=>[0,1,2].reduce((s,k)=>s+P(q,q.i[t+k])[j],0)/3);if(c[0]<x0||c[0]>x1||c[1]<y0||c[1]>y1||c[2]<z0||c[2]>z1)continue;const k=n+' '+q.node;let b=out.get(k);if(!b)out.set(k,b={n:0,c:new Map()});b.n++;const g=`${(Math.floor(c[1]/0.1)*0.1).toFixed(1)}|${(Math.floor(c[2]/0.1)*0.1).toFixed(1)}`;b.c.set(g,(b.c.get(g)??0)+1)}}
for(const [k,b] of [...out].sort((a,b)=>b[1].n-a[1].n))console.log(k,b.n,[...b.c].sort((a,b)=>b[1]-a[1]).slice(0,9).map(([g,n])=>g+':'+n).join('  '));
