import * as THREE from 'three';
import type { TrackSample } from '../../sim/track';

// Primary enamel, illuminated trim. Match the palette of each venue.
const LIVERIES: Record<string, [string, string]> = {
  'Ember Peaks': ['#5b2040', '#ff8235'],
  'Dockside Loop': ['#153664', '#ffbc35'],
  'Cloud Garden': ['#006b90', '#aaffd8'],
  'Switchback Summit': ['#1549a2', '#99f6ff'],
  'Autumn Speedway': ['#6a2723', '#ffbc43'],
  'Mushroom Valley': ['#932042', '#ffe39a'],
  'Rainbow Route': ['#49268c', '#ff81ef'],
  'Palm Plaza': ['#006164', '#ff9ba3'],
  'Midnight Midway': ['#341767', '#ffb536'],
  'Thunderfoot Park': ['#23482b', '#ffb03a'],
};

/** One two-sided LED fascia per course. Repaint only when a lamp changes,
 * so multiple cameras see the same signal without per-frame uploads. */
export class RaceBoard {
  readonly mesh: THREE.Mesh;
  private readonly display: THREE.CanvasTexture;
  private readonly ctx: CanvasRenderingContext2D;
  private last = -1;

  constructor(start: TrackSample, private name: string) {
    const canvas = document.createElement('canvas');
    canvas.width = 1024;
    canvas.height = 160;
    this.ctx = canvas.getContext('2d')!;
    this.display = new THREE.CanvasTexture(canvas);
    this.display.colorSpace = THREE.SRGBColorSpace;
    this.display.anisotropy = 4;
    const geo = new THREE.PlaneGeometry(8.7, 1.36);
    const mat = new THREE.MeshBasicMaterial({ map: this.display });
    this.mesh = new THREE.Mesh(geo, mat);
    this.mesh.position.set(start.x, start.y + 6.2, start.z);
    this.mesh.rotation.y = start.heading;
    // Two outward-facing signs keep type legible in the flyover and rear view.
    const rear = new THREE.Mesh(geo, mat);
    rear.rotation.y = Math.PI;
    this.mesh.add(rear);
    this.mesh.rotateY(Math.PI);
    this.mesh.translateZ(0.23);
    rear.position.z = -0.46;
    this.update();
  }

  update(seconds?: number): void {
    const phase = seconds === undefined || seconds > 2 ? 0 :
      seconds >= 0 ? 4 : Math.max(1, Math.min(3, 4 - Math.ceil(-seconds)));
    if (this.last === phase) return;
    this.last = phase;
    const c = this.ctx;
    const [paint, trim] = LIVERIES[this.name] ?? ['#16243b', '#ffd044'];
    c.fillStyle = '#12182c';
    c.fillRect(0, 0, 1024, 160);
    const enamel = c.createLinearGradient(0, 0, 0, 160);
    enamel.addColorStop(0, paint);
    enamel.addColorStop(1, '#0f1028');
    c.fillStyle = enamel;
    c.fillRect(8, 8, 1008, 144);
    c.fillStyle = trim;
    c.fillRect(12, 8, 1000, 7);
    c.fillRect(12, 145, 1000, 7);
    if (phase > 0) {
      for (let i = 0; i < 3; i++) {
        const x = 320 + i * 192;
        c.fillStyle = '#090c17';
        c.beginPath();
        c.arc(x, 80, 61, 0, Math.PI * 2);
        c.fill();
        const on = i < phase;
        c.fillStyle = !on ? '#282537' : phase === 4 ? '#42ff86' : '#ff3725';
        c.shadowColor = c.fillStyle;
        c.shadowBlur = on ? 25 : 0;
        c.beginPath();
        c.arc(x, 80, 48, 0, Math.PI * 2);
        c.fill();
        c.shadowBlur = 0;
        if (on) {
          c.fillStyle = '#ffffff8c';
          c.beginPath();
          c.ellipse(x - 11, 56, 19, 8, -0.3, 0, 2 * Math.PI);
          c.fill();
        }
      }
    } else {
      c.font = 'italic 900 91px system-ui, sans-serif';
      c.textAlign = 'center';
      c.textBaseline = 'middle';
      c.fillStyle = '#ffffff';
      c.fillText(this.name.toUpperCase(), 512, 81, 784);
    }
    for (const side of [-1, 1]) for (let i = 0; i < 2; i++) {
      const x = 512 + side * (426 + i * 38);
      c.strokeStyle = trim;
      c.lineWidth = 16;
      c.beginPath();
      c.moveTo(x + side * 22, 39);
      c.lineTo(x, 80);
      c.lineTo(x + side * 22, 121);
      c.stroke();
    }
    this.display.needsUpdate = true;
  }
}
