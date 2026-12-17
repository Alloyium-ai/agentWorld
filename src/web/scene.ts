import {
  Box3, DirectionalLight, FogExp2, HemisphereLight, Mesh,
  PerspectiveCamera, Ray, Scene, Vector3
} from 'three';
import { onShore, regionAt } from '../core/islands.ts';
import { crossings, islandDetails, islandFloor } from './art/coast.ts';
import type { Island, Point, State, Terrain } from '../core/types.ts';
import { GpuView, softwareRendering, type WorldView } from './art/view.ts';
import type { Quality } from './art/resolution.ts';
import { RasterView } from './art/raster.ts';
import { Avatar, supplyCrate } from './art/actors.ts';
import { Interior } from './art/interior.ts';
import { CityScene } from './art/coinfall.ts';
import { coinfall } from '../core/coinfall.ts';
import type { Pulse } from '../markets/coinfall.ts';
import type { Screens } from '../markets/contracts.ts';
import { release, seeded } from './art/geometry.ts';
import { contactShadow, ground, horizon, meadow, sky } from './art/landscape.ts';
import { landmark, shelter } from './art/settlement.ts';

/** Stateless with respect to game rules. Only transient animation and camera data live here. */
export class WorldScene {
  private readonly renderer: WorldView;
  private readonly stage = new Scene();
  private readonly camera = new PerspectiveCamera(55, 1, .075, 490);
  private readonly sun = new DirectionalLight(0xffe1a2, 2.88);
  private readonly sky = sky();
  private readonly avatars = new Map<string, Avatar>();
  private readonly supplies = new Map<string, Mesh>();
  private readonly blockers: { mesh: Mesh; box: Box3; tree?: string; depleted?: boolean }[] = [];
  private readonly nearby = new Map<Island, Mesh[]>();
  private readonly scenery: Mesh[] = [];
  private readonly terrain: Terrain;
  private readonly compact: boolean;
  private lastTick = -1;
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
  private interior?: Interior | CityScene;

  constructor(canvas: HTMLCanvasElement, terrain: Terrain, choice: string) {
    const software = softwareRendering(choice);
    this.terrain = terrain;
    this.compact = software;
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
    const { clouds, mountains } = horizon(software, !!terrain.layout);
    const floor = terrain.layout ? islandFloor(terrain) : ground(terrain);
    const foliage = terrain.layout ? crossings(terrain.layout) : meadow(terrain.radius / 1000, software);
    this.scenery.push(mountains, clouds, ...foliage);
    this.stage.add(this.sun, new HemisphereLight(0xfff5e9, 0x93a6bf, 1.899),
      this.sky, mountains, clouds, floor, ...foliage);
    if (!terrain.layout) this.addLandmarks();
    else this.stage.add(this.sun.target);
    if (software) {
      floor.geometry.computeBoundingBox();
      this.renderer = new RasterView(canvas, floor, floor.material.map!.image as HTMLCanvasElement, this.scenery);
    } else {
      this.renderer = new GpuView(canvas, this.stage);
      if (canvas.dataset.softwareGl) floor.material.map!.anisotropy = 1;
    }
  }

  private addLandmarks(zone?: Island) {
    const rng = seeded(zone ? zone.cut : 143);
    const additions: Mesh[] = [];
    if (zone) additions.push(islandDetails(zone, this.terrain, this.compact));
    for (const obstacle of this.terrain.obstacles) {
      if (zone && !onShore(zone, obstacle.x, obstacle.z)) continue;
      const mesh = landmark(obstacle, rng, zone?.climate);
      mesh.castShadow = mesh.receiveShadow = true;
      additions.push(mesh);
      const box = new Box3().setFromObject(mesh);
      if (obstacle.kind === 'pine') box.expandByScalar(-.749);
      this.blockers.push({ mesh, box, tree: obstacle.kind === 'pine' ? obstacle.id : undefined });
    }
    const marker = shelter();
    const home = zone?.shelter ?? this.terrain.shelter;
    marker.position.set(home.x / 1000, 0, home.z / 1000);
    marker.castShadow = true;
    this.blockers.push({ mesh: marker, box: new Box3().setFromObject(marker) });
    additions.push(marker);
    for (const mesh of additions) {
      mesh.geometry.computeBoundingSphere();
      mesh.updateMatrixWorld();
      this.stage.add(mesh);
      this.scenery.push(mesh);
    }
    if (zone) this.nearby.set(zone, additions);
  }

