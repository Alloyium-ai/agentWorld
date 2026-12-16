import { Group, Mesh } from 'three';
import type { Player, Supply } from '../../core/types.ts';
import { Batch } from './geometry.ts';

const ink = 0x182637;
const metal = 0x435b62;
const safety = 0xff752b;
const ivory = 0xffebbf;
const teal = 0x37d5cb;
const modes = [-1, 1];

function torso(robot: boolean) {
  const model = new Batch();
  const jacket = robot ? 0x509ea8 : safety;
  // Utility coat and cross-body harness.
  model.box(jacket, 0, 1.07, 0, .67, .69, .43);
  model.box(ink, 0, .79, 0, .69, .11, .46);
  model.box(metal, 0, .79, -.24, .17, .084, .035);
  for (const side of modes) {
    model.box(ink, side * .21, 1.14, 0, .088, .59, .484);
    model.box(0x96703b, side * .215, 1.08, -.26, .14, .19, .062);
  }
  // Backpack with a rolled sleeping mat, straps and radio.
  model.box(0x293a3d, 0, 1.11, .319, .62, .64, .267);
  model.box(0x727e51, 0, 1.15, .383, .555, .521, .238);
  model.box(0x566b4e, 0, 1.03, .486, .445, .298, .117);
  model.box(0x90a16b, 0, 1.16, .514, .46, .089, .094);
  model.box(0x314b41, 0, 1.124, .562, .056, .106, .033);
  for (const side of modes) {
    model.box(0x273935, side * .19, 1.29, .484, .052, .206, .063);
    model.box(ivory, side * .19, 1.25, .518, .059, .042, .012);
    model.box(0x424937, side * .305, 1.016, .363, .123, .225, .193);
  }
  model.column(robot ? teal : 0x419797, 0, 1.425, .377, .113, .71, 1, 8, Math.PI / 2);
  for (const side of modes) {
    model.column(ink, side * .23, 1.425, .377, .121, .055, 1, 8, Math.PI / 2);
  }
  model.box(ink, -.293, 1.555, .245, .022, .578, .02, .14);
  model.box(0xffc946, -.334, 1.84, .245, .038, .054, .038);
  model.box(robot ? ink : 0xad3e1a, 0, 1.42, 0, .655, .165, .532);
  if (robot) {
    model.box(0xe0efe8, 0, 1.75, 0, .674, .505, .566);
    model.box(ink, 0, 1.741, -.061, .696, .298, .525);
    for (const side of modes) {
      model.box(teal, side * .13, 1.74, -.33, .077, .142, .026);
      model.box(metal, side * .367, 1.73, 0, .087, .217, .22);
    }
    model.box(ink, 0, 1.744, .292, .406, .092, .028);
    model.box(teal, 0, 1.744, .308, .28, .059, .012);
    model.box(metal, .21, 2.068, 0, .023, .175, .023);
    model.box(teal, .21, 2.16, 0, .086, .081, .086);
  } else {
    // Ochre hood, cloth mask and mirrored goggles.
    model.box(0xe65720, 0, 1.701, .017, .634, .452, .576);
    model.box(0xff8b27, 0, 1.896, 0, .595, .178, .565);
    model.box(0xffaa32, 0, 1.985, 0, .464, .071, .474);
    model.box(0x374649, 0, 1.717, -.01, .665, .122, .617);
    model.box(ink, 0, 1.629, -.249, .488, .253, .25);
    model.box(0x253f47, 0, 1.756, -.317, .607, .204, .156);
    model.box(0x68cbcc, 0, 1.756, -.398, .506, .12, .029);
    model.box(0xc1f5e9, .12, 1.766, -.415, .067, .083, .008, -.26);
    model.box(0x454e4a, 0, 1.708, .309, .239, .104, .051);
    for (const side of modes) {
      model.box(0x414a43, side * .34, 1.682, 0, .086, .213, .221);
      model.box(0x243234, side * .39, 1.681, 0, .029, .148, .149);
    }
  }
  return model.mesh();
}

