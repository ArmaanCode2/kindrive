// Middle, tilt and OUTER radius of the M4's steering wheel, fitted to the file (the radius of the recipe is that of the middle of the rim). Its y is 7.5 mm too high for the recipe's place now. node temp/tools/cars/rimfit.mjs
import { readModel } from '../../../tools/models/gltf.mjs';
const { parts } = readModel('car_models/raw/m4');
for (const q of parts) { if(!/Object_68$/.test(q.path)) continue;
 const P=[];for(let i=0;i<q.p.length;i+=3){const v=[q.p[i],q.p[i+1]+.005,q.p[i+2]-.005];if(Math.abs(v[0]-.37)<.21&&v[1]>.62&&v[1]<1.06&&v[2]>.18&&v[2]<.45)P.push(v);}
 // robust: for each angle sector find the outermost points in the plane, for a tilt
 for(let it=0,cx=.368,cy=.85,cz=.33,t=.4;it<12;it++){const c=Math.cos(t),s=Math.sin(t);const L=P.map(([x,y,z])=>[x-cx,(y-cy)*c+(z-cz)*s,-(y-cy)*s+(z-cz)*c]);
  const R=L.filter(([u,v,w])=>{const r=Math.hypot(u,v);return r>.145&&r<.205&&Math.abs(w)<.05;});
  const out=Array(36).fill(null);for(const p of R){const k=Math.floor((Math.atan2(p[1],p[0])+Math.PI)/(2*Math.PI)*36)%36,r=Math.hypot(p[0],p[1]);if(!out[k]||r>out[k][3])out[k]=[...p,r];}
  const o=out.filter(Boolean);const mu=o.reduce((a,p)=>a+p[0],0)/o.length;
  // circle fit
  let A=[[0,0,0],[0,0,0],[0,0,0]],b=[0,0,0];for(const p of o){const row=[p[0],p[1],1],y=p[0]**2+p[1]**2;for(let i=0;i<3;i++){for(let j=0;j<3;j++)A[i][j]+=row[i]*row[j];b[i]+=row[i]*y;}}
  const det=m=>m[0][0]*(m[1][1]*m[2][2]-m[1][2]*m[2][1])-m[0][1]*(m[1][0]*m[2][2]-m[1][2]*m[2][0])+m[0][2]*(m[1][0]*m[2][1]-m[1][1]*m[2][0]);const D=det(A),sol=[0,1,2].map(k=>det(A.map((r,i)=>r.map((x,j)=>j===k?b[i]:x)))/D);
  const u0=sol[0]/2,v0=sol[1]/2,rad=Math.sqrt(sol[2]+u0*u0+v0*v0);
  // plane: w = a*v + k over rim cross-section middle
  const mid=Array(36).fill(null).map(()=>[]);for(const p of R){const r=Math.hypot(p[0]-u0,p[1]-v0);if(r>rad-.034)mid[Math.floor((Math.atan2(p[1],p[0])+Math.PI)/(2*Math.PI)*36)%36].push(p);}
  const M=mid.filter(a=>a.length>4).map(a=>{const w=a.map(p=>p[2]);return [a.reduce((s,p)=>s+p[1],0)/a.length,(Math.min(...w)+Math.max(...w))/2];});
  const mv=M.reduce((a,p)=>a+p[0],0)/M.length,mw=M.reduce((a,p)=>a+p[1],0)/M.length,sl=M.reduce((a,p)=>a+(p[0]-mv)*(p[1]-mw),0)/M.reduce((a,p)=>a+(p[0]-mv)**2,0),w0=mw+sl*(v0-mv);
  cx+=u0;const dy=v0*c-w0*s,dz=v0*s+w0*c;cy+=dy;cz+=dz;t+=Math.atan(sl);if(it>8)console.log('at',cx.toFixed(4),cy.toFixed(4),cz.toFixed(4),'tilt',t.toFixed(4),'outer radius',rad.toFixed(4),'n',o.length);}
}
