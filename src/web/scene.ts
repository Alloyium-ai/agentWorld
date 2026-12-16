import {
  Box3, DirectionalLight, FogExp2, HemisphereLight, Mesh, Object3D,
  PerspectiveCamera, Ray, Scene, Vector3
} from 'three';
import type { Point, State, Terrain } from '../core/types.ts';
import { GpuView, softwareRendering, type WorldView } from './art/view.ts';
import type { Quality } from './art/resolution.ts';
import { RasterView } from './art/raster.ts';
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
  private readonly renderer: WorldView;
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
  quality: Quality = 'adaptive';
  private width = 0;
  private height = 0;
  private time = 0;
  private scale = 0;
  private cameraY = 0;
  private following?: Avatar;

  constructor(canvas: HTMLCanvasElement, terrain: Terrain, choice: string) {
    const software = softwareRendering(choice);
    canvas.dataset.renderer = software ? 'cpu' : 'webgl';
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
    const { clouds, mountains } = horizon(software);
    const floor = ground(terrain);
    const foliage = meadow(terrain.radius / 1000, software);
    this.stage.add(this.sun, new HemisphereLight(0xfff5e9, 0x93a6bf, 1.899),
      this.sky, mountains, clouds, floor, ...foliage);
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
    if (software) {
      floor.geometry.computeBoundingBox();
      this.renderer = new RasterView(canvas, floor, floor.material.map!.image as HTMLCanvasElement,
        [mountains, clouds, ...foliage, ...this.blockers.map(b => b.mesh)]);
    } else {
      this.renderer = new GpuView(canvas, this.stage);
      if (canvas.dataset.softwareGl) floor.material.map!.anisotropy = 1;
    }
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
    this.renderer.render(this.camera, this.avatars.values(), this.supplies.values());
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
    const budget = this.renderer.pixelBudget(this.time, dt, this.quality);
    const { clientWidth, clientHeight } = this.renderer.domElement;
    const width = Math.max(1, clientWidth), height = Math.max(1, clientHeight);
    const scale = Math.min(window.devicePixelRatio, 2, Math.sqrt(budget / (width * height)));
    if (width === this.width && height === this.height && scale === this.scale) return;
    this.width = width;
    this.height = height;
    this.scale = scale;
    this.renderer.resize(width, height, scale);
    this.camera.aspect = width / height;
    this.camera.updateProjectionMatrix();
  }
}
