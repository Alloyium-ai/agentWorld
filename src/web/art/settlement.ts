import { motion } from '../../core/motion.ts';
import type { Obstacle } from '../../core/types.ts';
import { Batch, type Random } from './geometry.ts';

const shadow = 0x23353b;
const silver = 0x8c978c;
const timber = 0x71503b;
const cream = 0xffedbd;
const rust = 0xba4727;
const glass = 0x254958;
const signs: Record<string, string[]> = {
  pmfun: ['11110 10001 11111 10001 10001','10001 11011 10000 10001 11001',
    '11110 10101 11110 10001 10101','10000 10001 10000 10001 10011','10000 10001 10000 01110 10001'],
  market: ['10001 01110 11110 10001 11111 11111', '11011 10001 10001 10010 10000 00100',
    '10101 11111 11110 11100 11110 00100', '10001 10001 10010 10010 10000 00100',
    '10001 10001 10001 10001 11111 00100'],
  mill: ['10001 11111 10000 10000', '11011 00100 10000 10000', '10101 00100 10000 10000',
    '10001 00100 10000 10000', '10001 11111 11111 11111'],
  station: ['11111 10001 11111 10000', '10000 10001 10000 10000', '11110 10001 11110 10000',
    '10000 10001 10000 10000', '10000 11111 11111 11111']
};

function windowFrame(m: Batch, x: number, z: number, w: number) {
  m.box(timber, x, 1.72, z, w + .16, 1.58, .115);
  m.box(glass, x, 1.72, z + .07, w, 1.42, .078);
  m.box(0x162f36, x, 2.21, z + .12, w, .426, .05);
  m.box(silver, x, 1.72, z + .16, .077, 1.42, .077);
  m.box(silver, x, 1.67, z + .16, w, .077, .077);
  m.box(0xe4c69c, x, .933, z + .061, w + .22, .166, .34);
  m.box(0x9f7143, x - .056, 1.58, z + .211, w + .23, .185, .072, .18);
}

function structure(m: Batch, obstacle: Obstacle) {
  const w = obstacle.width / 1000;
  const d = obstacle.depth / 1000;
  const shop = obstacle.kind === 'store';
  const paint = obstacle.id === 'clinic' ? 0xebdcb2 : shop ? 0xdeb076 : 0xa8693e;
  m.box(paint, 0, 1.52, 0, w, 3.04, d);
  m.box(0x777365, 0, .24, 0, w + .08, .48, d + .08);
  for (let i = 0; i < 8; i++) {
    m.box(shop ? 0xc49360 : 0x925a38, 0, .62 + i * .307, 0, w + .034, .037, d + .034);
  }
  const z = d / 2;
  m.box(shadow, 0, 1.376, z, 1.51, 2.752, .199);
  m.box(shop ? 0x347574 : timber, 0, 1.313, z + .096, 1.24, 2.44, .084);
  m.box(glass, 0, 1.856, z + .151, .983, 1.075, .052);
  m.box(cream, -.412, 1.13, z + .172, .103, .124, .097);
  for (const side of [-1, 1]) {
    const x = side * (w / 2 - .14);
    windowFrame(m, side * w * .303, z, shop ? 2.788 : 1.52);
    for (const end of [-1, 1]) {
      m.box(timber, x, 1.5, end * (z - .11), .339, 3.03, .349);
      m.box(timber, side * w / 2, 1.68, end * 1.66, .148, 1.54, 1.77);
      m.box(glass, side * (w / 2 + .083), 1.68, end * 1.66, .082, 1.3, 1.514);
      m.box(timber, side * (w / 2 + .131), 1.68, end * 1.66, .088, .12, 1.514);
    }
  }
  if (shop) {
    m.box(0x266467, 0, 3.256, 0, w + .19, .764, d + .19);
    m.box(0x184449, 0, 3.72, 0, w + .47, .218, d + .47);
    m.box(cream, 0, 3.17, 0, w + .31, .127, d + .31);
    const stripe = w / 23;
    for (let i = -11; i <= 11; i++) {
      m.box(i % 2 ? rust : cream, i * stripe, 2.899, z + .499, stripe, .129, 1.22, 0, 0, .28);
    }
    m.box(obstacle.id === 'pmfun' ? 0x382461 : rust, 0, 4.088, z, w * .728, 1.396, .289);
    m.box(0x823323, 0, 3.393, z, w * .755, .144, .426);
    m.box(cream, 0, 4.777, z, w * .755, .126, .426);
    const label = signs[obstacle.id] ?? signs.market;
    // Join horizontal runs for crisp painted block lettering.
    label.forEach((row, y) => {
      for (const match of row.matchAll(/1+/g)) {
        const count = match[0].length;
        m.box(cream, (match.index + (count - row.length) / 2) * .173, 4.094 + (2 - y) * .181,
          z + .159, count * .173, .182, .054);
      }
    });
    m.box(0x616d67, -w * .34, 4.159, -.36, 1.76, .844, 1.13);
    m.column(silver, -w * .34, 4.607, -.36, .429, .139);
  } else {
    for (let i = 0; i < 7; i++) {
      m.box(paint, 0, 3.12 + i * .214, 0, w * (1 - (i + .42) / 7), .228, d);
    }
    for (const side of [-1, 1]) {
      const tilt = -side * Math.atan(3 / w);
      const span = Math.hypot(w / 2, 1.5) + .57;
      m.box(0x395058, side * w / 4, 3.798, 0, span, .207, d + .855, tilt);
      m.box(timber, side * w / 4, 3.798, z + .43, span, .234, .175, tilt);
      for (let i = -3; i <= 3; i++) {
        m.box(0x50676a, side * w / 4, 3.943, i * .89, span, .083, .08, tilt);
      }
    }
    m.box(0x8b4b38, -1.94, 4.325, -.848, .76, 2.027, .739);
    m.box(0x645149, -1.94, 5.379, -.848, .953, .188, .923);
  }
}

