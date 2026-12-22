/** Vector art shared by the phone, the split-screen HUD and roulette.
 * Work in a 100-unit square so the same artwork scales down to 32px. */
import { ITEM_IDS, type ItemId } from '../sim/items/types';
export type IconPainter = (ctx: CanvasRenderingContext2D, size: number, t: number) => void;
const OUTLINE = '#140f34', cream='#fff9e3', pink='#ff3269', sky='#53faff';
const tau = Math.PI*2;

class Pen {
  constructor(readonly c: CanvasRenderingContext2D){}
  shade(top:string, bottom:string,y=12,h=76){
    const g=this.c.createLinearGradient(0,y,0,y+h);
    g.addColorStop(0,top);g.addColorStop(1,bottom);return g;
  }
  fill(color:string|CanvasGradient,w=4.5,edge=OUTLINE){
    const c=this.c;c.fillStyle=color;c.fill();
    if(w){c.strokeStyle=edge;c.lineWidth=w;c.stroke()}
  }
  path(pts:number[],color:string|CanvasGradient,w=4.5){
    const c=this.c;c.beginPath();c.moveTo(pts[0],pts[1]);
    for(let i=2;i<pts.length;i+=2)c.lineTo(pts[i],pts[i+1]);
    c.closePath();this.fill(color,w);
  }
  oval(x:number,y:number,rx:number,ry:number,color:string|CanvasGradient,w=4.5,angle=0){
    this.c.beginPath();this.c.ellipse(x,y,rx,ry,angle,0,tau);this.fill(color,w);
  }
  line(pts:number[],color:string,w:number){
    const c=this.c;c.beginPath();c.moveTo(pts[0],pts[1]);
    for(let i=2;i<pts.length;i+=2)c.lineTo(pts[i],pts[i+1]);
    c.lineWidth=w;c.strokeStyle=color;c.stroke();
  }
  gleam(x:number,y:number,r:number){
    this.path([x,y-r,x+r*.28,y-r*.23,x+r*.84,y,x+r*.28,y+r*.23,x,y+r,x-r*.27,y+r*.22,x-r*.85,y,x-r*.26,y-r*.24],cream,0);
  }
  orbit(x:number,y:number,a:number){
    this.c.translate(x,y);this.c.rotate(a);this.c.translate(-x,-y);
  }
}
function art(draw:(p:Pen,t:number)=>void):IconPainter{
  return (c,size,t)=>{
    c.save(); c.scale(size/100,size/100); c.lineCap='round'; c.lineJoin='round';
    draw(new Pen(c),t*.001);c.restore();
  };
}
const dash=art((p,t)=>{
  const c=p.c;p.orbit(50,50,.19);
  c.beginPath();c.moveTo(42,94);c.bezierCurveTo(3,83,8,58,27,34);
  c.lineTo(28,50);c.quadraticCurveTo(48,31,38,5);c.quadraticCurveTo(69,20,67,47);
  c.lineTo(80,27);c.bezierCurveTo(92,58,92,88,58,94);c.closePath();p.fill(p.shade('#ffb008','#f52628'));
  p.path([20,73,49,44,81,73,69,74,49,61,31,76], '#ffde32',3);
  p.path([24,53,49,26+2*Math.sin(t*9),77,53,63,52,49,42,36,53],cream,3.5);
  p.oval(50,82,12,7,'#ffeb67',0);
});
const slick=art(p=>{
  const c=p.c;
  for(const side of [-1,1]){
    c.save();c.translate(50,0);c.scale(side,1);
    c.beginPath();c.moveTo(-4,48);c.quadraticCurveTo(14,61,26,40);c.quadraticCurveTo(48,20,44,45);
    c.bezierCurveTo(28,36,40,78,0,76);c.closePath();p.fill(p.shade('#ffff9b','#ffa113',36,36));
    p.line([18,54,27,42,34,39],cream,4);c.restore();
  }
  c.beginPath();c.moveTo(39,55);c.quadraticCurveTo(51,71,24,80);c.quadraticCurveTo(12,80,15,91);
  c.quadraticCurveTo(69,98,63,51);c.closePath();p.fill(p.shade('#fff78c','#ffad00',47,38));
  p.oval(49,54,15,9,'#fff8b2',3.6);
  p.path([39,55,44,32,33,17,42,10,58,27,60,55],p.shade('#ffff87','#ffbc01',10,48));
  p.line([41,15,37,18],OUTLINE,8);p.line([49,31,46,45],cream,4);
});
const ricochet=art(p=>{
  const pts=[7,78,28,37,45,77,69,32];
  p.line(pts,OUTLINE,17);p.line(pts,'#70ef65',8);
  p.oval(66,37,27,27,p.shade('#bfff40','#00985c',13,48));
  p.oval(66,37,28,12,'#e6ff58',3.4,-.53);
  p.oval(66,37,14,14,'#103b45',3);
  p.oval(66,37,8,8,'#64ff97',0);p.gleam(54,21,9);
});
const seeker=art((p,t)=>{
  const c=p.c;
  c.beginPath();c.arc(50,50,35,0,tau);c.strokeStyle=OUTLINE;c.lineWidth=11;c.stroke();c.strokeStyle=pink;c.lineWidth=5;c.stroke();
  for(let j=0;j<4;j++){
    p.line([50,5,50,23],OUTLINE,12);p.line([50,5,50,23],pink,6);p.orbit(50,50,Math.PI/2);
  }
  p.orbit(50,50,.77);
  p.path([37,52,29,72,50,65,71,72,63,52],pink);
  p.path([39,67,39,38,50,16,61,38,61,67],cream);
  p.path([39,39,50,16,61,39],pink,3.4);
  p.oval(50,51,6,6,sky,3);
  p.path([43,70,50,87+4*Math.sin(18*t),57,70],'#ffba23',3);
});
const nova=art((p,t)=>{
  p.orbit(50,50,.22*Math.sin(t*3));
  const ray:number[]=[];
  for(let i=0;i<16;i++){
    const r=i%2?24:i%4?39:46;
    ray.push(50+r*Math.sin(i*tau/16),50-r*Math.cos(i*tau/16));
  }
  p.path(ray,p.shade('#fff864','#ff7420'));
  p.oval(50,50,22,22,p.shade('#aaffff','#009cff',27,48),4);
  p.gleam(49,49,16+2*Math.sin(t*5));p.gleam(80,21,8);
});
const jumble=art((p,t)=>{
  p.orbit(50,50,-.17+.08*Math.cos(t*4));
  p.oval(50,50,36,35,p.shade('#a581ff','#4020a7'));
  for(let i=0;i<2;i++){
    p.path([6,44,28,24,56,24,56,12,92,33,56,54,56,42,33,42,19,56],i?sky:'#d4ff4d',4);
    p.orbit(50,50,Math.PI);
  }
});
const storm=art((p,t)=>{
  const c=p.c;
  c.beginPath();c.moveTo(24,62);c.bezierCurveTo(2,62,1,27,25,28);c.bezierCurveTo(29,0,69,0,73,27);
  c.bezierCurveTo(96,20,101,63,78,62);c.closePath();p.fill(p.shade('#b3a8ff','#454578',9,53));
  p.line([34,26,42,19,51,18],cream,4);
  p.path([48,36,72,36,58,56,72,56,32,95,41,67,26,67],p.shade('#fffeda','#ffc000',36,48));
  if(Math.sin(t*6)>.1)p.gleam(78,25,9);
});
const rocket=art((p,t)=>{
  const c=p.c;p.orbit(50,50,.69);
  p.path([36,64,50,101+5*Math.sin(t*15),64,64],'#ff7922',4);
  p.path([40,68,50,89,60,68],'#ffed56',0);
  p.path([34,41,20,62,19,79,50,66,81,79,80,62,66,41],'#986aff');
  c.beginPath();c.moveTo(33,69);c.quadraticCurveTo(21,22,50,0);c.quadraticCurveTo(79,22,67,69);c.closePath();p.fill(p.shade('#ff9de3','#e22279',2,69));
  p.path([33,23,50,0,67,23],cream,4);
  p.oval(50,44,12,12,p.shade(cream,'#05b8f2',33,20));p.gleam(46,41,6);
  p.line([34,64,66,64],cream,5);
});
const hunter=art((p,t)=>{
  const c=p.c;
  for(const side of [-1,1]){
    c.save();c.translate(50,49);c.scale(side,1);c.rotate(.12*Math.sin(t*9));
    p.path([16,-10,46,-32,43,-7,35,-8,38,7,21,16],'#ffb221');
    p.line([26,-2,39,-15],cream,3);c.restore();
  }
  p.path([21,37,28,18,40,25,50,8,61,25,73,18,78,40,77,73,64,69,50,90,36,69,25,73],p.shade('#bc72ff','#5421ae'));
  p.oval(50,50,29,25,'#5622ad',4);
  p.oval(50,50,24,14,cream,4);
  p.oval(50+3*Math.sin(t*3),50,10,12,pink,3);
  p.oval(50+3*Math.sin(t*3),50,4,8,OUTLINE,0);p.gleam(45,45,5);
});
const cheers=art((p,t)=>{
  // Two cups knocking together: they lean in, touch, and splash.
  const k=Math.max(0,Math.sin(t*5)), c=p.c;
  for(const side of [-1,1]){
    c.save();c.translate(50,54);c.scale(side,1);c.rotate(.16+.1*k);
    p.path([4,-26,40,-26,35,32,9,32],p.shade(side<0?'#ff5d73':'#3fa7ff',side<0?'#c21d46':'#1c5fd0',-26,58));
    p.path([4,-26,40,-26,39,-14,5,-14],cream,4);
    c.restore();
  }
  p.gleam(50,14,6+7*k);
});
function crate(color:string,base:string){
  return art((p,t)=>{
    p.orbit(50,50,-.18+.065*Math.sin(4*t));
    const c=p.c;
    for(const y of [18,10]){
      c.beginPath();c.roundRect(13,y,74,72,15);p.fill(y===18?base:p.shade(color,base));
    }
    c.beginPath();c.roundRect(22,19,56,54,10);p.fill(base,2.7);
    c.font='1000 52px system-ui,sans-serif';c.textAlign='center';c.textBaseline='middle';c.fillStyle=cream;c.fillText('?',50,45);
    p.gleam(22,21,9);
  });
}
const decoy=crate('#ff7a5e','#c90f38'), unknown=crate('#83fbff','#415adf');
export const ITEM_ICONS: Record<ItemId, IconPainter> = { dash, slick, ricochet, seeker, nova, jumble, storm, rocket, hunter, decoy, cheers };

