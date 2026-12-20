import { Roller } from '../../sim/hazards/roller';
import * as T from 'three';
import type { Track } from '../../sim/track';
import { flightPoint } from '../../sim/cannon';
import { cyclePose } from '../../sim/hazards/cycle';
import { ChunkBatch } from './batch';
import { matrix } from './geo';

const box = new T.BoxGeometry();
const barrel = new T.CylinderGeometry(1,1,1,12);
const cone = new T.CylinderGeometry(.16,1,1,10);
const bead = new T.IcosahedronGeometry(1,1);
const hoop = new T.TorusGeometry(1,.065,6,32);
const arch = new T.TorusGeometry(1,.055,6,20,Math.PI);
const white = '#fff6d9', dark = '#242339', gold = '#ffbf23', red = '#ee3042', mint = '#65fff0';
const tau = Math.PI*2;
type Tick = (t:number, race:number)=>void;

// Local X points left on the road. Fixed pieces bake into two batches per
// district. Only genuinely moving assemblies keep their own transforms.
class SetPiece {
  paint = new ChunkBatch(120);
  lights = new ChunkBatch(120);
  frame = new T.Matrix4();
  at(x:number,y:number,z:number,yaw=0) { this.frame=matrix(x,y,z,1,1,1,yaw); }
  place(track:Track, at:number, lateral=0) {
    const p=track.pointAt(track.sAt(at),lateral);
    this.at(p.x,p.y,p.z,p.heading);
    return p;
  }
  part(g:T.BufferGeometry,color:string,x:number,y:number,z:number,w:number,h:number,d:number,roll=0,light=0,yaw=0,pitch=0) {
    (light ? this.lights : this.paint).add(g,this.frame.clone().multiply(matrix(x,y,z,w,h,d,yaw,pitch,roll)),
      new T.Color(color).multiplyScalar(light || 1));
  }
  build() {
    const group = new T.Group();
    if(!this.paint.isEmpty) group.add(this.paint.build(new T.MeshStandardMaterial({vertexColors:true,roughness:.56}),false));
    if(!this.lights.isEmpty) group.add(this.lights.build(new T.MeshBasicMaterial({vertexColors:true}),false,false));
    return group;
  }
}

