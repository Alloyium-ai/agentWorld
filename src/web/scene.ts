import {
  Box3, DirectionalLight, FogExp2, HemisphereLight, Mesh, Object3D,
  BasicShadowMap, PerspectiveCamera, Ray, Scene, Vector3, WebGLRenderer
} from 'three';
import type { Point, State, Terrain } from '../core/types.ts';
import { Avatar, supplyCrate } from './art/actors.ts';
import { seeded } from './art/geometry.ts';
import { contactShadow, ground, horizon, meadow, sky } from './art/landscape.ts';
import { landmark, shelter } from './art/settlement.ts';

function release(root: Object3D) {
  root.traverse(object => {
    if (object instanceof Mesh) {
      object.geometry.dispose();
      const materials = Array.isArray(object.material) ? object.material : [object.material];
      for (const material of materials) {
        material.map?.dispose();
        material.dispose();
      }
    }
  });
}

/** Stateless with respect to game rules. Only transient animation and camera data live here. */
export class WorldScene {
  private readonly renderer: WebGLRenderer;
  private readonly stage = new Scene();
  private readonly camera = new PerspectiveCamera(55, 1, .075, 490);
  private readonly sun = new DirectionalLight(0xffe1a2, 2.88);
  private readonly sky = sky();
  private readonly avatars = new Map<string, Avatar>();
  private readonly supplies = new Map<string, Mesh>();
  private readonly blockers: { mesh: Mesh; box: Box3 }[] = [];
  private readonly arm = new Ray();
  private readonly hit = new Vector3();
  private readonly v = new Vector3();
  private width = 0;
  private height = 0;
  private time = 0;
  private samples = 0;
  private cost = 0;
  private pixelBudget = 2_000_000;
  private cameraY = 0;
  private following?: Avatar;

  constructor(canvas: HTMLCanvasElement, terrain: Terrain) {
    this.renderer = new WebGLRenderer({ canvas, antialias: true, powerPreference: 'high-performance' });
    // Opaque front-to-back draw order avoids shading distant scenery behind buildings.
    this.renderer.setOpaqueSort((a, b) => a.renderOrder - b.renderOrder || a.z - b.z || a.id - b.id);
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = BasicShadowMap;
    // Static props cast shadows once. Players and loot have movable contact shadows.
    this.renderer.shadowMap.autoUpdate = false;
    this.renderer.shadowMap.needsUpdate = true;
    this.sun.castShadow = true;
    this.sun.position.set(70, 82, 26);
    this.sun.shadow.mapSize.setScalar(2048);
    Object.assign(this.sun.shadow.camera, {
      top: 70, bottom: -70, left: -70, right: 70, near: 5, far: 225
    });
    this.sun.shadow.camera.updateProjectionMatrix();
    this.sun.shadow.normalBias = .063;
    this.sun.shadow.bias = -.0003;
    this.stage.fog = new FogExp2(0xffe6bd, .012);
    const { clouds, mountains } = horizon();
    this.stage.add(this.sun, new HemisphereLight(0xfff5e9, 0x93a6bf, 1.899),
      this.sky, mountains, clouds, ground(terrain), ...meadow(terrain.radius / 1000));
    const rng = seeded(143);
    for (const obstacle of terrain.obstacles) {
      const mesh = landmark(obstacle, rng);
      mesh.castShadow = mesh.receiveShadow = true;
      this.stage.add(mesh);
      const box = new Box3().setFromObject(mesh);
      if (obstacle.kind === 'pine') box.expandByScalar(-.749);
      this.blockers.push({ mesh, box });
    }
    const marker = shelter();
    marker.position.set(terrain.shelter.x / 1000, 0, terrain.shelter.z / 1000);
    marker.castShadow = true;
    this.blockers.push({ mesh: marker, box: new Box3().setFromObject(marker) });
    this.stage.add(marker);
  }