function truck(m: Batch, obstacle: Obstacle) {
  const paint = obstacle.id === 'pickup' ? 0xd04c27 : 0x3c8b82;
  m.box(shadow, 0, .595, 0, 2.166, .367, 4.87);
  m.box(paint, 0, .952, 0, 2.359, .543, 4.959);
  m.box(paint, 0, 1.191, 1.613, 2.313, .45, 1.64);
  m.box(shadow, 0, 1.099, 2.451, 1.39, .502, .107);
  for (let i = 0; i < 3; i++) m.box(silver, 0, .946 + i * .138, 2.51, 1.144, .061, .071);
  m.box(silver, 0, .636, 2.476, 2.477, .231, .218);
  m.box(glass, 0, 1.739, .157, 2.126, .918, 1.489);
  // A salvage rack spans the vehicle, matching the walkable top.
  const roof = motion.platforms.truck / 1000;
  m.box(paint, 0, roof - .144, .167, 2.341, .152, 1.699);
  m.box(shadow, 0, roof - .089, 0, 2.58, .102, 5.03);
  for (let i = 0; i < 10; i++) {
    m.box(i % 2 ? 0x956035 : 0xb3834d, 0, roof - .022, i * .5 - 2.25, 2.53, .044, .466);
  }
  m.box(0x5e3926, 0, 1.238, -1.516, 1.97, .124, 1.696);
  for (const side of [-1, 1]) {
    m.box(paint, side * 1.092, 1.326, -1.536, .166, .659, 1.81);
    m.box(cream, side * 1.064, 1.774, -.097, .143, .923, .107);
    m.box(cream, side * 1.188, 1.036, 0, .072, .175, 4.903);
    m.box(cream, side * .925, 1.105, 2.47, .309, .266, .107);
    m.box(silver, side * 1.208, 1.238, .077, .113, .082, .226);
    m.box(shadow, side * 1.238, 1.748, .744, .285, .247, .155);
    for (const end of [-1, 1]) {
      m.box(shadow, side * 1.087, 1.717, end * 2.273, .087, .947, .087);
      m.box(paint, side * 1.045, 1.788, .176 + end * .733, .157, .977, .113);
      m.column(0x20232b, side * 1.103, .519, end * 1.555, .532, .393, 1, 10, Math.PI / 2);
      m.column(silver, side * 1.315, .519, end * 1.555, .287, .063, 1, 8, Math.PI / 2);
      m.column(shadow, side * 1.353, .519, end * 1.555, .112, .071, 1, 8, Math.PI / 2);
    }
  }
  m.box(paint, 0, 1.383, -2.381, 2.272, .527, .167);
  m.box(timber, .265, 1.529, -1.578, 1.087, .51, .947, 0, .18);
}