export class Venue {
  readonly group = new T.Group();
  private ticks: Tick[]=[];
  constructor(track:Track){
    const kit=new SetPiece();
    switch(track.def.name){
      case 'Ember Peaks': this.forge(track,kit); break;
      case 'Dockside Loop': this.port(track,kit); break;
      case 'Cloud Garden': this.garden(track,kit); break;
      case 'Switchback Summit': this.alpine(track,kit); break;
      case 'Midnight Midway': this.prizes(track,kit); break;
      case 'Autumn Speedway': this.grove(track,kit); break;
      case 'Mushroom Valley': this.cave(track,kit); break;
      case 'Rainbow Route': this.orbit(track,kit); break;
      case 'Palm Plaza': this.plaza(track,kit); break;
      default:return;
    }
    this.group.add(kit.build());
  }
  update(t:number,race=t){ for(const tick of this.ticks) tick(t,race); }
  private animate(frame:T.Matrix4, kit:SetPiece, tick:(part:T.Group,t:number,race:number)=>void) {
    const root=new T.Group(), part=kit.build();
    root.applyMatrix4(frame);
    root.add(part);
    this.group.add(root);
    this.ticks.push((t,race)=>tick(part,t,race));
  }
  private flight(track:Track, floral:boolean){
    const cannon=track.cannons[0];
    const yaw=Math.atan2(cannon.landing.x-cannon.muzzle.x,cannon.landing.z-cannon.muzzle.z);
    for(let i=0;i<5;i++){
      const p=flightPoint(cannon,.17+i*.165), ring=new SetPiece();
      ring.part(hoop,floral?white:dark,0,0,0,12,12,16);
      ring.part(hoop,floral?mint:'#ff720c',0,0,0,11,11,9,0,2);
      for(let j=0;j<16;j++){
        const a=tau*j/16;
        ring.part(floral?bead:box,floral?(j%2?'#ff64a1':white):'#76354a',Math.cos(a)*14,Math.sin(a)*14,0,4,floral?2.5:3.7,2,a);
        ring.part(bead,floral?gold:'#ffbc45',Math.cos(a)*12,Math.sin(a)*12,-1.2,.7,.7,.7,0,2);
      }
      this.animate(matrix(p.x,p.y,p.z,1,1,1,yaw),ring,(o,t)=>o.rotation.z=(i%2?1:-1)*t*.25);
    }
  }
  private forge(track:Track,k:SetPiece) {
    this.flight(track,false);
    // Heat presses stay well above the driving line, even at full extension.
    for(const [i,at] of [1.35,1.92,2.48,10.4,11.05,11.72,38.4,39.05].entries()){
      k.place(track,at);
      for(const side of [-1,1]){
        const x=side*17;
        k.part(box,dark,x,5,0,4,32,5);
        k.part(box,'#fe4c17',x,9,-2.6,1.7,19,.22,0,2);
        for(let j=0;j<4;j++)k.part(box,'#9b4851',x,j*4,0,5,.85,5.4);
        k.part(box,dark,side*13,17,0,3,12,4,-side*.85);
      }
      k.part(box,'#523442',0,21,0,40,4,6);
      const press=new SetPiece();
      press.part(barrel,'#b79aa0',0,6,0,2.8,11,2.8);
      press.part(box,dark,0,0,0,16,3.8,5);
      press.part(box,'#ff6417',0,-1.9,0,15,.72,4.9,0,2.6);
      for(let j=-3;j<=3;j++)press.part(box,gold,j*2,0,-2.6,1,2.5,.25,-.55,1);
      this.animate(k.frame,press,(o,t)=>o.position.y=15+2.6*Math.sin(t*2.9-i));
    }
    // Basalt chimneys and hot seams around the volcano.
    for(const [x,z] of [[255,-289],[232,-224],[74,-192],[-125,-202],[-190,-90],[-226,-150],[-340,-61],[-349,-107],[-105,174],[98,107],[127,-48]]){
      const y=track.terrain.height(x,z), h=39+Math.abs(x%30);
      k.at(x,y,z);
      for(let j=-2;j<=2;j++){
        const top=h-12*Math.abs(j);
        k.part(cone,'#402436',j*7,top*.5-7,0,8,top+14,8,-j*.1);
        k.part(barrel,'#ff4c0b',j*7,top-5,0,3,10,3,0,1.8);
        k.part(barrel,dark,j*7,top-1,0,3.35,2,3.35);
      }
      const sparks=new SetPiece();
      for(let j=0;j<24;j++)sparks.part(bead,j%2?gold:'#ff4e21',Math.sin(j*31)*8,j*1.3,Math.cos(j*11)*8,.33,.9,.33,0,2);
      this.animate(k.frame,sparks,(o,t)=>{o.position.y=h+3*Math.sin(t+x);o.rotation.y=t*.56});
    }
    // Ribbed lava chute on the approach to the chasm.
    for(let a=34.7;a<36;a+=.16){
      k.place(track,a);
      k.part(arch,dark,0,0,0,13.5,14,16);
      k.part(arch,'#ff5622',0,0,-.86,13,13.5,5,0,2);
    }
  }

