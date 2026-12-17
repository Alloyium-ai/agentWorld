import { CanvasTexture, Mesh, MeshLambertMaterial, PlaneGeometry, SRGBColorSpace } from 'three';
import { onShore } from '../../core/islands.ts';
import type { Island, Layout, Terrain } from '../../core/types.ts';
import { Batch, seeded } from './geometry.ts';

export const biomes = {
  forest:   { title: 'Wet forest', land: '#91a55b', patch: '#445937', path: '#ba9761', pin: '#b3e188' },
  highland: { title: 'Cold highland', land: '#dde9eb', patch: '#739ab7', path: '#95a5ac', pin: '#b4deff' },
  prairie:  { title: 'Dry prairie', land: '#d9a04e', patch: '#a5592e', path: '#e4b973', pin: '#ffd27c' },
  marsh:    { title: 'Salt marsh', land: '#7ea888', patch: '#216667', path: '#abaf73', pin: '#7de8d6' }
};

// One baked surface for WebGL and the scanline fallback. Coordinates are in
// metres and projected directly from the same shoreline used by the server.
export function islandFloor(terrain: Terrain) {
  const map = terrain.layout!;
  const rng = seeded(map.seed);
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = 2048;
  const c = canvas.getContext('2d')!;
  const size = 460;
  c.translate(1024, 1024);
  c.scale(2048 / size, 2048 / size);
  c.fillStyle = '#176887';
  c.fillRect(-230, -230, size, size);
  for (const i of map.islands) {
    const edge = i.outline;
    c.beginPath();
    for (const p of edge) c.lineTo(p.x / 1000, p.z / 1000);
    c.closePath();
    c.lineJoin = 'round';
    for (const [w, paint] of [[21, '#177d92'],[13, '#2195a0'],[7, '#4abcc1'],[3, '#87d8ca'],[1, '#defff7']] as const) {
      c.strokeStyle = paint;
      c.lineWidth = w;
      c.stroke();
    }
  }
  for (let n = 0; n < 32000; n++) {
    const x = rng() * size - 230, z = rng() * size - 230;
    const w = .45 + rng() * 6, h = .16 + rng() * .77;
    c.fillStyle = n % 9 === 0 ? '#d5fffe77' : n % 2 ? '#67cfd12a' : '#03477521';
    c.beginPath();
    c.moveTo(x, z); c.lineTo(x + w, z - h); c.lineTo(x + w * .32, z + .15);
    c.fill();
  }
  for (const i of map.islands) {
    const color = biomes[i.climate];
    c.save();
    c.beginPath();
    for (const p of i.outline) c.lineTo(p.x / 1000, p.z / 1000);
    c.closePath();
    c.clip();
    c.fillStyle = color.land;
    c.fill();
    c.lineWidth = 9;
    c.strokeStyle = i.climate === 'highland' ? '#b4c5d0' : '#e6c886';
    c.stroke();
    c.lineWidth = 3;
    c.strokeStyle = '#ffe0a5';
    c.stroke();
    c.translate(i.x / 1000, i.z / 1000);
    for (let j = 0; j < 3900; j++) {
      const x = rng() * 112 - 56, z = rng() * 112 - 56;
      const w = j % 7 ? .08 + rng() * .42 : rng() * 4.4;
      c.fillStyle = j % 2 ? color.patch + '29' : '#fff4da38';
      c.beginPath();
      c.moveTo(x - w, z); c.lineTo(x + w * .5, z - w * .58);
      c.lineTo(x + w, z + w * .13); c.lineTo(x, z + w * .57);
      c.fill();
    }
    c.fillStyle = color.path;
    for (const v of [-16, 16]) c.fillRect(-32, v - 1.3, 64, 2.6);
    c.fillRect(-56, -2.75, 112, 5.5);
    c.fillRect(-3.65, -56, 7.3, 112);
    c.fillStyle = i.id === 'pinefall' ? '#636466' : color.patch + '58';
    c.fillRect(-3, -56, 6.3, 112);
    c.fillStyle = '#fff2b479';
    for (let v = -54; v < 55; v += 4) {
      c.fillRect(-.18, v, .36, 2);
      c.fillRect(v, -.11, 1.9, .22);
    }
    for (const lot of i.plots) {
      const w = lot.width / 1000, h = lot.depth / 1000;
      const x = (lot.x - i.x) / 1000, z = (lot.z - i.z) / 1000;
      c.fillStyle = '#f4dc9330';
      c.fillRect(x-w/2,z-h/2,w,h);
      c.setLineDash([1,.65]);
      c.lineWidth = .18;
      c.strokeStyle = '#fff7d2b0';
      c.strokeRect(x-w/2,z-h/2,w,h);
    }
    c.restore();
  }
  for (const b of map.bridges) {
    c.save();
    c.translate(b.x / 1000, b.z / 1000);
    if (b.width > b.depth) c.rotate(Math.PI / 2);
    c.fillStyle = '#634637';
    c.fillRect(-3.16,-13,6.32,26);
    for (let i = 0; i < 40; i++) {
      c.fillStyle = ['#b58154', '#ca9865', '#c28a51', '#d49b61'][Math.floor(rng() * 4)];
      c.fillRect(-3.05, -13 + i * .65, 6.1, .58);
    }
    for (const x of [-2.36,2.12]) {
      c.fillStyle = '#895839';
      c.fillRect(x,-13,.24,26);
    }
    c.restore();
  }
  for (const o of terrain.obstacles) {
    c.fillStyle = '#16283538';
    c.beginPath();
    c.ellipse(o.x / 1000 - .6, o.z / 1000, o.width / 1800 + 1.4, o.depth / 1800 + .95, .18, 0, 2*Math.PI);
    c.fill();
  }
  const texture = new CanvasTexture(canvas);
  texture.colorSpace = SRGBColorSpace;
  texture.anisotropy = 4;
  const mesh = new Mesh(new PlaneGeometry(size, size), new MeshLambertMaterial({ map: texture }));
  mesh.rotation.x = -Math.PI / 2;
  mesh.receiveShadow = true;
  return mesh;
}

