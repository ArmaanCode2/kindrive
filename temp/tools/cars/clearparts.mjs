// Which colours and clear parts of a picture the triangles of the AMG GT's lamps and nets lie on: node temp/tools/cars/clearparts.mjs
import {parts,P,S,f,pieces,colorAt} from './pieces.mjs';
for(const q of parts){const n=S(q.material);if(!/^(Lights|Grille_Logo|Screws)$/.test(n)&&n!=='Lights')continue;
 const h=new Map();for(let t=0;t<q.i.length;t+=3){const k=[0,1,2].map(j=>q.i[t+j]),u=k.reduce((s,i)=>s+q.uv[i*2],0)/3,v=k.reduce((s,i)=>s+q.uv[i*2+1],0)/3,c=colorAt(q,u,v),p=[0,1,2].map(j=>k.reduce((s,i)=>s+P(q,i)[j],0)/3);
 const key=`a${(c[3]??1).toFixed(1)} rgb ${c.slice(0,3).map(x=>x.toFixed(1)).join('/')}`;let e=h.get(key);if(!e)h.set(key,e={n:0,area:0,lo:[9,9,9],hi:[-9,-9,-9]});e.n++;
 const [A,B,C]=k.map(i=>P(q,i)),a=B.map((x,j)=>x-A[j]),b=C.map((x,j)=>x-A[j]);e.area+=Math.hypot(a[1]*b[2]-a[2]*b[1],a[2]*b[0]-a[0]*b[2],a[0]*b[1]-a[1]*b[0])/2;for(let j=0;j<3;j++){e.lo[j]=Math.min(e.lo[j],Math.abs(j?p[j]:p[j]));e.hi[j]=Math.max(e.hi[j],p[j])}}
 console.log('==',n,q.node);for(const [k,e] of [...h].sort((a,b)=>b[1].area-a[1].area).slice(0,14))console.log('  ',k,'n',e.n,'cm2',(e.area*1e4).toFixed(0),'lo',f(e.lo),'hi',f(e.hi))}