  private port(track:Track,k:SetPiece){
    const navy='#10335e', amber='#f79322';
    for(const [i,at] of [1.6,5.3,11.3,14.1,17.2,29.8,39.5,45,53,71,87].entries()){
      k.place(track,at);
      const side=i%2?1:-1;
      // Ship-to-shore cranes, with a moving corrugated container on four cables.
      for(const a of [-1,1]){
        k.part(box,navy,side*20,4,a*5,3,44,3);
        k.part(box,amber,side*20,23,a*5,3.2,23,3.2);
        k.part(box,navy,side*20,19,a*2.6,2,13,1.6,0,0,0,-a*.72);
      }
      for(const h of [28,32])k.part(box,amber,0,h,0,55,1.6,4);
      for(let j=-8;j<=8;j++) k.part(box,amber,j*3,30,0,.67,5,2,j%2?.65:-.65);
      k.part(box,white,side*18,25,0,6,5,6);
      k.part(box,navy,side*18,25.4,0,6.15,2,6.12);
      k.part(box,red,side*24,34,0,6,4,5);
      k.part(bead,red,side*25,37,0,.8,.8,.8,0,2);
      const cargo=new SetPiece();
      const paint=[red,'#028f93','#315bce'][i%3];
      cargo.part(box,paint,0,0,0,11,4,4);
      for(let j=-6;j<=6;j++)cargo.part(box,paint,j*.82,0,0,.28,3.9,4.25);
      for(const a of [-1,1]){
        cargo.part(box,white,0,1.9*a,0,11.2,.21,4.35);
        cargo.part(box,navy,4.8*a,8,0,.13,12,.16);
      }
      cargo.part(box,navy,0,14,0,12,1.4,4.6);
      this.animate(k.frame,cargo,(o,t)=>{o.position.set(9*Math.sin(.55*t+i),14+1.1*Math.sin(t+i),0);o.rotation.z=.045*Math.cos(.55*t+i)});
    }
    // Beacon stations mark the water crossing and outer quay.
    for(const [x,z] of [[138,-94],[-63,-172],[291,156],[-352,43]]){
      k.at(x,track.terrain.height(x,z),z);
      for(let j=0;j<6;j++) k.part(barrel,j%2?white:red,0,4+j*8,0,10-j*.84,8.1,10-j*.84);
      k.part(barrel,navy,0,49,0,8,2,8);
      k.part(barrel,'#fff5a4',0,53,0,5,7,5,0,2);
      k.part(cone,red,0,59,0,7,6,7);
      const lamp=new SetPiece();
      for(let i=0;i<8;i++)lamp.part(box,navy,5*Math.sin(i*tau/8),53,5*Math.cos(i*tau/8),.63,7,.63);
      lamp.part(box,navy,0,53,5,5,7,1);
      this.animate(k.frame,lamp,(o,t)=>o.rotation.y=t*1.7);
    }
    for(const at of [56.85,60.25]){
      k.place(track,at);
      for(const a of [-1,1]){
        k.part(box,navy,11*a,9,0,3,50,3);
        for(let j=0;j<5;j++)k.part(box,j%2?red:white,11*a,21+j*2.7,0,3.15,2.75,3.15);
      }
      k.part(box,navy,0,27,0,24,4,3);
      for(let j=-5;j<=5;j++)k.part(box,gold,j*1.7,27,-1.6,.9,3,.15,-.45,1);
    }
  }

