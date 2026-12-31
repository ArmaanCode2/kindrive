// Middle, size, turn and lean of the AMG GT's screens, shift lights and mirror glasses: node temp/tools/cars/planes.mjs
import {parts,P,S,f,pieces} from './pieces.mjs';
for(const q of parts){const n=S(q.material);if(!/^(WorldGrid|Cockpit_Screen|Interactive)/.test(n))continue;for(const b of pieces(q)){const N=[0,0,0],pts=[];for(const t of b.tris){const [A,B,C]=[0,1,2].map(k=>P(q,q.i[t+k]));pts.push(A,B,C);const a=B.map((x,j)=>x-A[j]),c=C.map((x,j)=>x-A[j]);let m=[a[1]*c[2]-a[2]*c[1],a[2]*c[0]-a[0]*c[2],a[0]*c[1]-a[1]*c[0]];if(m[2]>0)m=m.map(x=>-x);for(let j=0;j<3;j++)N[j]+=m[j]}
const l=Math.hypot(...N),k=N.map(x=>x/l);// normal toward -z
// right axis = horizontal, in plane
const R=[-k[2],0,k[0]].map(x=>x/Math.hypot(k[0],k[2])),U=[k[1]*R[2]-k[2]*R[1],k[2]*R[0]-k[0]*R[2],k[0]*R[1]-k[1]*R[0]].map(x=>x);const d=(p,a)=>p[0]*a[0]+p[1]*a[1]+p[2]*a[2];const rs=pts.map(p=>d(p,R)),us=pts.map(p=>d(p,U)),ns=pts.map(p=>d(p,k));const mm=a=>[Math.min(...a),Math.max(...a)],mid=a=>(a[0]+a[1])/2;const r=mm(rs),u=mm(us),nn=mm(ns);const c=[0,1,2].map(j=>R[j]*mid(r)+U[j]*mid(u)+k[j]*mid(nn));
console.log(n,'mid',f(c),'wide',(r[1]-r[0]).toFixed(4),'high',(u[1]-u[0]).toFixed(4),'thick',(nn[1]-nn[0]).toFixed(4),'normal',f(k),'turn(left+)',Math.atan2(k[0],-k[2]).toFixed(4),'lean',Math.asin(k[1]).toFixed(4),'corners',b.tris.length<6?pts.map(f).join(' ; '):'')}}