function tower(m: Batch, tank: boolean) {
  const steps = tank ? 2 : 4;
  const top = steps * 2.46;
  const frame = tank ? 0x695141 : 0x4b575b;
  const width = (i: number) => 1.736 - i * .251;
  for (let i = 0; i < steps; i++) {
    const y = i * 2.46;
    const a = width(i), b = width(i + 1);
    for (const x of [-1, 1]) {
      for (const z of [-1, 1]) {
        m.beam(frame, [x * a, y, z * a], [x * b, y + 2.46, z * b], .235);
        m.beam(frame, [-x * a, y, z * a], [x * b, y + 2.46, z * b], .099);
        m.beam(frame, [x * a, y, -z * a], [x * b, y + 2.46, z * b], .099);
      }
    }
  }
  if (tank) {
    m.column(0x69949a, 0, top + 1.614, 0, 1.98, 3.488, 1, 12);
    m.column(0x9d4533, 0, top + 3.819, 0, 2.231, 1.096, 0, 12);
    for (let i = 0; i < 4; i++) m.column(frame, 0, top + .081 + i * 1.038, 0, 2.054, .139, 1, 12);
    return;
  }
  m.box(frame, 0, top, 0, 3.089, .241, 3.089);
  for (let i = 0; i < 5; i++) m.column(i % 2 ? cream : rust, 0, top + .753 + 1.5 * i, 0, .198, 1.5);
  for (const side of [-1, 1]) {
    m.box(frame, side * .948, top + 2.279, 0, 2.229, .117, .167);
    m.box(cream, side * 1.78, top + 2.969, 0, .393, 2.138, .196, 0, .16);
  }
  m.column(cream, 0, top + .97, 1.155, .819, .393, .4, 12, .28, 1.025);
  m.rock(0xff5329, 0, top + 7.608, 0, .239, .242, .239);
}

export function pine(m: Batch, x: number, z: number, h: number, rng: Random, distant = false) {
  const colors = rng() > .5 ? [0x1b493d, 0x346948, 0x528353] : [0x184843, 0x2a5d51, 0x50806a];
  if (!distant) m.column(timber, x, h * .222, z, .359, h * .452, .7, 7);
  for (let i = distant ? 1 : 0; i < 3; i++) {
    const level = distant ? .06 + i * .277 : .397 + i * .186;
    m.column(colors[i], x, h * level, z, h * (.268 - .038 * i), h * (distant ? .705 : .479),
      0, distant ? 5 : 8, 0, 0, rng());
  }
}

function lighthouse(m: Batch) {
  for (let i = 0; i < 5; i++) {
    const r = 2.25 - .17 * i;
    m.column(i % 2 ? 0xc94b32 : 0xffefc8, 0, i * 2.38 + 1.19, 0, r, 2.38, (r-.17)/r, 12);
    m.box(glass, 0, i * 2.38 + 1.3, r - .08, .45, .86, .17);
  }
  m.column(shadow, 0, 12, 0, 2.04, .38, 1, 12);
  m.column(0xffbf59, 0, 13.23, 0, 1.2, 2.15, 1, 10);
  for (let j = 0; j < 10; j++) {
    const a = j * Math.PI / 5;
    m.box(shadow, Math.sin(a)*1.2, 13.23, Math.cos(a)*1.2, .12, 2.15, .12);
  }
  m.column(0xb13724, 0, 14.83, 0, 1.86, 1.24, .1, 10);
  m.box(shadow, 0, 15.6, 0, .15, 1.6, .15);
  m.box(0xff6335, .68, 16, 0, 1.36, .63, .09);
}

