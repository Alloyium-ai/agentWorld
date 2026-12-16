import { Box3, Group, MathUtils, Mesh, Vector3 } from 'three';
import { floorAt, motion } from '../../core/motion.ts';
import { rules } from '../../core/world.ts';
import type { contactShadow } from './landscape.ts';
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
  const jacketMesh = model.mesh();
  jacketMesh.geometry.translate(0, -.746, 0);
  return jacketMesh;
}

function helmet(robot: boolean) {
  const model = new Batch();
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
  const head = model.mesh();
  head.geometry.translate(0, -1.42, 0);
  return head;
}

// Build a two-joint limb. The upper part pivots at the shoulder or hip and the
// lower part at the elbow or knee, leaving the pack rigidly attached to the chest.
function limb(leg: boolean, robot: boolean) {
  const upper = new Batch();
  const lower = new Batch();
  if (leg) {
    upper.box(ink, 0, -.18, 0, .29, .395, .332);
    lower.box(ink, 0, -.092, 0, .29, .232, .332);
    lower.box(metal, 0, -.013, -.098, .251, .202, .208);
    lower.box(robot ? teal : 0xc7762e, 0, -.103, 0, .296, .05, .335);
    lower.box(0x523e31, 0, -.217, -.028, .306, .231, .403);
    lower.box(0x22272a, 0, -.346, -.037, .32, .081, .41);
  } else {
    upper.box(robot ? 0xd7ece7 : safety, 0, -.149, 0, .258, .391, .356);
    upper.box(robot ? teal : ivory, 0, -.198, 0, .263, .066, .36);
    lower.box(robot ? 0xd7ece7 : safety, 0, -.042, 0, .247, .154, .337);
    lower.box(ink, 0, -.101, 0, .243, .128, .318);
    lower.box(metal, 0, -.241, -.019, .228, .214, .284);
  }
  const root = upper.mesh();
  const joint = lower.mesh();
  joint.position.y = leg ? -.36 : -.32;
  root.add(joint);
  return { root, joint };
}

type Pose = {
  stride: number;
  phase: number;
  pace: number;
  air: number;
  ascent: number;
  tuck: number;
  landing: number;
};

class ArmAndLeg {
  private readonly side: number;
  private readonly leg: ReturnType<typeof limb>;
  private readonly arm: ReturnType<typeof limb>;

  constructor(side: number, robot: boolean, hips: Group, chest: Mesh) {
    this.side = side;
    this.leg = limb(true, robot);
    this.arm = limb(false, robot);
    this.leg.root.position.x = side * .172;
    this.arm.root.position.set(side * .46, .593, 0);
    hips.add(this.leg.root);
    chest.add(this.arm.root);
  }

  pose({ stride, phase, pace, air, ascent, tuck, landing }: Pose) {
    const cycle = this.side * Math.sin(phase);
    const recovering = Math.max(0, this.side * Math.cos(phase));
    // Bend the returning knee and counter-swing the arm. In flight one knee
    // leads while the opposite leg trails, then both compress on landing.
    const drive = stride * cycle;
    const jumpKnee = this.side > 0 ? 1.18 + ascent * .32 : -.19 + ascent * .28;
    const thigh = drive * (.65 + pace * .19) + stride * (.22 + .09 * pace)
      + air * jumpKnee + .77 * landing;
    const knee = -stride * (.18 + recovering * (.69 + .3 * pace))
      - air * (this.side > 0 ? 1.08 : .72) - 1.48 * landing;
    this.leg.root.rotation.x = MathUtils.lerp(thigh, 1.99, tuck);
    this.leg.joint.rotation.x = MathUtils.lerp(knee, -2.46, tuck);
    this.arm.root.rotation.x = MathUtils.lerp(-drive * (.58 + .23 * pace)
      + air * (.66 + .71 * ascent - .48 * this.side) - .3 * landing, 1.25, tuck);
    this.arm.root.rotation.z = this.side * (.08 + .53 * air + .12 * landing) * (1 - tuck);
    this.arm.joint.rotation.x = MathUtils.lerp(.14 + stride * (.31 + pace * .35) + .39 * air, 1.35, tuck);
  }

  // Lowest point of the posed lower leg in hip coordinates. Keep the boots
  // above the surface even when the sole tilts through a landing transition.
  reach() {
    const pitch = this.leg.root.rotation.x;
    const foot = pitch + this.leg.joint.rotation.x;
    const { min, max } = this.leg.joint.geometry.boundingBox!;
    const sin = Math.sin(foot), cos = Math.cos(foot);
    return -this.leg.joint.position.y * Math.cos(pitch)
      - Math.min(min.y * cos, max.y * cos) + Math.max(max.z * sin, min.z * sin);
  }
}

export class Avatar extends Group {
  private readonly tumble = new Group();
  private readonly hips = new Group();
  private readonly chest: Mesh;
  private readonly head: Mesh;
  private readonly limbs: ArmAndLeg[] = [];
  private readonly shadow: ReturnType<typeof contactShadow>;
  private readonly bounds = new Box3();
  private readonly pose: Pose = { stride: 0, phase: 0, pace: 0, air: 0, ascent: 0, tuck: 0, landing: 0 };
  private readonly from = new Vector3();
  private readonly target = new Vector3();
  private lastTick = -1;
  private elapsed = 0;
  private landingAge = 1;
  private airborne = false;
  private deaths: number;
  tagOffset = 0;

