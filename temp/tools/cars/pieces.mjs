// The pieces of the AMG GT's model: how many triangles, the box round each in the car (as its recipe places it), and where it lies on its picture. node temp/tools/cars/pieces.mjs '^Lights' 20 (pattern of material and node; how many)
import { readModel } from '../../../tools/models/gltf.mjs';
const { parts, colorAt } = readModel('car_models/raw/amg');
const P=(q,i)=>[q.p[i*3+2]*-1, q.p[i*3+1], q.p[i*3]-0.053];
export const S=(m)=>m.replace('MI_Mercedes_AMG_GT3_Evo_','').replace('MI_Carbon_Fiber_Tile_Tow_Normalmap_','C_');
export {parts,colorAt,P};
export function pieces(q){const k3=(p)=>p.map(x=>Math.round(x*5000)).join(),up=[],root=i=>{while(up[i]!==i)i=up[i]=up[up[i]];return i},ids=new Map(),n=q.p.length/3,of=[];for(let i=0;i<n;i++){const k=k3(P(q,i));if(!ids.has(k)){ids.set(k,up.length);up.push(up.length)}of.push(ids.get(k))}
 for(let t=0;t<q.i.length;t+=3){up[root(of[q.i[t+1]])]=root(of[q.i[t]]);up[root(of[q.i[t+2]])]=root(of[q.i[t]])}
 const m=new Map();for(let t=0;t<q.i.length;t+=3){const r=root(of[q.i[t]]);let b=m.get(r);if(!b)m.set(r,b={n:0,lo:[9,9,9],hi:[-9,-9,-9],uv:[9,9,-9,-9],tris:[]});b.n++;b.tris.push(t);for(let c=0;c<3;c++){const i=q.i[t+c],p=P(q,i);for(let j=0;j<3;j++){b.lo[j]=Math.min(b.lo[j],p[j]);b.hi[j]=Math.max(b.hi[j],p[j])}if(q.uv){b.uv[0]=Math.min(b.uv[0],q.uv[i*2]);b.uv[1]=Math.min(b.uv[1],q.uv[i*2+1]);b.uv[2]=Math.max(b.uv[2],q.uv[i*2]);b.uv[3]=Math.max(b.uv[3],q.uv[i*2+1])}}}
 return [...m.values()].sort((a,b)=>b.n-a.n)}
export const f=(a)=>a.map(x=>x.toFixed(3)).join(' ');
if(process.argv[1].endsWith('pieces.mjs')){ const want=new RegExp(process.argv[2]??'.'), top=+(process.argv[3]??12);
for(const q of parts){const nm=S(q.material);if(!want.test(nm+' '+q.node))continue;const b=pieces(q);console.log('==',nm,q.node,'tris',q.i.length/3,'pieces',b.length,'uvsets',q.uvs?.map(x=>x?1:0).join(''));for(const x of b.slice(0,top))console.log('  ',x.n,'lo',f(x.lo),'hi',f(x.hi),'uv',f(x.uv))}}