function windmill(m: Batch) {
  m.column(0xe7c389, 0, 4.45, 0, 2.3, 8.9, .72, 8);
  m.column(0x9e402c, 0, 9.7, 0, 2.2, 1.7, 0, 8);
  m.box(timber, 0, 1.25, 2.12, 1.2, 2.5, .2);
  for (let j = 0; j < 4; j++) {
    const a = .58 + j * Math.PI / 2;
    m.box(timber, 2.74*Math.cos(a), 8+2.74*Math.sin(a), 2, 5.48,.19,.18,a);
    m.box(cream, 3.57*Math.cos(a), 8+3.57*Math.sin(a), 1.85, 3.93,.88,.09,a);
    for (let k = 2; k < 6; k++) m.box(rust, k*Math.cos(a),8+k*Math.sin(a),1.93,.09,.9,.13,a);
  }
  m.rock(rust,0,8,2.1,.55,.55,.54);
}

export function landmark(obstacle: Obstacle, rng: Random, climate = 'forest') {
  const m = new Batch();
  switch (obstacle.kind) {
    case 'store': case 'cabin': structure(m, climate === 'forest' && obstacle.id === 'market' ? { ...obstacle, id: 'pmfun' } : obstacle); break;
    case 'truck': truck(m, obstacle); break;
    case 'tower':
      if (climate === 'marsh') lighthouse(m);
      else if (climate === 'prairie') windmill(m);
      else tower(m, false);
      break;
    case 'tank': tower(m, true); break;
    case 'pine': {
      const h = 6.0 + rng() * 3.2;
      if (climate === 'forest' || climate === 'highland') {
        pine(m, 0, 0, h, rng);
        if (climate === 'highland') {
          m.column(0xfaffff, 0, .83*h, 0, .153*h, .36*h, 0, 7);
          m.column(0xcddfe7, 0, .615*h, 0, .2*h, .28*h, 0, 7);
        }
      } else {
        const dry = climate === 'prairie';
        m.column(0x654334, 0, .28*h, 0, .39, h*.56, .64, 7);
        for (const side of [-1, 1]) {
          m.beam(0x754732, [0,h*.32,0],[side*1.5,h*.52,0],.26);
          m.rock(dry ? 0xdf852e : 0x21735a,side*1.25,h*.55,0,1.86,1.24,1.65,rng());
        }
        m.rock(dry ? 0xffbf4a : 0x54a453,0,h*.73,0,2.2,1.68,2.3,rng());
      }
      break;
    }
    case 'rock':
      m.column(0x787767, 0, motion.platforms.rock / 2000, 0, 1.28,
        motion.platforms.rock / 1000, .88, 7, 0, 0, rng());
      m.rock(0x8e8a79, -.445, .43, .109, 1.018, 1.064, .987, rng());
      m.rock(0x686964, .746, .185, -.529, .721, .642, .692, rng());
      break;
  }
  const result = m.mesh();
  result.position.set(obstacle.x / 1000, 0, obstacle.z / 1000);
  return result;
}

export function shelter() {
  const model = new Batch();
  const paint = 0x1c9690;
  model.column(0x304749, 0, .049, 0, 1.581, .107, 1, 12);
  model.column(0x64ffd7, 0, .126, 0, 1.513, .056, 1, 12);
  model.column(0x3d6360, 0, .162, 0, 1.371, .073, 1, 12);
  model.box(cream, 0, .203, 0, .32, .045, 1.329);
  model.box(cream, 0, .203, 0, 1.329, .043, .32);
  model.box(timber, -1, 1.397, 0, .076, 2.805, .094);
  model.box(paint, -.454, 2.215, .023, 1.075, .793, .078);
  model.box(cream, -.454, 2.215, .023, .147, .543, .095);
  model.box(cream, -.454, 2.215, .023, .543, .147, .093);
  for (const z of [-.671, .671]) {
    model.box(0x494d39, -.992, .309, z, .684, .538, .638);
    model.box(0x6f7953, -.992, .59, z, .741, .097, .66);
    model.box(cream, -.635, .306, z, .062, .241, .246);
  }
  return model.mesh();
}
