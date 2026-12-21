/**
 * HazardViews: draws every hazard of the current track. One view file per hazard kind
 * (geyserView.ts today; drawbridge, gust and roller views come with those kinds).
 *
 * `update(time)` is called once per rendered frame with the INTERPOLATED race time (see game.ts):
 * hazards are pure functions of the race clock, so drawing them at a time between two sim ticks
 * is exact, and the picture is as smooth as the karts, whatever the display rate.
 */
import type * as THREE from 'three';
import type { HazardSystem } from '../../sim/hazards/system';
import type { Hazard } from '../../sim/hazards/types';
import type { QualitySettings } from '../scene';
import { DrawbridgeView } from './drawbridgeView';
import { GeyserView } from './geyserView';
import { GustView } from './gustView';
import { RollerView } from './rollerView';
import { BeetleView } from './beetleView';
import { EscalatorView } from './escalatorView';
import { CarView } from './carView';
import { DinoView } from './dinoView';
import { SwingerView } from './swingerView';

export class HazardViews {
  private readonly geysers: GeyserView | null;
  private readonly rollers: RollerView | null;
  private readonly bridges: DrawbridgeView | null;
  private readonly gusts: GustView | null;
  private readonly beetles: BeetleView | null;
  private readonly escalators: EscalatorView | null;
  private readonly cars: CarView | null;
  private readonly dinos: DinoView | null;
  private readonly swingers: SwingerView | null;
  private lastTime = Number.NaN;

  constructor(
    scene: THREE.Scene,
    system: HazardSystem,
    quality: QualitySettings,
  ) {
    const ofKind = (kind: Hazard['kind']) => system.list.filter((h) => h.kind === kind);
    const geysers = ofKind('geyser');
    this.geysers = geysers.length > 0 ? new GeyserView(scene, geysers, quality) : null;
    const rollers = ofKind('roller');
    this.rollers = rollers.length > 0 ? new RollerView(scene, rollers, quality) : null;
    const bridges = ofKind('drawbridge');
    this.bridges = bridges.length > 0 ? new DrawbridgeView(scene, bridges, quality) : null;
    const gusts = ofKind('gust');
    this.gusts = gusts.length > 0 ? new GustView(scene, gusts, quality) : null;
    const beetles = ofKind('beetle');
    this.beetles = beetles.length > 0 ? new BeetleView(scene, beetles, quality) : null;
    const escalators = ofKind('escalator');
    this.escalators = escalators.length > 0 ? new EscalatorView(scene, escalators, quality) : null;
    const cars = ofKind('car');
    this.cars = cars.length > 0 ? new CarView(scene, cars, quality) : null;
    const dinos = system.list.filter((h) => h.kind === 'longneck' || h.kind === 'rex' || h.kind === 'herd');
    this.dinos = dinos.length > 0 ? new DinoView(scene, dinos) : null;
    const swingers = ofKind('swinger');
    this.swingers = swingers.length > 0 ? new SwingerView(scene, swingers) : null;
  }

  /** Pose everything at race time `time` (s). `focus` = positions of the karts the cameras follow (culls particles far away). */
  update(time: number, focus?: readonly { x: number; z: number }[]): void {
    const dt = Number.isFinite(this.lastTime) ? time - this.lastTime : 0;
    this.lastTime = time;
    this.geysers?.update(time, dt, focus);
    this.rollers?.update(time, dt, focus);
    this.bridges?.update(time);
    this.gusts?.update(time);
    this.beetles?.update(time);
    this.escalators?.update(time, focus);
    this.cars?.update(time);
    this.dinos?.update(time, focus);
    this.swingers?.update(time);
  }

  setQuality(q: QualitySettings): void {
    this.geysers?.setQuality(q);
    this.rollers?.setQuality(q);
    this.bridges?.setQuality(q);
    this.gusts?.setQuality(q);
    this.beetles?.setQuality(q);
    this.escalators?.setQuality(q);
    this.cars?.setQuality(q);
  }

  dispose(): void {
    this.geysers?.dispose();
    this.rollers?.dispose();
    this.bridges?.dispose();
    this.gusts?.dispose();
    this.beetles?.dispose();
    this.escalators?.dispose();
    this.cars?.dispose();
    this.dinos?.dispose();
    this.swingers?.dispose();
  }
}