  private garden(track:Track,k:SetPiece){
    this.flight(track,true);
    const teal='#087c89', coral='#ff527d';
    // Gardens hang from tapered roots. Their flower heads double as windmills.
    for(const [i,at] of [2.9,6,9,12,14,18,21,25,31,35,40,46,50,53,56,64,68,74,79,82,86].entries()){
      const side=i%2?1:-1;
      const p=k.place(track,at,side*(i%3?28:36));
      const size=7+i%4;
      k.part(cone,'#c79078',0,-10,0,size,23,size,Math.PI);
      k.part(bead,'#95dd56',0,.5,0,size+1,3,size+1);
      for(let j=0;j<8;j++)k.part(bead, j%2?white:coral,6*Math.sin(j*tau/8),2.7,6*Math.cos(j*tau/8),1.2,1,1.2);
      k.part(cone,teal,0,10,0,1.7,18,1.7);
      for(const a of [-1,1])k.part(bead,'#3cb96c',3.3*a,7,0,5.2,1.4,2.5,a*.57);
      const petals=new SetPiece();
      for(let j=0;j<9;j++){
        const a=j*tau/9;
        petals.part(bead,[coral,white,'#bd83ff','#ffad2d'][i%4],Math.cos(a)*6,Math.sin(a)*6,0,5,1.94,1.18,a+.28);
        petals.part(bead,white,Math.cos(a)*8,Math.sin(a)*8,-.87,1,.56,.39,a,.9);
      }
      petals.part(bead,gold,0,0,0,3.6,3.6,2.7);
      petals.part(bead,'#ffed76',0,0,-1.6,2.6,2.6,1.5,0,1.15);
      this.animate(matrix(p.x,p.y+19,p.z,1,1,1,p.heading-side*.55),petals,(o,t)=>o.rotation.z=side*t*(.46+i%3*.18));
    }
    // Animated streamers extend toward the downwind side on the same clock as the force.
    for(const h of track.def.hazards??[]){
      if(h.kind!=='gust')continue;
      for(const side of [-1,1]){
        k.place(track,h.from-.42,side*15);
        k.part(barrel,teal,0,4,0,.32,12,.32);
        k.part(bead,gold,0,10,0,.74,.74,.74);
        const sock=new SetPiece();
        for(let j=0;j<6;j++){
          const r=1.04-.1*j;
          sock.part(barrel,j%2?white:coral,j+1,0,0,r,1.06,r,Math.PI/2);
        }
        this.animate(k.frame,sock,(o,t,time)=>{
          const phase=cyclePose(time,h.period,h.phase??0,h.warn??1.5,h.active??1.5).phase;
          o.position.y=9;
          o.rotation.z=(h.dir>0?Math.PI:0)+h.dir*((phase==='idle'?1.32:phase==='warn'?.48:.08)+.08*Math.sin(t*6));
        });
      }
    }
    // Sweeping chain of lily arches on the highest island.
    for(const at of [19,21,23,25,41,43,45,69,71,73]){
      k.place(track,at);
      k.part(arch,teal,0,0,0,15,15,14);
      for(let i=0;i<=10;i++){
        const a=Math.PI*i/10;
        k.part(bead,i%2?coral:white,15*Math.cos(a),15*Math.sin(a),0,2,1.55,1.6,a);
        k.part(bead,gold,15*Math.cos(a),15*Math.sin(a),-1.42,.67,.67,.42,0,1.1);
      }
    }
  }

