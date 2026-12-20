// Run with node tools/render-cards.mjs. Requires ImageMagick's convert.
// This is an offline orthographic studio for the phone picker. It shares
// the game's exact meshes, colours and face morphs. Phones need no WebGL.
import { runnerImport } from 'vite';
import { PNG } from 'pngjs';
import { execFileSync } from 'node:child_process';
import * as T from 'three';
import { writeFileSync } from 'node:fs';

const load = async path => (await runnerImport('./src/'+path+'.ts',{configFile:false})).module;
const { buildKartModel } = await load('render/kartModel');
const { CHARACTERS } = await load('shared/characters');
const { DriverRig, IDLE_INPUT } = await load('render/kart/driverRig');
const clamp = x => Math.min(1,Math.max(0,x));

// Orthographic z-buffer with interpolated normals, a softbox, cool rim,
// and short-range screen space occlusion under overlapping forms.
function studio(root, width, height, yaw, pitch, roll) {
  const w=width*2, h=height*2;
  const depth=new Float32Array(w*h).fill(-Infinity);
  const rgb=new Float32Array(w*h*3);
  const view=new T.Matrix4().makeRotationFromEuler(new T.Euler(pitch,-yaw,roll,'ZXY'));
  root.updateWorldMatrix(true,true);
  const meshes=[], box=new T.Box3();
  root.traverseVisible(m=>{
    if(!m.isMesh) return;
    const mat=view.clone().multiply(m.matrixWorld);
    const g=m.geometry, vs=[], norm=new T.Matrix3().getNormalMatrix(mat);
    const v=new T.Vector3(), n=new T.Vector3(), c=new T.Color();
    for(let i=0;i<g.attributes.position.count;i++){
      m.getVertexPosition(i,v).applyMatrix4(mat);
      n.fromBufferAttribute(g.attributes.normal,i).applyNormalMatrix(norm);
      if(g.attributes.color) c.fromBufferAttribute(g.attributes.color,i);
      else c.copy(m.material.color);
      const gloss=1-(g.attributes.surf?.getX(i)??0.26);
      const glow=g.attributes.surf?.getZ(i)??0;
      box.expandByPoint(v);
      vs.push([v.x,v.y,v.z,n.x,n.y,n.z,c.r,c.g,c.b,gloss,glow]);
    }
    meshes.push([vs,g.index.array]);
  });
  const center=box.getCenter(new T.Vector3()), size=box.getSize(new T.Vector3());
  const scale=0.924*Math.min(w/size.x,h/size.y);
  for(const [vs,index] of meshes){
    for(const a of vs){
      a[0]=(a[0]-center.x)*scale+w/2;
      a[1]=(center.y-a[1])*scale+h/2;
      a[2]*=scale;
    }
    for(let j=0;j<index.length;j+=3){
      const a=vs[index[j]],b=vs[index[j+1]],c=vs[index[j+2]];
      const dx=b[0]-a[0],dy=b[1]-a[1],ex=c[0]-a[0],ey=c[1]-a[1],det=dx*ey-dy*ex;
      if(Math.abs(det)<1e-6) continue;
      const bottom=Math.max(a[1],b[1],c[1]),right=Math.max(a[0],b[0],c[0]);
      for(let y=Math.ceil(Math.min(a[1],b[1],c[1]));y<=bottom;y++)
      for(let x=Math.ceil(Math.min(a[0],b[0],c[0]));x<=right;x++){
        const u=((x-a[0])*ey-(y-a[1])*ex)/det,v=((y-a[1])*dx-(x-a[0])*dy)/det,t=1-u-v;
        if(u<0||v<0||t<0) continue;
        const k=y*w+x, z=a[2]*t+b[2]*u+c[2]*v;
        if(depth[k]>=z) continue;
        depth[k]=z;
        const nx=a[3]*t+b[3]*u+c[3]*v,ny=a[4]*t+b[4]*u+c[4]*v,nz=a[5]*t+b[5]*u+c[5]*v;
        const key=clamp(-0.46*nx+0.68*ny+0.57*nz+0.09);
        const edge=clamp(0.86*nx+0.48*ny-0.22*nz)**3;
        const spec=clamp(-0.28*nx+0.42*ny+0.86*nz)**32*a[9]**2;
        const light=0.32+0.72*key+0.12*ny+a[10];
        for(let i=0;i<3;i++){
          rgb[3*k+i]=a[6+i]*(light+edge*0.85+(i-1)*(0.065-0.09*key))+spec*0.54+edge*(0.16+i*0.12);
        }
      }
    }
  }
  const png=new PNG({width,height}),radius=w*0.062;
  const taps=Array.from({length:26},(_,i)=>{
    const d=radius*(i+1)/26;
    return [Math.round(Math.sin(i*2.4)*d)+w*Math.round(Math.cos(i*2.4)*d),d];
  });
  for(let i=0;i<w*h;i++){
    if(!Number.isFinite(depth[i]))continue;
    let occ=0;
    for(const [off,d] of taps){
      const dz=depth[i+off]-depth[i];
      if(dz>0.7*d && dz<radius*2)occ+=1-dz/(radius*2);
    }
    const ao=Math.max(0.42,1-occ*0.043);
    for(let j=0;j<3;j++)rgb[3*i+j]*=ao;
  }
  for(let y=0;y<h;y+=2)for(let x=0;x<w;x+=2){
    const k=y*w+x, o=(y/2*width+x/2)*4, color=[0,0,0];
    let count=0;
    for(const m of [k,k+1,k+w,k+w+1]){
      if(!Number.isFinite(depth[m]))continue;
      count++;
      for(let j=0;j<3;j++)color[j]+=rgb[3*m+j];
    }
    if(count)for(let j=0;j<3;j++)png.data[o+j]=255*clamp(1.055*(color[j]/count)**(1/2.4)-0.055);
    png.data[o+3]=Math.round(count*255/4);
  }
  return png;
}

const faces=new PNG({width:1280,height:960});
for(const [i,ch] of CHARACTERS.entries()){
  const sheet=new PNG({width:768,height:480});
  for(let k=0;k<4;k++){
    const m=buildKartModel(ch.palette.body,k,i,'high',ch.palette);
    new DriverRig(m).update(0,IDLE_INPUT);
    const friendly=[0,1,2,8,11].includes(i);
    m.faceInfluences[1]=friendly?0.32:0.09;
    if(!friendly) m.head.rotation.z=0.075;
    m.head.rotation.y=0.46;
    if(!k){
      const head=studio(m.head,320,320,0.13,0.09,(i%3-1)*0.09);
      PNG.bitblt(head,faces,0,0,320,320,(i%4)*320,Math.floor(i/4)*320);
    }
    const kart=studio(m.root,384,240,0.96,0.24,0);
    PNG.bitblt(kart,sheet,0,0,384,240,(k%2)*384,Math.floor(k/2)*240);
  }
  save(sheet,ch.id);
}
save(faces,'drivers');
function save(png,name){
  const bytes=execFileSync('convert',['png:-','-quality','92','webp:-'],{input:PNG.sync.write(png)});
  writeFileSync('src/controller/art/'+name+'.webp',bytes);
}
