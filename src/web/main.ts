import { Connection } from './connection.ts';
import { WorldScene } from './scene.ts';
import { Controls } from './ui/controls.ts';
import { Display, element } from './ui/display.ts';

const canvas = element<HTMLCanvasElement>('scene');
const connection = new Connection();
const display = new Display(action => controls.request(action));
const controls = new Controls(connection, display, canvas);
// Continue sampling held input at the world rate even on a low frame-rate display.
connection.onObservation = () => controls.update(0);
connection.onResult = (result, action) => {
  controls.resolve(action);
  display.result(result, action, connection.state);
};
element('rejoin').onclick = () => connection.reconnect();

let scene: WorldScene | undefined;
let previous = performance.now();
let status = '';

function frame(time: number) {
  const dt = Math.min(.12, Math.max(0, time - previous) / 1000);
  previous = time;
  if (status !== connection.status) {
    status = connection.status;
    display.network(status, connection.detail);
    if (status !== 'online') controls.reset();
  }
  const { state, terrain, selfId, latency } = connection;
  const player = state?.players.find(p => p.id === selfId);
  if (state && terrain && player && status === 'online') {
    if (!scene) {
      try {
        scene = new WorldScene(canvas, terrain);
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
    scene.render(state, selfId, controls.yaw, controls.pitch, dt);
    display.draw(scene, state, player, terrain, controls.yaw, latency, connection.saved);
  }
  requestAnimationFrame(frame);
}

requestAnimationFrame(frame);
