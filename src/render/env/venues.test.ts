import { expect, it } from 'vitest';
import * as T from 'three';
import { TRACKS } from '../../track';
import { Track } from '../../sim/track';
import { Roller } from '../../sim/hazards/roller';
import { Venue } from './venues';

// Thunderfoot Park has no Venue: its landmarks (gate, fossil, falls) are part of the jungle in env/jungle.ts.
it.each(TRACKS.filter((d) => !d.scenery?.jungle))('builds finite landmark geometry on $name', def => {
  const track = new Track(def);
  const venue = new Venue(track);
  venue.update(12.4,9.4);
  venue.group.updateMatrixWorld();
  let meshes=0;
  venue.group.traverse(o=>{
    if (!(o instanceof T.Mesh)) return;
    meshes++;
    expect(o.matrixWorld.elements.every(Number.isFinite)).toBe(true);
    expect(o.geometry.attributes.position.array.every(Number.isFinite)).toBe(true);
  });
  expect(meshes).toBeGreaterThan(0);
  expect(meshes).toBeLessThan(220);
});
it('preserves the original four lap distances and the carnival circuit', () => {
  for (const [index,length] of [[0,1773],[1,1789],[2,1785],[3,1899],[8,1680]]) {
    expect(Math.abs(new Track(TRACKS[index]).length - length)).toBeLessThan(5);
  }
});
it('signals each prize ball before it enters the road and leaves room to pass', () => {
  const track = new Track(TRACKS.find(d=>d.name==='Midnight Midway')!);
  const balls = track.def.hazards!.filter(h=>h.kind==='roller');
  expect(balls).toHaveLength(2);
  for(const [i,h] of balls.entries()){
    const ball = new Roller(i,h,track);
    let warning=0, crossing=false;
    for(let tick=0;tick<Math.ceil(h.period*60);tick++){
      const pose=ball.pose((h.phase??0)+tick/60);
      if(pose.phase==='warn') warning++;
      if(Math.abs(Number(pose.lat))<1){
        expect(warning).toBeGreaterThan(60);
        expect(Number(pose.radius)+2.5).toBeLessThan(track.def.width/2);
        crossing=true;
      }
    }
    expect(crossing).toBe(true);
  }
});