/** Icons that move over time, so the host view must keep redrawing them. */
export function isIconAnimated(id: string): boolean {
  return id === 'dash' || id === 'cheers' || id === 'hunter' || id === 'decoy' || id === 'nova' || id === 'seeker' || id === 'jumble' || id === 'storm' || id === 'rocket';
}

/** Draw `id` (any string; unknown ids get a "?"), plus a "×N" badge if count > 1. Clears nothing. */
export function paintItemIcon(ctx: CanvasRenderingContext2D, id: string, size: number, t: number, count = 1): void {
  const painter = (ITEM_ICONS as Record<string, IconPainter | undefined>)[id] ?? unknown;
  painter(ctx, size, t);
  if (count > 1) paintBadge(ctx, size, `×${count}`);
}

/** Bold pill-shaped badge in the bottom-right corner. */
function paintBadge(ctx: CanvasRenderingContext2D, size: number, text: string): void {
  const w = size * 0.4, h = size * 0.3;
  const x = size - w - size * 0.02, y = size - h - size * 0.02;
  ctx.save();
  ctx.beginPath();
  ctx.roundRect(x, y, w, h, h / 2);
  ctx.fillStyle = '#ffffff';
  ctx.fill();
  ctx.lineWidth = size * 0.04;
  ctx.strokeStyle = OUTLINE;
  ctx.stroke();
  ctx.font = `900 ${Math.round(h * 0.78)}px system-ui, sans-serif`;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillStyle = OUTLINE;
  ctx.fillText(text, x + w / 2, y + h / 2 + h * 0.05);
  ctx.restore();
}

/** "Rolling the dice": flicker through all icons (one per ~90 ms) with a scale pulse. */
export function paintRoulette(ctx: CanvasRenderingContext2D, size: number, t: number): void {
  const step = Math.floor(t / 90);
  const id = ITEM_IDS[step % ITEM_IDS.length];
  const phase = (t % 90) / 90; // 0..1 within the current icon
  const scale = 0.88 + 0.14 * Math.sin(phase * Math.PI);
  ctx.save();
  ctx.translate(size / 2, size / 2);
  ctx.scale(scale, scale);
  ctx.translate(-size / 2, -size / 2);
  ITEM_ICONS[id](ctx, size, t);
  ctx.restore();
}