  constructor(player: Player, shadow: ReturnType<typeof contactShadow>) {
    super();
    const robot = player.kind === 'agent';
    this.position.set(player.x / 1000, player.y / 1000, player.z / 1000);
    this.deaths = player.deaths;
    this.shadow = shadow;
    this.add(this.tumble, shadow);
    this.tumble.add(this.hips);
    this.chest = torso(robot);
    this.hips.add(this.chest);
    this.head = helmet(robot);
    this.head.position.y = 1.42 - .746;
    this.chest.add(this.head);
    for (const side of modes) this.limbs.push(new ArmAndLeg(side, robot, this.hips, this.chest));
  }

  update(player: Player, tick: number, dt: number, time: number) {
    // Interpolate only between observed poses. A delayed snapshot cannot send
    // a model beyond its last confirmed position or repeat an entire roll.
    if (tick !== this.lastTick) {
      this.from.copy(this.position);
      this.target.set(player.x / 1000, player.y / 1000, player.z / 1000);
      if (this.deaths !== player.deaths || this.from.distanceTo(this.target) > 4) {
        this.from.copy(this.target);
        this.deaths = player.deaths;
      }
      this.lastTick = tick;
      this.elapsed = 0;
    }
    this.elapsed = Math.min(1, this.elapsed + dt * rules.hz);
    this.position.lerpVectors(this.from, this.target, this.elapsed);
    const floor = floorAt(this.position.x * 1000, this.position.z * 1000) / 1000;
    const surface = Number.isFinite(floor) ? floor : 0;
    this.position.y = Math.max(surface, this.position.y);
    const altitude = this.position.y - surface;
    this.shadow.position.y = .019 - altitude;
    this.shadow.material.opacity = 1 / (1 + altitude * .73);
    this.shadow.scale.setScalar(1 + .08 * altitude);

    const moving = player.dx !== 0 || player.dz !== 0;
    const rolling = player.rollTicks > 0;
    if (rolling) {
      this.rotation.y = Math.atan2(-player.rollDx, -player.rollDz);
    } else if (moving) {
      const turn = Math.atan2(-player.dx, -player.dz) - this.rotation.y;
      this.rotation.y += Math.atan2(Math.sin(turn), Math.cos(turn)) * (1 - Math.exp(-18 * dt));
    }
    const fraction = rolling ? 1 - (player.rollTicks - this.elapsed) / motion.rollDuration : 0;
    const pose = this.pose;
    pose.tuck = MathUtils.smoothstep(Math.min(fraction, 1 - fraction), 0, .216);
    if (this.airborne && player.grounded) this.landingAge = 0;
    this.airborne = !player.grounded;
    this.landingAge += dt;
    pose.landing = Math.sin(Math.PI * Math.min(1, this.landingAge / .27)) * (1 - pose.tuck);
    pose.air = MathUtils.damp(pose.air, Number(this.airborne), 19, dt);
    pose.ascent = MathUtils.damp(pose.ascent, MathUtils.clamp(player.vy / 620, -1, 1), 14, dt);
    const pace = player.pace === 'sprint' ? 2 : player.pace === 'run' ? 1 : 0;
    pose.pace = MathUtils.damp(pose.pace, pace, 13, dt);
    pose.stride = MathUtils.damp(pose.stride, Number(moving && !rolling && player.grounded), 17, dt);
    pose.phase += (10.8 + pose.pace * 3.07) * dt * pose.stride;
    this.animate(fraction, time);
  }

  private animate(fraction: number, time: number) {
    const { stride, phase, pace, air, tuck, landing } = this.pose;
    const charge = stride * pace;
    const rise = (.059 + .027 * pace) * stride * Math.abs(Math.sin(phase));
    this.chest.rotation.set(-.073 * stride - .127 * charge - .21 * air - .38 * landing - .71 * tuck,
      .112 * stride * Math.sin(phase), .057 * stride * Math.cos(phase));
    this.head.rotation.x = -.76 * this.chest.rotation.x - 1.12 * tuck;
    this.chest.position.y = .015 * Math.sin(3 * time) * (1 - stride);
    for (const limb of this.limbs) limb.pose(this.pose);
    // Tuck around the centre of mass. Keep the root transform and camera
    // level so that turning into a roll never rotates the player's view.
    this.hips.position.set(0, -.345 * tuck, .296 * tuck);
    this.tumble.position.y = Math.max(.746 + rise - .162 * landing,
      this.limbs[0].reach(), this.limbs[1].reach());
    this.tumble.rotation.x = -2 * Math.PI * fraction;
    this.tagOffset = 0;
    if (fraction > 0 && fraction < 1) {
      // Ground the rotating silhouette at its lowest point, regardless of
      // heading, body type, or any height gained while rolling off a ledge.
      this.updateWorldMatrix(true, true);
      this.bounds.setFromObject(this.tumble, true);
      this.tumble.position.y += this.position.y - this.bounds.min.y;
      this.tagOffset = this.bounds.max.y - this.bounds.min.y - 2;
    }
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