  private stream(state: State, me: Point) {
    const map = this.terrain.layout!;
    const current = regionAt(map, me.x, me.z)!;
    let changed = false;
    for (const i of map.islands) {
      const loaded = this.nearby.get(i);
      const gap = Math.max(Math.abs(i.x - me.x), Math.abs(i.z - me.z)) - i.half;
      if (!loaded && gap < 64_000) {
        this.addLandmarks(i);
        changed = true;
      } else if (loaded && gap > 75_000) {
        this.stage.remove(...loaded);
        for (const mesh of loaded) {
          release(mesh);
          this.scenery.splice(this.scenery.indexOf(mesh), 1);
        }
        const gone = new Set(loaded);
        for (let j = this.blockers.length - 1; j >= 0; j--) {
          if (gone.has(this.blockers[j].mesh)) this.blockers.splice(j, 1);
        }
        this.nearby.delete(i);
        changed = true;
      }
    }
    for (const b of this.blockers) {
      if (!b.tree) continue;
      const cut = (state.forest?.[b.tree] ?? 0) > state.tick;
      if (cut !== !!b.depleted) { b.depleted = cut; changed = true; }
    }
    const light = this.sun.target.position;
    if (light.x !== current.x / 1000 || light.z !== current.z / 1000) {
      light.set(current.x / 1000, 0, current.z / 1000);
      this.sun.position.set(70, 82, 26).add(light);
      changed = true;
    }
    if (changed) this.renderer.invalidate();
  }

  render(state: State, selfId: string, yaw: number, pitch: number, dt: number, board?: Screens, pulse?:Pulse) {
    const room = state.players.find(p => p.id === selfId)?.room;
    const city = room?.id === coinfall.id;
    this.resize(dt, !!room && !city);
    this.time += dt;
    if (room) {
      if (this.interior && city !== (this.interior instanceof CityScene)) {
        this.interior.dispose();
        this.interior = undefined;
      }
      this.interior ??= city ? new CityScene(this.renderer,state) : new Interior(this.renderer);
      if (this.interior instanceof CityScene) this.interior.render(state,selfId,yaw,pitch,dt,this.time,pulse);
      else this.interior.render(state, selfId, yaw, pitch, dt, this.time, board);
      return;
    }
    if (this.interior) {
      this.interior.dispose();
      this.interior = undefined;
      this.renderer.invalidate();
      for (const actor of this.avatars.values()) {
        this.stage.remove(actor);
        release(actor);
      }
      this.avatars.clear();
    }
    if (this.terrain.layout && this.lastTick !== state.tick) {
      this.stream(state, state.players.find(p => p.id === selfId)!);
      this.lastTick = state.tick;
    }
    for (const [id, actor] of this.avatars) {
      if (state.players.some(p => !p.room && p.id === id)) continue;
      this.stage.remove(actor);
      this.avatars.delete(id);
      release(actor);
    }
    for (const player of state.players) {
      if (player.room) continue;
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
      if (this.terrain.layout && !this.nearby.has(regionAt(this.terrain.layout, loot.x, loot.z)!)) {
        if (mesh) {
          this.stage.remove(mesh);
          this.supplies.delete(loot.id);
          release(mesh);
        }
        continue;
      }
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
    const actor = 'id' in point && typeof point.id === 'string' ? (this.interior?.avatars ?? this.avatars).get(point.id) : undefined;
    const x = actor?.position.x ?? point.x / 1000;
    const z = actor?.position.z ?? point.z / 1000;
    const elevation = actor ? actor.position.y + actor.tagOffset : 0;
    this.v.set(x, elevation + height, z).project(this.interior?.camera ?? this.camera);
    return {
      x: (.5 + .5 * this.v.x) * this.width, y: (.5 - .5 * this.v.y) * this.height,
      visible: this.v.z >= -1 && this.v.z < 1 && Math.abs(this.v.x) <= 1 && Math.abs(this.v.y) <= 1
    };
  }

  dispose() {
    this.interior?.dispose();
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
    for (const { box, mesh, depleted } of this.blockers) {
      mesh.visible = !depleted && (!this.terrain.layout || this.camera.position.distanceToSquared(mesh.position) < 86 ** 2) && !(this.arm.intersectBox(box, this.hit)
        && this.hit.distanceToSquared(this.arm.origin) < distance * distance);
    }
  }

  private resize(dt: number, inside: boolean) {
    // Tune only the 3D back buffer. HUD, projection and input always use CSS pixels.
    // The indoor backdrop is cached between camera moves. Spend the extra
    // pixels on readable market text when the CPU renderer has headroom.
    const budget = inside && this.compact && this.quality !== 'performance'
      ? 640_000 : this.renderer.pixelBudget(this.time, dt, this.quality);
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