  private alpine(track:Track,k:SetPiece){
    const blue='#104ebd', ice='#aaf4ff';
    // Two circulating cable lanes run over all four switchbacks.
    for(const x of [58,121]){
      const slope=42/286;
      for(const lane of [-1,1]){
        const cx=x+lane*4;
        k.part(box,dark,cx,46,86,.21,.21,290,0,0,0,-Math.atan(slope));
        for(let i=0;i<4;i++){
          const car=new SetPiece(), paint=lane<0?red:blue;
          car.part(box,dark,0,-1.8,0,.23,3.8,.26);
          car.part(box,paint,0,-5.3,0,4.8,4.5,5);
          car.part(box,'#153956',0,-4.9,0,5,2.25,5.12);
          car.part(box,white,0,-3.14,0,5.34,.53,5.56);
          car.part(box,white,0,-4.9,0,.22,2.2,5.22);
          for(const a of [-1,1])car.part(box,'#ffe09c',a*1.22,-4.85,0,1.86,1.6,5.17,0,.9);
          this.animate(new T.Matrix4(),car,(o,t)=>{
            const f=(i*.25+t/42+x*.001)%1, z=86+lane*(f-.5)*286;
            o.position.set(cx,46+(z-86)*slope,z);
            o.rotation.z=.032*Math.sin(t*2+i);
          });
        }
      }
      for(const a of [-1,1]){
        const z=86+a*143,y=46+a*21;
        k.part(box,dark,x,y-37,z,5,74,5);
        k.part(box,blue,x,y-6,z,18,13,14);
        k.part(box,dark,x,y-5,z,18.2,7,14.3);
        k.part(box,white,x,y+1,z,19,2.2,16);
      }
    }
    // Glacial gallery leads into the exposed snowball traverse.
    for(let a=48;a<53;a+=.39){
      k.place(track,a);
      k.part(arch,'#497bad',0,0,0,14,15,55);
      k.part(arch,ice,0,0,-2.8,13.3,14.2,6,0,1.3);
      for(let j=0;j<7;j++)k.part(cone,ice,(j-3)*2,13.1,-1,.8,2.5+Math.sin(a*7+j),.8,Math.PI);
    }
    for(const [i,at] of [4,7,16,20,30,34,46,54,57.5,59.2,64.7,67,69,72,74,91,94,98,100,104,106].entries()){
      k.place(track,at);
      for(const a of [-1,1]){
        const paint=i%2?red:blue;
        k.part(barrel,paint,a*15,2,0,.18,12,.18);
        k.part(box,paint,a*13.2,6,0,3.6,3.7,.15);
        k.part(box,white,a*13.2,6,0,2.6,.75,.18);
        k.part(box,white,a*13.2,6,0,.75,2.6,.18);
      }
    }
    for(const side of [-1,1]){
      for(let i=0;i<9;i++){
        k.place(track,100+i*.68,side*21);
        for(let r=0;r<4;r++){
          k.part(box,r%2?red:blue,side*r*1.8,r*1.35,0,2.2,2,11);
          for(let j=-3;j<=3;j++)k.part(bead,[gold,red,white,mint,blue][(i+j+r+5)%5],side*r*1.8,r*1.35+1.44,j*1.48,.49,.86,.49);
        }
      }
    }
  }
  private grove(track:Track,k:SetPiece){
    // Lanterns shaped like the beetles' acorn shells mark the crossing zones.
    for(const h of track.def.hazards??[]){
      if(h.kind!=='beetle')continue;
      k.place(track,h.at);
      const span=track.def.width/2+track.def.offroadWidth+1;
      for(const sign of [-1,1]){
        k.part(barrel,'#652e35',sign*span,3,0,.45,17,.45);
        k.part(bead,'#ffce4e',sign*span,11,0,2.2,3.25,2.2,0,1.4);
        k.part(bead,'#733546',sign*span,13.1,0,2.65,1.46,2.65);
        k.part(barrel,'#643027',sign*span,14.7,0,.44,2,.44,-sign*.28);
      }
      const motes=new SetPiece();
      for(let i=0;i<58;i++){
        const x=span*Math.sin(i*33.3), y=9+3*(x/span)**2;
        motes.part(bead,i%3?gold:white,x,y+Math.sin(i*18)*2,Math.cos(i*3.2)*5,.13,.16,.13,0,2.2);
      }
      this.animate(k.frame,motes,(o,t)=>{o.position.y=Math.sin(t*1.65);o.rotation.y=Math.sin(t*.72)*.18});
    }
  }

  private cave(track:Track,k:SetPiece){
    const {from,to}=track.def.scenery.mushroom!.cave;
    // Translucency-free jellyfish lights above both cave routes.
    for(let i=0;i<9;i++){
      k.place(track,from+(to-from)*(i+.5)/9, i%2?10:-11);
      const jelly=new SetPiece(), color=[mint,'#ee85ff','#56caff'][i%3];
      jelly.part(bead,color,0,0,0,4.8,3.1,4.8,0,1.1);
      jelly.part(hoop,white,0,-1.4,0,4.25,4.25,4,0,1.65,0,Math.PI/2);
      for(let j=0;j<7;j++){
        const a=tau*j/7, length=4+Math.cos(3*j);
        jelly.part(barrel,color,2.9*Math.cos(a),-2-length/2,2.9*Math.sin(a),.14,length,.14,.14*Math.sin(j),1.4);
      }
      this.animate(k.frame,jelly,(o,t)=>{
        o.position.y=19+3*Math.sin(t+i);
        o.rotation.y=.32*t;
        o.scale.y=1+.09*Math.sin(2*t+i);
      });
    }
  }

