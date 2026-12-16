import { Connection } from './connection.ts';
import { WorldScene } from './scene.ts';
import { Controls } from './ui/controls.ts';
import { Display, element } from './ui/display.ts';
import { Graphics } from './ui/graphics.ts';

let canvas = element<HTMLCanvasElement>('scene');
const connection = new Connection();
const display = new Display(action => controls.request(action));
const controls = new Controls(connection, display, canvas);
// Continue sampling held input at the world rate even on a low frame-rate display.
let indoors = false;
connection.onObservation = () => {
  const inside = !!connection.state?.players.find(p => p.id === connection.selfId)?.room;
  if (inside !== indoors) {
    indoors = inside;
    controls.reset();
    controls.yaw = 0;
    controls.pitch = .42;
  }
  display.casino.setInside(inside);
  controls.update(0);
};
connection.onResult = (result, action) => {
  controls.resolve(action);
  display.result(result, action);
};
element('rejoin').onclick = () => connection.reconnect();

let scene: WorldScene | undefined;
const graphics = new Graphics(choice => {
  if (!scene || !connection.terrain) return;
  // Canvas contexts are immutable. Swap only the drawing surface and preserve
  // the WebSocket, player key, inventory and current camera orientation.
  const next = document.createElement('canvas');
  next.id = canvas.id;
  next.setAttribute('aria-label', canvas.getAttribute('aria-label')!);
  const replacement = new WorldScene(next, connection.terrain, choice);
  canvas.replaceWith(next);
  canvas = next;
  controls.bindLook(next);
  scene.dispose();
  scene = replacement;
  graphics.attach(next);
});
let previous = performance.now();
let status = '';

function frame(time: number) {
  const dt = Math.min(.12, Math.max(0, time - previous) / 1000);
  previous = time;
  if (status !== connection.status) {
    status = connection.status;
    display.network(status, connection.detail);
    if (status !== 'online') { controls.reset(); display.casino.setInside(false); }
  }
  const { state, terrain, selfId, latency } = connection;
  const player = state?.players.find(p => p.id === selfId);
  if (state && terrain && player && status === 'online') {
    if (!scene) {
      try {
        scene = new WorldScene(canvas, terrain, graphics.choice);
        graphics.attach(canvas);
      } catch (error) {
        connection.stop('3D view unavailable');
        console.error(error);
        display.network('offline', 'Could not start the 3D view. Try reloading with ?renderer=cpu or ?renderer=webgl.');
        element('network').textContent = 'Could not start the 3D view';
        element('rejoin').hidden = true;
        return;
      }
    }
    controls.update(dt);
    scene.quality = graphics.quality;
    graphics.measure(time, latency);
    scene.render(state, selfId, controls.yaw, controls.pitch, dt, display.casino.board);
    display.draw(scene, state, player, terrain, controls.yaw, latency, connection.saved);
  }
  requestAnimationFrame(frame);
}

requestAnimationFrame(frame);