  render(state: State, selfId: string, yaw: number, pitch: number, dt: number) {
    this.resize(dt);
    this.time += dt;
    for (const [id, actor] of this.avatars) {
      if (state.players.some(p => p.id === id)) continue;
      this.stage.remove(actor);
      this.avatars.delete(id);
      release(actor);
    }
    for (const player of state.players) {
      let actor = this.avatars.get(player.id);
      if (!actor) {
        actor = new Avatar(player, contactShadow());
        this.avatars.set(player.id, actor);
        this.stage.add(actor);
      }
      actor.update(player, state.tick, dt, this.time);
    }
    for (const loot of state.loot) {
      let mesh = this.supplies.get(loot.id);
      if (!mesh) {
        mesh = supplyCrate(loot.item);
        mesh.add(contactShadow());
        mesh.position.set(loot.x / 1000, 0, loot.z / 1000);
        this.supplies.set(loot.id, mesh);
        this.stage.add(mesh);
      }
      mesh.visible = loot.availableAt <= state.tick;
    }
    const self = this.avatars.get(selfId);
    if (self) this.frame(self, yaw, pitch, dt);
    this.sky.position.copy(this.camera.position);
    this.renderer.render(this.stage, this.camera);
  }

  /** Project the visible avatar pose rather than the most recent discrete simulation tick. */
  project(point: Point, height: number) {
    const actor = 'id' in point && typeof point.id === 'string' ? this.avatars.get(point.id) : undefined;
    const x = actor?.position.x ?? point.x / 1000;
    const z = actor?.position.z ?? point.z / 1000;
    const elevation = actor ? actor.position.y + actor.tagOffset : 0;
    this.v.set(x, elevation + height, z).project(this.camera);
    return {
      x: (.5 + .5 * this.v.x) * this.width, y: (.5 - .5 * this.v.y) * this.height,
      visible: this.v.z >= -1 && this.v.z < 1 && Math.abs(this.v.x) <= 1 && Math.abs(this.v.y) <= 1
    };
  }

  dispose() {
    release(this.stage);
    this.sun.shadow.dispose();
    this.renderer.dispose();
  }

  private frame(player: Avatar, yaw: number, pitch: number, dt: number) {
    const distance = 6.31;
    pitch = Math.max(.055, Math.min(1.391, pitch - .138));
    // Follow the simulation root vertically, never the character's head or
    // tumbling body. Limit lag on descent to keep the landing in frame.
    const y = player.position.y;
    if (this.following !== player) {
      this.cameraY = y;
      this.following = player;
    }
    const offset = (this.cameraY - y) * Math.exp(-9 * dt);
    this.cameraY = y + Math.max(-.85, Math.min(.49, offset));
    this.arm.origin.set(player.position.x, this.cameraY + 1.021, player.position.z);
    this.arm.direction.set(-Math.sin(yaw) * Math.cos(pitch), Math.sin(pitch), Math.cos(yaw) * Math.cos(pitch));
    this.arm.at(distance, this.camera.position);
    this.camera.rotation.set(-pitch + .118, -yaw, 0, 'YXZ');
    // Cut out only scenery between the player and orbiting camera.
    for (const { box, mesh } of this.blockers) {
      mesh.visible = !(this.arm.intersectBox(box, this.hit)
        && this.hit.distanceToSquared(this.arm.origin) < distance * distance);
    }
  }

  private resize(dt: number) {
    // Tune only the 3D back buffer. HUD, projection and input always use CSS pixels.
    // Ignore startup shader compilation. Hysteresis keeps resizing off the hot path.
    if (this.time > .5 && dt > 0 && dt < .5) {
      this.cost += dt;
      if (++this.samples === 12) {
        const average = this.cost / this.samples;
        const current = this.renderer.domElement.width * this.renderer.domElement.height;
        let budget = this.pixelBudget;
        if (average > .047 && current > 430_000) budget = Math.max(420_000, current * .034 / average);
        if (average < .021 && current > this.pixelBudget * .96) budget = Math.min(2_000_000, budget * 1.25);
        if (budget !== this.pixelBudget) {
          this.pixelBudget = budget;
          this.width = 0;
        }
        this.cost = this.samples = 0;
      }
    }
    const { clientWidth, clientHeight } = this.renderer.domElement;
    const width = Math.max(1, clientWidth), height = Math.max(1, clientHeight);
    if (width === this.width && height === this.height) return;
    this.width = width;
    this.height = height;
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio, 1.5, Math.sqrt(this.pixelBudget / (width * height))));
    this.renderer.setSize(width, height, false);
    this.camera.aspect = width / height;
    this.camera.updateProjectionMatrix();
  }
}
