import { DirectionalLight, HemisphereLight, PerspectiveCamera, Scene } from 'three';
import { lounge } from '../../core/lounge.ts';
import type { State } from '../../core/types.ts';
import type { Screens } from '../../markets/contracts.ts';
import { Avatar } from './actors.ts';
import { casinoArt } from './bar.ts';
import { release } from './geometry.ts';
import { contactShadow } from './landscape.ts';
import { RasterView } from './raster.ts';
import { GpuView, type WorldView } from './view.ts';

// Keep the outdoor assets warm, sharing the canvas and its one graphics context.
// Room geometry, projections and avatar interpolation live in local coordinates.
export class Interior {
  readonly camera = new PerspectiveCamera(58, 1, .06, 44);
  readonly avatars = new Map<string, Avatar>();
  private readonly stage = new Scene();
  private readonly art = casinoArt();
  private readonly view: GpuView | RasterView;
  private width = 0;
  private height = 0;

  constructor(view: WorldView) {
    const { floor, panels, meshes } = this.art;
    const key = new DirectionalLight(0xffe4b5, 2.4);
    key.position.set(6,9,4);
    this.stage.add(key, new HemisphereLight(0xfff1ee,0xe0b9ff,2.08), floor, ...meshes, ...panels);
    this.view = view instanceof GpuView ? view :
      new RasterView(view.domElement, floor, floor.material.map!.image as HTMLCanvasElement, meshes, panels);
  }

  render(state: State, id: string, yaw: number, pitch: number, dt: number, time: number, board?: Screens) {
    const { camera, avatars, view } = this;
    if (this.art.tickers.update(board)) view.invalidate();
    const { width, height } = view.domElement;
    if (width !== this.width || height !== this.height) {
      this.width = width;
      this.height = height;
      if (view instanceof RasterView) view.resize(width, height, 1);
      camera.aspect = width / height;
      camera.fov = Math.min(92, Math.max(62, 2 * Math.atan(.45 / camera.aspect) * 180 / Math.PI));
      camera.updateProjectionMatrix();
    }
    for (const [key, actor] of avatars) {
      if (state.players.some(p => p.room && p.id === key)) continue;
      this.stage.remove(actor);
      avatars.delete(key);
      release(actor);
    }
    for (const p of state.players) {
      if (!p.room) continue;
      let actor = avatars.get(p.id);
      if (!actor) {
        actor = new Avatar(p, contactShadow());
        avatars.set(p.id, actor);
        this.stage.add(actor);
      }
      actor.update(p, state.tick, dt, time);
    }
    this.frame(avatars.get(id)!, yaw, pitch);
    if (view instanceof GpuView) view.interior(this.stage, camera);
    else view.render(camera, avatars.values(), []);
  }

  private frame(self: Avatar, yaw: number, pitch: number) {
    const { x, y, z } = self.position;
    const dx = -Math.sin(yaw), dz = Math.cos(yaw);
    // Shorten the orbit before it reaches the walls, exit or back bar.
    const wall = lounge.halfWidth / 1000 - .44;
    const back = (lounge.counter.z + lounge.counter.depth/2) / 1000 + .12;
    const d = Math.max(0, Math.min(4.9,
      dx ? ((dx > 0 ? wall : -wall) - x) / dx : Infinity,
      dz ? ((dz > 0 ? lounge.front/1000 - .62 : back) - z) / dz : Infinity));
    const tilt = pitch - .42;
    self.visible = d >= 1.65;
    const arm = self.visible ? d : 0;
    const eye = self.visible ? 2.38 + tilt * arm * .75 : 1.67;
    this.camera.position.set(x + arm*dx, Math.min(7.8, y + eye), z + arm*dz);
    this.camera.rotation.set(-tilt * .82, -yaw, 0, 'YXZ');
  }

  dispose() { release(this.stage); }
}