function limb(leg: boolean, robot: boolean) {
  const model = new Batch();
  if (leg) {
    model.box(ink, 0, -.262, 0, .29, .568, .332);
    model.box(metal, 0, -.373, -.098, .251, .202, .208);
    model.box(robot ? teal : 0xc7762e, 0, -.463, 0, .296, .05, .335);
    model.box(0x523e31, 0, -.577, -.028, .306, .231, .403);
    model.box(0x22272a, 0, -.706, -.037, .32, .081, .41);
  } else {
    model.box(robot ? 0xd7ece7 : safety, 0, -.194, 0, .258, .475, .356);
    model.box(robot ? teal : ivory, 0, -.198, 0, .263, .066, .36);
    model.box(ink, 0, -.421, 0, .243, .128, .318);
    model.box(metal, 0, -.561, -.019, .228, .214, .284);
  }
  return model.mesh();
}

export class Avatar extends Group {
  private readonly body: Mesh;
  private readonly limbs: Mesh[] = [];
  private phase = 0;
  private stride = 0;

  constructor(player: Player) {
    super();
    const robot = player.kind === 'agent';
    this.position.set(player.x / 1000, 0, player.z / 1000);
    this.body = torso(robot);
    this.add(this.body);
    for (const side of modes) {
      const leg = limb(true, robot);
      const arm = limb(false, robot);
      leg.position.set(side * .172, .746, 0);
      arm.position.set(side * .46, 1.339, 0);
      arm.rotation.z = side * .08;
      this.limbs.push(leg, arm);
      this.add(leg, arm);
    }
  }

  update(player: Player, dt: number, time: number) {
    const dx = player.x / 1000 - this.position.x;
    const dz = player.z / 1000 - this.position.z;
    const distance = Math.hypot(dx, dz);
    const blend = distance > 2 ? 1 : 1 - Math.exp(-16 * dt);
    this.position.x += dx * blend;
    this.position.z += dz * blend;
    const moving = player.dx !== 0 || player.dz !== 0;
    if (moving) {
      const turn = Math.atan2(-player.dx, -player.dz) - this.rotation.y;
      this.rotation.y += Math.atan2(Math.sin(turn), Math.cos(turn)) * blend;
    }
    this.stride += ((moving ? 1 : 0) - this.stride) * blend;
    this.phase += 12 * dt * this.stride;
    this.body.position.y = .017 * Math.sin(3 * time) + .066 * this.stride * Math.abs(Math.sin(this.phase));
    const swing = Math.sin(this.phase) * this.stride;
    this.limbs[0].rotation.x = swing * .69;
    this.limbs[1].rotation.x = -.58 * swing + .09;
    this.limbs[2].rotation.x = -swing * .69;
    this.limbs[3].rotation.x = .58 * swing + .09;
  }
}

const colors: Record<Supply, number> = { water: 0x36baff, food: 0xffb32c, medkit: 0xff4840 };

export function supplyCrate(item: Supply) {
  const model = new Batch();
  const color = colors[item];
  model.box(ink, 0, .283, 0, .737, .527, .568);
  model.box(color, 0, .316, 0, .75, .4, .59);
  model.box(metal, 0, .552, 0, .8, .113, .644);
  model.box(color, 0, .623, 0, .75, .058, .6);
  model.box(ink, 0, .697, 0, .278, .1, .083);
  for (const side of modes) {
    model.box(ink, side * .269, .356, 0, .072, .625, .627);
    model.box(ivory, side * .269, .496, .318, .078, .075, .035);
    model.box(ink, side * .387, .32, 0, .038, .209, .335);
    model.box(color, side * .408, .32, 0, .022, .086, .243);
    const z = side * .303;
    if (item === 'medkit') {
      model.box(0xffffff, 0, .323, z, .256, .091, .018);
      model.box(0xffffff, 0, .323, z, .091, .259, .021);
    } else if (item === 'water') {
      model.rock(0xffffff, 0, .285, z, .115, .109, .046);
      model.column(0xffffff, 0, .377, z, .092, .163, 0, 6);
    } else {
      model.box(0x5e3a1a, 0, .303, z, .226, .134, .024);
      model.box(0xfffadd, 0, .301, side * .319, .125, .086, .016);
      for (const y of [.201, .403]) model.box(ivory, 0, y, z, .242, .041, .03);
    }
  }
  return model.mesh();
}