export function crossings(map: Layout) {
  return map.bridges.map(b => {
    const m = new Batch();
    for (const s of [-1, 1]) {
      const x = s * 3.22;
      for (let v = -12; v <= 12; v += 3) {
        const high = Math.abs(v) === 12;
        m.box(0x704331, x, high ? 1.5 : .68, v, .34, high ? 3 : 1.36, .34);
        m.box(0xf5db9b, x, high ? 3 : 1.36, v, .4, .16, .4);
        if (high) {
          m.box(0xf3783e, x, 2.42, v, .44, .48, .44);
          m.box(0x254744, x, 1.83, v, .44, .35, .44);
        }
      }
      m.box(0x8d5942, x, .44, 0, .15, .2, 24);
      m.box(0xd69952, x, 1.12, 0, .26, .18, 24);
    }
    const mesh = m.mesh();
    mesh.position.set(b.x / 1000, 0, b.z / 1000);
    if (b.width > b.depth) mesh.rotation.y = Math.PI / 2;
    mesh.castShadow = true;
    return mesh;
  });
}

// Markers are stakes, not completed buildings. Each tree retains a low stump
// while it regrows so the permanent trunk collider remains visible.
export function islandDetails(zone: Island, terrain: Terrain, compact: boolean) {
  const m = new Batch(), rng = seeded(zone.cut);
  for (const o of terrain.obstacles) {
    if (o.kind === 'pine' && onShore(zone, o.x, o.z)) {
      const x = o.x / 1000, z = o.z / 1000;
      m.column(0x734126,x,.24,z,.43,.48,.9,7);
      m.column(0xe6b97d,x,.49,z,.37,.04,1,7);
    }
  }
  for (const p of zone.plots) {
    for (const a of [-1,1]) for (const b of [-1,1]) {
      const x = (p.x + a * p.width / 2) / 1000, z = (p.z + b * p.depth / 2) / 1000;
      m.box(0x764229,x,.38,z,.11,.76,.11);
      m.box(p.use === 'home' ? 0xffde77 : 0x1caca0,x,.77,z,.16,.14,.16);
    }
  }
  if (!compact) {
    for (let j = 0; j < 820; j++) {
      const x = (rng() - .5) * 102, z = (rng() - .5) * 102;
      if (Math.min(Math.abs(x), Math.abs(z)) < 4 || !onShore(zone, zone.x + x*1000, zone.z + z*1000)) continue;
      m.column(zone.climate === 'highland' ? 0x9cbece : zone.climate === 'prairie' ? 0xba7834 : 0x627d3c,
        x+zone.x/1000,.12,z+zone.z/1000,.13,.12+rng()*.38,0,3);
    }
  }
  return m.mesh();
}
