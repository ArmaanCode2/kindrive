// Cuts through the lamps of the M4, as INDICATORS (src/render/indicators.ts) wants them: height from and to, and how far out, along the lamp. The last lines say which mesh and which box. node temp/tools/cars/strip.mjs
import { readModel } from '../../../tools/models/gltf.mjs';
const { parts } = readModel('car_models/raw/m4');
function go(name,re,box,ax,n){ // ax: 0 => bins in x, value y, out z ; 2 => bins in z, value y, out x
 const T=[];for(const q of parts){if(!re.test(q.path))continue;for(let t=0;t<q.i.length;t+=3){const v=[0,1,2].map(j=>{const i=q.i[t+j]*3;return [q.p[i],q.p[i+1]-.0025,q.p[i+2]-.005]});const c=[0,1,2].map(k=>(v[0][k]+v[1][k]+v[2][k])/3);if(c.every((x,k)=>x>=box[k*2]&&x<=box[k*2+1]))T.push(v);}}
 const o=ax===0?2:0;let lo=9,hi=-9;for(const v of T)for(const p of v){lo=Math.min(lo,p[ax]);hi=Math.max(hi,p[ax]);}
 console.log(name,T.length,lo.toFixed(3),hi.toFixed(3));
 for(let b=0;b<=n;b++){const x=lo+(hi-lo)*Math.min(.995,Math.max(.005,b/n));const ys=[];for(const v of T)for(const [a,c] of [[0,1],[1,2],[2,0]]){const A=v[a],B=v[c];if((A[ax]-x)*(B[ax]-x)<0){const f=(x-A[ax])/(B[ax]-A[ax]);ys.push([A[1]+(B[1]-A[1])*f,A[o]+(B[o]-A[o])*f]);}}ys.sort((p,q)=>p[0]-q[0]);if(ys.length)console.log(' ',x.toFixed(3),'y',ys[0][0].toFixed(4),ys.at(-1)[0].toFixed(4),'out',Math.min(...ys.map(y=>y[1])).toFixed(3),Math.max(...ys.map(y=>y[1])).toFixed(3),ys.length);}
}
go('DRL front inner',/Object_44$/,[.5,.665,0,1,1.8,2.2],0,12);go('DRL front outer',/Object_44$/,[.665,.9,0,1,1.8,2.2],0,12);
go('field',/Object_35$/,[.585,.75,.795,.9,-2.3,-1.9],0,10);go('strip',/Object_35$/,[.36,.58,.8,.9,-2.3,-1.9],0,6);go('red outer',/Object_31$/,[.57,.8,0,1,-3,0],0,12);go('red inner',/Object_31$/,[.3,.58,0,1,-3,0],0,6);
go('mirror strip',/Object_89$/,[.85,1.1,.94,1,.3,.7],2,10);
