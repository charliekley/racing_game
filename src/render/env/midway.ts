import * as T from 'three';
import { Track } from '../../sim/track';
import { ChunkBatch } from './batch';
import { matrix, paint } from './geo';

const tau = Math.PI * 2;
const colors = ['#ff397d','#ff9950','#ffdf79','#48ffde','#49bcff','#bf67ff'];
const ivory = '#fff1cb';
const indigo = '#291356';

// Lights are luminous geometry, so no extra lighting passes in four-way split.
export class Midway {
  readonly group = new T.Group();
  private wheel = new T.Group();
  private cabins: T.Group[] = [];

  constructor(track: Track) {
    const white = new T.Color();
    const box = paint(new T.BoxGeometry(),()=>white);
    const bulb = paint(new T.IcosahedronGeometry(1),()=>white);
    const pole = paint(new T.CylinderGeometry(1,1,1,8),()=>white);
    const solid = new ChunkBatch(), neon = new ChunkBatch(), rotor = new ChunkBatch();
    const lamp = new T.MeshBasicMaterial({vertexColors:true});
    const enamel = new T.MeshStandardMaterial({vertexColors:true,roughness:.55});
    const add = (b:ChunkBatch, g:T.BufferGeometry, m:T.Matrix4, color:string, power=1) =>
      b.add(g,m,new T.Color(color).multiplyScalar(power));
    const beam = (b:ChunkBatch, a:T.Vector3, c:T.Vector3, r:number, color:string) => {
      const d = c.clone().sub(a);
      add(b,pole,new T.Matrix4().compose(a.clone().lerp(c,.5),
        new T.Quaternion().setFromUnitVectors(new T.Vector3(0,1,0),d.clone().normalize()),
        new T.Vector3(r,d.length(),r)),color);
    };
    // The first bend reveals a wheel above the infield. Cabins hang upright.
    this.wheel.position.set(70,48,-57);
    this.wheel.rotation.y=.34;
    this.wheel.rotation.order='YXZ';
    const hub = this.wheel.position;
    for (const sign of [-1,1]) {
      const foot = new T.Vector3(70+sign*22,-4,-57-sign*8);
      beam(solid,foot,hub,2.1,indigo);
      beam(neon,foot.add(new T.Vector3(0,0,-2)),hub.clone().add(new T.Vector3(0,0,-2)),.45,colors[2]);
    }
    for (const r of [6,32,38]) add(rotor,paint(new T.TorusGeometry(r,.41,5,80),()=>white),
      matrix(0,0,0),r===32?colors[0]:ivory,1.8);
    for (let i=0;i<16;i++){
      const a=i*tau/16, x=Math.cos(a), y=Math.sin(a), color=colors[i%6];
      add(rotor,box,matrix(19*x,19*y,0,38,.34,.42,0,0,a),color,1.65);
      for(let j=1;j<=7;j++)add(rotor,bulb,matrix(x*j*5,y*j*5,0,.54),ivory,2);
      const cab = new ChunkBatch();
      add(cab,box,matrix(0,-2,0,5,4.2,4),color);
      add(cab,box,matrix(0,-1.4,0,5.1,1.9,4.1),indigo);
      for(const side of [-1,1])add(cab,box,matrix(side*1.1,-1.4,0,1.85,1.55,4.2),ivory,1.5);
      add(cab,box,matrix(0,.05,0,5.7,.45,4.6),color,1.5);
      const car=cab.build(lamp,false,false);
      car.position.set(x*38,y*38,0);
      this.cabins.push(car);
      this.wheel.add(car);
    }
    this.wheel.add(rotor.build(lamp,false,false));
    this.group.add(this.wheel);

    // Big tops with alternate canvas panels, lit scallops and gilded spires.
    const panels = Array.from({length:12},(_,i)=>paint(new T.CylinderGeometry(.04,1,1,2,1,true,i*tau/12,tau/12),()=>white));
    for(const [x,z,r] of [[161,-85,15],[172,82,19],[0,156,25],[-152,75,16],[-168,-76,17],[0,-170,20],[0,0,42],[68,55,27],[-61,22,22]]) {
      const h=track.terrain.height(x,z)+r*.76+6;
      add(solid,pole,matrix(x,(h-10)/2,z,r*.91,h+10,r*.91),indigo);
      panels.forEach((panel,i)=>add(solid,panel,matrix(x,h+r*.47,z,r,r*.94,r),i%2?ivory:'#fa225d'));
      for(let i=0;i<36;i++){
        const a=tau*i/36;
        add(neon,bulb,matrix(x+r*Math.sin(a),h,z+r*Math.cos(a),r*.032),i%3?ivory:colors[0],2);
        if(i%3===0)add(neon,box,matrix(x+r*.92*Math.sin(a),h*.5,z+r*.92*Math.cos(a),.36,h,.36),colors[1]);
      }
      add(neon,pole,matrix(x,h+r,z,.21,9,.21),ivory);
      add(neon,bulb,matrix(x,h+r+4,z,1.35),colors[2],2);
    }
    // Festoon lights sag between candy-striped posts, leaving the apex visible.
    for(let i=0;i<track.length/24;i++){
      const s=i*24;
      if(s>track.sAt(103)&&s<track.sAt(124))continue;
      for(const side of [-1,1]){
        const p=track.pointAt(s,side*13.65);
        add(solid,pole,matrix(p.x,p.y-1,p.z,.31,17,.31),indigo);
        add(neon,pole,matrix(p.x,p.y+6,p.z,.34,2,.34),colors[i%6],1.5);
        add(neon,bulb,matrix(p.x,p.y+7.6,p.z,.63),ivory,2);
      }
      if(i%3!==1)continue;
      let last:T.Vector3|undefined;
      for(let j=-10;j<=10;j++){
        const p=track.pointAt(s,j*1.365);
        const pt=new T.Vector3(p.x,p.y+6.15+.014*j*j,p.z);
        if(last)beam(solid,last,pt,.045,indigo);
        add(neon,bulb,matrix(pt.x,pt.y-.19,pt.z,.25),j%2?ivory:colors[(i+12+j)%6],2.1);
        last=pt;
      }
    }
    // Descend through a prismatic gallery. The ribs follow every bend and rise.
    const arch=paint(new T.TorusGeometry(11,.2,5,24,Math.PI),()=>white);
    const shell=paint(new T.TorusGeometry(11.6,.65,5,24,Math.PI),()=>white);
    for(let s=track.sAt(104),i=0;s<track.sAt(123);s+=6,i++){
      const p=track.pointAt(s);
      const m=matrix(p.x,p.y+1,p.z,1,1,1,p.heading);
      add(solid,shell,m,indigo);
      add(neon,arch,m,colors[Math.floor(i/2)%6],1.85);
      for(const side of [-1,1]){
        const q=track.pointAt(s,side*11);
        add(neon,box,matrix(q.x,p.y,q.z,.38,2,.4,p.heading),ivory);
      }
    }
    for(let i=0;i<track.samples.length;i+=2){
      const p=track.samples[i];
      for(const side of [-1,1]){
        const d=side*8.9;
        add(neon,box,matrix(p.x+p.rx*d,p.y+Track.bankLift(p.bank,8,d)+.13,p.z+p.rz*d,.3,.21,2.65,p.heading),
          side>0?'#38efff':'#ff4685',1.65);
      }
    }
    this.group.add(solid.build(enamel,false),neon.build(lamp,false,false));
  }
  update(time:number){
    this.wheel.rotation.z=time*.095;
    for(const car of this.cabins)car.rotation.z=-this.wheel.rotation.z;
  }
}
