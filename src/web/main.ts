import { Connection } from './connection.ts';
import { WorldScene } from './scene.ts';
import { Controls } from './ui/controls.ts';
import { Display, element } from './ui/display.ts';
import { Graphics } from './ui/graphics.ts';
import { coinfall } from '../core/coinfall.ts';

let canvas = element<HTMLCanvasElement>('scene');
const connection = new Connection();
const display = new Display(action => controls.request(action));
const controls = new Controls(connection, display, canvas);
// Continue sampling held input at the world rate even on a low frame-rate display.
let indoors:string | undefined;
const entry = new URL(location.href);
let travel = entry.searchParams.get('map') === 'coinfall';
let until = 0, retryAt = 0;
connection.onObservation = observation => {
  const me = observation.state.players.find(p => p.id === connection.selfId);
  const inside = me?.room?.id;
  if (inside !== indoors) {
    indoors = inside;
    controls.reset();
    controls.yaw = 0;
    controls.pitch = .42;
  }
  display.casino.setInside(inside === 'kai-v1' && !travel);
  display.city.setInside(inside === coinfall.id);
  display.city.offer=me && observation.civicDigest ?
    observation.allowed[me.id]?.find(a=>a.type==='rebuild') : undefined;
  if (travel && me) {
    // A saved visitor may still be in the casino. Use the same two confirmed
    // transitions a human would take, preserving the original return spot.
    const tick=observation.state.tick;
    until ||= tick+60;
    const destination=inside==='kai-v1' ? 'street' : coinfall.id;
    const offered=observation.allowed[me.id]?.find(a=>a.type==='visit' && a.destination===destination);
    if (inside===coinfall.id || !observation.coinfallDigest || tick>=until) {
      travel=false;
      if (inside!==coinfall.id) display.notify('Coinfall unavailable. Try C on Tidelands.');
      entry.searchParams.delete('map');
      history.replaceState(null,'',entry);
    } else if (offered && tick>=retryAt) {
      controls.request(offered);
      retryAt=tick+5;
    }
  }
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
    if (status !== 'online') { controls.reset(); display.casino.setInside(false); display.city.setInside(false); }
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
    scene.render(state, selfId, controls.yaw, controls.pitch, dt, display.casino.board, display.city.pulse);
    display.draw(scene, state, player, terrain, controls.yaw, latency, connection.saved);
  }
  requestAnimationFrame(frame);
}

requestAnimationFrame(frame);
