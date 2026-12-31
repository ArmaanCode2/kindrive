// What a line through the AMG GT's model meets: node temp/tools/cars/slice.mjs <axis 0 x, 1 y, 2 z> "u,v;u,v" [materials to leave out]
// all surfaces met by a line: slice.mjs axis(0 x,1 y,2 z) u v [exclude] ; u,v the two other coordinates in order
import {parts,P,S} from './pieces.mjs';
const ex=new RegExp(process.argv[4]||'^$');
for(const s of process.argv[3].split(';')){const ax=+process.argv[2],[a,b]=[[1,2],[0,2],[0,1]][ax],[u,v]=s.split(',').map(Number),o=[];
for(const q of parts){const n=S(q.material);if(ex.test(n))continue;for(let t=0;t<q.i.length;t+=3){const [A,B,C]=[0,1,2].map(k=>P(q,q.i[t+k]));const d=(B[b]-C[b])*(A[a]-C[a])+(C[a]-B[a])*(A[b]-C[b]);if(Math.abs(d)<1e-12)continue;const p=((B[b]-C[b])*(u-C[a])+(C[a]-B[a])*(v-C[b]))/d,r=((C[b]-A[b])*(u-C[a])+(A[a]-C[a])*(v-C[b]))/d;if(p<0||r<0||p+r>1)continue;o.push([p*A[ax]+r*B[ax]+(1-p-r)*C[ax],n+q.node.replace('Object_',' ')])}}
console.log(s,'|',o.sort((x,y)=>x[0]-y[0]).map(([z,n])=>z.toFixed(3)+' '+n).join(', '))}