  private orbit(track:Track,k:SetPiece){
    // A pair of solar observatories suspended off the two jump run-ups.
    for(const r of track.def.ramps){
      if(!r.gap)continue;
      k.place(track,r.at,45);
      const satellite=new SetPiece();
      satellite.part(barrel,white,0,0,0,3.5,10,3.5);
      satellite.part(barrel,gold,0,0,0,3.7,5,3.7);
      satellite.part(cone,'#77baff',0,6,0,6,4,6,Math.PI);
      satellite.part(bead,'#ff5e9c',0,10,0,1.1,1.1,1.1,0,2);
      for(const side of [-1,1]){
        satellite.part(box,white,side*14,0,0,23,1,1);
        for(let i=0;i<5;i++)for(let j=-1;j<=1;j++){
          satellite.part(box,'#85ecff',side*(7+4*i),j*3,0,3.95,2.98,.26,0,1);
          satellite.part(box,'#4634af',side*(7+4*i),j*3,0,3.68,2.72,.38,0,.96);
        }
      }
      this.animate(k.frame,satellite,(o,t)=>{
        o.position.y=18+4*Math.sin(.5*t);
        o.rotation.set(.24,.3*Math.sin(t*.4),t*.13);
      });
    }
  }

  private plaza(track:Track,k:SetPiece){
    // Black and amber caution gantry at the entrance to moving traffic.
    const deck=track.def.scenery.mall!.deck;
    k.place(track,deck.from+.55);
    const width=track.def.width/2+track.def.offroadWidth+1;
    k.part(box,dark,0,10,0,2*width,2.6,1.2);
    for(const sign of [-1,1]){
      k.part(box,dark,sign*width,4,0,.8,14,.85);
      for(let j=0;j<5;j++)k.part(box,gold,sign*width,1+1.6*j,0,.85,.8,.9,0,1);
      for(let j=0;j<6;j++)k.part(box,gold,sign*(4+j*1.7),10,-.63,.82,2.2,.16,-sign*.52,1);
    }
    k.part(box,white,0,10.2,-.66,.5,1.25,.15,0,1.4);
    k.part(bead,white,0,9.2,-.66,.29,.28,.15,0,1.4);
    const lamps=new SetPiece();
    for(const sign of [-1,1])lamps.part(bead,'#ff6c13',sign*1.94,10,-.84,.63,.63,.31,0,2);
    this.animate(k.frame,lamps,(o,t)=>o.visible=Math.sin(t*7)>-.35);
  }

  private prizes(track:Track,k:SetPiece){
    // The warning arrow follows the real roller clock. It points away from the dispenser.
    for(const h of track.def.hazards??[]){
      if(h.kind!=='roller'||h.skin!=='carnival')continue;
      const side=h.from??1;
      k.place(track,h.at);
      k.part(box,dark,0,10,0,29,2.8,1);
      const arrow=new SetPiece();
      for(const sign of [-1,1]){
        k.part(barrel,'#ff3385',sign*14,3,0,.6,16,.6);
        k.part(bead,gold,sign*14,12,0,1.25,1.25,1.25,0,1.5);
        for(let j=-3;j<=3;j++)arrow.part(box,gold,j*2.6,sign*.45,-.64,1.55,.46,.2,-sign*side*.7,2);
      }
      const hazard=track.def.hazards!.indexOf(h);
      const roller=new Roller(hazard,h,track);
      this.animate(k.frame,arrow,(o,t,race)=>{
        o.position.y=10;
        const phase=roller.pose(race).phase;
        o.visible=phase!=='idle';
        o.position.x=side*((t*2)%1-.5)*2.6;
      });
    }
  }
}
