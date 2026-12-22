/**
 * Canvas textures and small helpers for Palm Plaza's look (see mall.ts and mallShell.ts). Everything is drawn in code and
 * ORIGINAL: the display windows, awnings and wall decorations are made-up shop scenes, no real brands.
 */
import * as THREE from 'three';

export const rand = (seed: number) => {
  let s = seed >>> 0;
  return () => {
    s = (s + 0x6d2b79f5) >>> 0;
    let t = s;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
};

export function canvas(w: number, h: number): [HTMLCanvasElement, CanvasRenderingContext2D] {
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  return [c, c.getContext('2d')!];
}

export function tex(c: HTMLCanvasElement, repeat = true): THREE.CanvasTexture {
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  if (repeat) t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.anisotropy = 4;
  return t;
}

/** Bright colours of the mall's palette (signs, panels, awnings, flowers). */
export const PALETTE = ['#ff6b6b', '#2ec4b6', '#ffbe0b', '#8338ec', '#3a86ff', '#fb5607', '#06d6a0', '#ef476f'];

/**
 * A row of shopfronts (24 x 9 m per repeat, three shops of 8 m): cream pilasters with lamps, a coloured fascia with a
 * wordless emblem, a striped awning, and behind the glass a warmly lit interior with shelves, figures and a door. Seen at
 * speed the walls read as a lively arcade instead of plain painted panels.
 */
export function facadeTexture(): THREE.CanvasTexture {
  const [W, H] = [1024, 384];
  const [c, g] = canvas(W, H);
  const rnd = rand(21);
  const shops = [['#e8604f', '#fff1dd'], ['#148f86', '#fff6e2'], ['#e9ac2f', '#fff3e6']];
  const goods = ['#ff8b73', '#38b6a8', '#ffd166', '#f7f1e3', '#7d9be0', '#ffabbd'];
  shops.forEach(([color, wall], i) => {
    const w = W / 3;
    const x = i * w;
    g.fillStyle = wall;
    g.fillRect(x, 0, w, H);
    // Fascia with an emblem: a disc, a ring or a leaf pair between two bars.
    g.fillStyle = color;
    g.fillRect(x + 22, 30, w - 44, 74);
    g.fillStyle = 'rgba(255,255,255,0.92)';
    g.beginPath();
    if (i === 2) {
      g.ellipse(x + w / 2 - 15, 67, 26, 11, 0.6, 0, 6.3);
      g.ellipse(x + w / 2 + 15, 67, 26, 11, -0.6, 0, 6.3);
    } else g.arc(x + w / 2, 67, 24, 0, 6.3);
    g.fill();
    if (i === 1) {
      g.fillStyle = color;
      g.beginPath();
      g.arc(x + w / 2, 67, 12, 0, 6.3);
      g.fill();
    }
    g.fillStyle = 'rgba(255,255,255,0.7)';
    for (const side of [-1, 1]) g.fillRect(x + w / 2 + side * 78 - 34, 62, 68, 10);
    // The lit window.
    const y0 = 150;
    const glow = g.createLinearGradient(0, y0, 0, H - 22);
    glow.addColorStop(0, '#fff0bd');
    glow.addColorStop(0.55, '#f6c98a');
    glow.addColorStop(1, '#b9805a');
    g.fillStyle = glow;
    g.fillRect(x + 26, y0, w - 52, H - 22 - y0);
    for (const shelf of [212, 262]) {
      g.fillStyle = '#8a5a3c';
      g.fillRect(x + 34, shelf, w - 68, 5);
      for (let k = 0; k < 13; k++) {
        const [pw, ph] = [9 + rnd() * 9, 14 + rnd() * 20];
        g.fillStyle = goods[Math.floor(rnd() * goods.length)];
        g.fillRect(x + 40 + k * 20, shelf - ph, pw, ph);
      }
    }
    // Two display figures and the door.
    const door = x + (i === 1 ? w / 2 - 34 : i ? 40 : w - 112);
    for (const k of [0, 1]) {
      const fx = x + (i === 1 ? 62 + k * 214 : i ? 170 + k * 80 : 70 + k * 80);
      g.fillStyle = goods[(i * 2 + k) % goods.length];
      g.beginPath();
      g.moveTo(fx - 9, 282);
      g.lineTo(fx + 9, 282);
      g.lineTo(fx + 19, 346);
      g.lineTo(fx - 19, 346);
      g.fill();
      g.fillStyle = '#6b4636';
      g.beginPath();
      g.arc(fx, 270, 10, 0, 6.3);
      g.fill();
    }
    g.fillStyle = '#ffe9b4';
    g.fillRect(door, 218, 70, H - 22 - 218);
    g.strokeStyle = '#31506a';
    g.lineWidth = 6;
    g.strokeRect(door, 218, 70, H - 22 - 218);
    g.strokeRect(x + 26, y0, w - 52, H - 22 - y0);
    g.fillStyle = 'rgba(255,255,255,0.16)'; // reflection
    g.beginPath();
    g.moveTo(x + 60, y0);
    g.lineTo(x + 120, y0);
    g.lineTo(x + 60, H - 22);
    g.lineTo(x + 26, H - 22);
    g.lineTo(x + 26, 250);
    g.fill();
    // Striped awning with a scalloped hem.
    for (let k = 0; k < 14; k++) {
      const aw = (w - 32) / 14;
      g.fillStyle = k % 2 ? '#fffaf0' : color;
      g.fillRect(x + 16 + k * aw, 116, aw + 0.5, 38);
      g.beginPath();
      g.arc(x + 16 + (k + 0.5) * aw, 154, aw / 2, 0, Math.PI);
      g.fill();
    }
    g.fillStyle = 'rgba(60,30,10,0.18)';
    g.fillRect(x + 16, 146, w - 32, 6);
    // Pilaster and its lamp.
    g.fillStyle = '#fffaf0';
    g.fillRect(x - 13, 0, 26, H);
    g.fillRect(x + w - 13, 0, 26, H);
    g.fillStyle = '#ffd98a';
    g.beginPath();
    g.arc(x, 132, 9, 0, 6.3);
    g.arc(x + w, 132, 9, 0, 6.3);
    g.fill();
  });
  g.fillStyle = '#7a5644';
  g.fillRect(0, H - 22, W, 22); // base board (the texture's bottom)
  g.fillStyle = '#d9a94e';
  g.fillRect(0, 0, W, 10); // cornice (the top)
  return tex(c);
}

/**
 * Windows of the hotels and houses outside (4 x 4 windows, one per ~4 x 3.5 m): white wall that the vertex colour tints,
 * blue glass with a sill and a balcony rail. `lit` draws only the few lamps that are on, for the emissive map.
 */
export function windowTexture(lit: boolean): THREE.CanvasTexture {
  const [c, g] = canvas(256, 256);
  g.fillStyle = lit ? '#000' : '#fff';
  g.fillRect(0, 0, 256, 256);
  for (let i = 0; i < 4; i++) {
    for (let j = 0; j < 4; j++) {
      const [x, y] = [i * 64 + 13, j * 64 + 13];
      const on = (i === 1 && j === 0) || (i === 3 && j === 2);
      if (lit) {
        if (on) {
          g.fillStyle = '#ffc772';
          g.fillRect(x, y, 38, 38);
        }
        continue;
      }
      const sky = g.createLinearGradient(0, y, 0, y + 38);
      sky.addColorStop(0, on ? '#ffdf9e' : '#4f86a8');
      sky.addColorStop(1, on ? '#f0b46a' : '#9ccbdc');
      g.fillStyle = sky;
      g.fillRect(x, y, 38, 38);
      g.fillStyle = '#e8e2d6';
      g.fillRect(x + 17, y, 4, 38);
      g.fillStyle = 'rgba(70,60,60,0.35)';
      g.fillRect(x - 7, y + 40, 52, 5); // the balcony's shadow line
      g.fillStyle = '#d3cdc4';
      g.fillRect(x - 7, y + 30, 52, 3);
    }
  }
  return tex(c);
}

/** The plaza's paving (12 m per repeat): pale stone with two waves of rose and teal pebbles, like a seaside promenade. */
export function promenadeTexture(): THREE.CanvasTexture {
  const S = 512;
  const [c, g] = canvas(S, S);
  const rnd = rand(9);
  g.fillStyle = '#e6cda2';
  g.fillRect(0, 0, S, S);
  for (let i = 0; i < 16; i++) for (let j = 0; j < 16; j++) {
    const k = rnd();
    g.fillStyle = k < 0.5 ? `rgba(190,150,105,${0.05 + k * 0.2})` : `rgba(255,250,235,${(k - 0.5) * 0.5})`;
    g.fillRect(i * 32 + (j % 2) * 16, j * 32, 31, 31);
  }
  for (const [y0, color, width] of [[128, 'rgba(217,154,120,0.7)', 40], [384, 'rgba(127,185,171,0.75)', 40]] as const) {
    g.strokeStyle = color;
    g.lineWidth = width;
    g.beginPath();
    for (let x = -32; x <= S + 32; x += 8) g.lineTo(x, y0 + 46 * Math.sin((x / S) * Math.PI * 4));
    g.stroke();
  }
  return tex(c);
}

/**
 * The clerestory above the shops (24 m per repeat, 8 m tall): tall panes with slim dark mullions, pale sky-glass with a
 * hazy skyline and palms behind (the view "outside"), and a diagonal sun streak.
 */
export function clerestoryTexture(): THREE.CanvasTexture {
  const [c, g] = canvas(512, 192);
  const rnd = rand(77);
  for (let i = 0; i < 4; i++) {
    for (let j = 0; j < 2; j++) {
      const x = i * 128;
      const y = j * 96;
      const grd = g.createLinearGradient(0, y, 0, y + 96);
      grd.addColorStop(0, '#9fd6ff');
      grd.addColorStop(1, '#f1f8ff');
      g.fillStyle = grd;
      g.fillRect(x, y, 128, 96);
      g.fillStyle = 'rgba(150,180,205,0.55)';
      for (let k = 0; k < 7; k++) {
        const w = 10 + rnd() * 14;
        const h = 14 + rnd() * 34;
        g.fillRect(x + 4 + k * 17, y + 96 - h, w, h);
      }
      g.fillStyle = 'rgba(255,255,255,0.35)';
      g.beginPath();
      g.moveTo(x + 20, y);
      g.lineTo(x + 50, y);
      g.lineTo(x + 100, y + 96);
      g.lineTo(x + 70, y + 96);
      g.fill();
    }
  }
  g.fillStyle = '#2f5568';
  for (let i = 0; i <= 4; i++) g.fillRect(i * 128 - 3, 0, 6, 192);
  for (let j = 0; j <= 2; j++) g.fillRect(0, j * 96 - 3, 512, 6);
  return tex(c);
}

/** 8 made-up display windows (4 x 2 of 256 x 192): clothes, shoes, books, toys, ice cream, plants, gadgets, hats. */
export function displayAtlas(): { map: THREE.CanvasTexture; uv: (i: number) => [number, number, number, number] } {
  const [c, g] = canvas(1024, 384);
  const rnd = rand(31);
  const walls = ['#ffe3ee', '#e6f0ff', '#fff0cf', '#e7f8e6', '#fff4ea', '#e8fbe8', '#e5e8ff', '#fde8d4'];
  for (let i = 0; i < 8; i++) {
    const x = (i % 4) * 256;
    const y = Math.floor(i / 4) * 192;
    // The shop's inside: a warm wall, a shiny floor, a bright ceiling lamp strip.
    const wall = g.createLinearGradient(0, y, 0, y + 192);
    wall.addColorStop(0, '#ffffff');
    wall.addColorStop(0.15, walls[i]);
    wall.addColorStop(1, walls[i]);
    g.fillStyle = wall;
    g.fillRect(x, y, 256, 192);
    g.fillStyle = 'rgba(120,90,70,0.35)';
    g.fillRect(x, y + 168, 256, 24);
    g.fillStyle = '#fff6c8';
    g.fillRect(x + 20, y + 4, 216, 6);
    const shelf = (sy: number) => {
      g.fillStyle = '#9b7653';
      g.fillRect(x + 14, y + sy, 228, 5);
    };
    const pick = () => PALETTE[Math.floor(rnd() * PALETTE.length)];
    if (i === 0) {
      // Clothes: three mannequins in dresses on a pedestal row.
      for (let k = 0; k < 3; k++) {
        const cx = x + 50 + k * 78;
        g.fillStyle = '#e8d9c4';
        g.beginPath();
        g.arc(cx, y + 52, 10, 0, Math.PI * 2);
        g.fill();
        g.fillStyle = pick();
        g.beginPath();
        g.moveTo(cx - 12, y + 66);
        g.lineTo(cx + 12, y + 66);
        g.lineTo(cx + 26, y + 150);
        g.lineTo(cx - 26, y + 150);
        g.fill();
        g.fillStyle = '#6b5846';
        g.fillRect(cx - 22, y + 150, 44, 10);
      }
    } else if (i === 1) {
      // Shoes on three shelves.
      for (let r = 0; r < 3; r++) {
        shelf(60 + r * 36);
        for (let k = 0; k < 6; k++) {
          g.fillStyle = pick();
          g.beginPath();
          g.ellipse(x + 38 + k * 34, y + 54 + r * 36, 13, 6, 0, 0, Math.PI * 2);
          g.fill();
        }
      }
    } else if (i === 2) {
      // Books: coloured spines.
      for (let r = 0; r < 3; r++) {
        shelf(62 + r * 38);
        for (let k = 0; k < 16; k++) {
          g.fillStyle = pick();
          const h = 22 + rnd() * 10;
          g.fillRect(x + 18 + k * 14, y + 62 + r * 38 - h, 11, h);
        }
      }
    } else if (i === 3) {
      // Toys: blocks, balls, a teddy, balloons.
      shelf(100);
      shelf(150);
      for (let k = 0; k < 5; k++) {
        g.fillStyle = pick();
        g.fillRect(x + 24 + k * 40, y + 78, 22, 22);
        g.beginPath();
        g.arc(x + 46 + k * 40, y + 134, 12, 0, Math.PI * 2);
        g.fill();
      }
      g.fillStyle = '#b57b4a';
      g.beginPath();
      g.arc(x + 128, y + 128, 17, 0, Math.PI * 2);
      g.arc(x + 114, y + 112, 7, 0, Math.PI * 2);
      g.arc(x + 142, y + 112, 7, 0, Math.PI * 2);
      g.fill();
      for (let k = 0; k < 4; k++) {
        g.fillStyle = pick();
        g.beginPath();
        g.ellipse(x + 40 + k * 56, y + 34, 11, 14, 0, 0, Math.PI * 2);
        g.fill();
      }
    } else if (i === 4) {
      // Ice-cream parlour: a counter with cones and a menu board.
      g.fillStyle = '#ffffff';
      g.fillRect(x + 14, y + 110, 228, 58);
      g.fillStyle = '#ff8fab';
      g.fillRect(x + 14, y + 110, 228, 8);
      for (let k = 0; k < 6; k++) {
        g.fillStyle = '#e9c46a';
        g.beginPath();
        g.moveTo(x + 34 + k * 36, y + 106);
        g.lineTo(x + 52 + k * 36, y + 106);
        g.lineTo(x + 43 + k * 36, y + 134);
        g.fill();
        g.fillStyle = pick();
        g.beginPath();
        g.arc(x + 43 + k * 36, y + 100, 11, 0, Math.PI * 2);
        g.fill();
      }
      g.fillStyle = '#2b3a42';
      g.fillRect(x + 70, y + 22, 116, 44);
      g.fillStyle = '#ffe28a';
      for (let k = 0; k < 4; k++) g.fillRect(x + 80, y + 30 + k * 9, 60 + (k % 2) * 30, 4);
    } else if (i === 5) {
      // Plants: pots on tiered shelves.
      for (let r = 0; r < 3; r++) {
        shelf(70 + r * 38);
        for (let k = 0; k < 6; k++) {
          const px = x + 36 + k * 36;
          const py = y + 70 + r * 38;
          g.fillStyle = '#c8734a';
          g.fillRect(px - 8, py - 12, 16, 12);
          g.fillStyle = k % 2 ? '#2f9e4f' : '#52c26a';
          g.beginPath();
          g.arc(px, py - 20, 11, 0, Math.PI * 2);
          g.fill();
          g.fillStyle = pick();
          g.beginPath();
          g.arc(px + 4, py - 24, 4, 0, Math.PI * 2);
          g.fill();
        }
      }
    } else if (i === 6) {
      // Gadgets: glowing screens and headphones.
      for (let k = 0; k < 4; k++) {
        g.fillStyle = '#1f2937';
        g.fillRect(x + 18 + k * 58, y + 40, 48, 34);
        g.fillStyle = ['#4cc9f0', '#f72585', '#fee440', '#80ed99'][k];
        g.fillRect(x + 22 + k * 58, y + 44, 40, 26);
      }
      shelf(110);
      for (let k = 0; k < 4; k++) {
        g.strokeStyle = pick();
        g.lineWidth = 5;
        g.beginPath();
        g.arc(x + 44 + k * 56, y + 100, 14, Math.PI, 0);
        g.stroke();
        g.fillStyle = '#222';
        g.fillRect(x + 28 + k * 56, y + 98, 7, 12);
        g.fillRect(x + 52 + k * 56, y + 98, 7, 12);
      }
    } else {
      // Hats and bags on pegs.
      for (let k = 0; k < 5; k++) {
        const cx = x + 36 + k * 46;
        g.fillStyle = pick();
        g.beginPath();
        g.ellipse(cx, y + 62, 20, 6, 0, 0, Math.PI * 2);
        g.fill();
        g.fillRect(cx - 11, y + 46, 22, 16);
        g.fillStyle = pick();
        g.fillRect(cx - 14, y + 110, 28, 26);
        g.strokeStyle = '#6b4a2f';
        g.lineWidth = 3;
        g.beginPath();
        g.arc(cx, y + 110, 9, Math.PI, 0);
        g.stroke();
      }
    }
    // A glass door frame and a soft reflection streak.
    g.fillStyle = 'rgba(255,255,255,0.22)';
    g.beginPath();
    g.moveTo(x + 150, y);
    g.lineTo(x + 190, y);
    g.lineTo(x + 120, y + 192);
    g.lineTo(x + 80, y + 192);
    g.fill();
  }
  return { map: tex(c, false), uv: (i) => [((i % 4) * 256) / 1024, 1 - (Math.floor(i / 4) * 192 + 192) / 384, 256 / 1024, 192 / 384] };
}

/** 8 awning stripe rows (512 x 16 each): a bright colour and white, 26 stripes across a shop's 13 m. */
export function awningAtlas(): { map: THREE.CanvasTexture; uv: (i: number) => [number, number, number, number] } {
  const [c, g] = canvas(512, 128);
  for (let i = 0; i < 8; i++) {
    for (let k = 0; k < 26; k++) {
      g.fillStyle = k % 2 ? '#fffdf6' : PALETTE[i];
      g.fillRect((k * 512) / 26, i * 16, 512 / 26 + 1, 16);
    }
  }
  return { map: tex(c, false), uv: (i) => [0, 1 - (i + 1) / 8, 1, 1 / 8] };
}

/** A soft vertical light shaft for the sunbeams (bright in the middle, fading at the sides and both ends). */
export function beamTexture(): THREE.CanvasTexture {
  const [c, g] = canvas(64, 256);
  const img = g.createImageData(64, 256);
  for (let y = 0; y < 256; y++) {
    for (let x = 0; x < 64; x++) {
      const u = 1 - Math.abs(x / 63 - 0.5) * 2;
      const v = Math.sin((y / 255) * Math.PI);
      const a = Math.min(1, u * 1.4) ** 1.5 * v ** 0.8;
      const k = (y * 64 + x) * 4;
      img.data[k] = img.data[k + 1] = img.data[k + 2] = 255;
      img.data[k + 3] = Math.round(a * 255);
    }
  }
  g.putImageData(img, 0, 0);
  return tex(c, false);
}

/** The glass roof: a fine 3 m silver lattice on tinted glass (alpha), 12 m per repeat. */
export function roofTexture(): THREE.CanvasTexture {
  const [c, g] = canvas(256, 256);
  g.fillStyle = 'rgba(120,200,240,0.26)';
  g.fillRect(0, 0, 256, 256);
  g.fillStyle = 'rgba(255,255,255,0.12)';
  g.beginPath();
  g.moveTo(0, 256);
  g.lineTo(256, 0);
  g.lineTo(256, 90);
  g.lineTo(90, 256);
  g.fill();
  g.fillStyle = 'rgba(205,215,225,0.95)';
  for (let i = 0; i < 4; i++) {
    g.fillRect(i * 64 - 2, 0, 4, 256);
    g.fillRect(0, i * 64 - 2, 256, 4);
  }
  return tex(c);
}

/** Leafy hedge. */
export function hedgeTexture(): THREE.CanvasTexture {
  const [c, g] = canvas(128, 128);
  const rnd = rand(9);
  g.fillStyle = '#2f8a3f';
  g.fillRect(0, 0, 128, 128);
  for (let i = 0; i < 700; i++) {
    const k = rnd();
    g.fillStyle = k < 0.5 ? '#3fae52' : k < 0.8 ? '#226f33' : '#68c768';
    g.beginPath();
    g.arc(rnd() * 128, rnd() * 128, 2 + rnd() * 4, 0, Math.PI * 2);
    g.fill();
  }
  return tex(c);
}

/** Water ripples (the fountain pool and the tiers). */
export function waterTexture(): THREE.CanvasTexture {
  const [c, g] = canvas(128, 128);
  g.fillStyle = '#58bdea';
  g.fillRect(0, 0, 128, 128);
  const rnd = rand(21);
  g.strokeStyle = 'rgba(255,255,255,0.5)';
  g.lineWidth = 2;
  for (let i = 0; i < 26; i++) {
    g.beginPath();
    g.arc(rnd() * 128, rnd() * 128, 6 + rnd() * 18, 0, Math.PI * (0.6 + rnd()));
    g.stroke();
  }
  return tex(c);
}
