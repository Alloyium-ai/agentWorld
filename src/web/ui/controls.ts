import type { Action } from '../../core/types.ts';
import type { Connection } from '../connection.ts';
import { Display, element } from './display.ts';
import { items } from './navigation.ts';

const moveKeys = ['KeyW', 'KeyA', 'KeyS', 'KeyD'];

export class Controls {
  yaw = 0;
  pitch = .42;
  private display: Display;
  private connection: Connection;
  private pressed = new Set<string>();
  private stick = { x: 0, y: 0 };
  private lastSent = -1;
  private pending?: { action: Action; until: number };
  private lookPointer?: { id: number; x: number; y: number };

  constructor(connection: Connection, display: Display, canvas: HTMLCanvasElement) {
    this.connection = connection;
    this.display = display;
    this.bindLook(canvas);
    this.bindStick(element('stick'));
    window.addEventListener('keydown', event => this.keydown(event));
    window.addEventListener('keyup', event => this.pressed.delete(event.code));
    window.addEventListener('blur', () => this.reset());
    this.display.guide.addEventListener('focusin', () => this.reset());
    document.addEventListener('visibilitychange', () => this.reset());
  }

  reset() {
    this.pressed.clear();
    this.lookPointer = undefined;
    this.pending = undefined;
    this.stick = { x: 0, y: 0 };
    element('stick').firstElementChild!.removeAttribute('style');
  }

  // An explicit interaction takes precedence over held movement on the next available tick.
  request = (action: Action) => {
    if (this.connection.status !== 'online' || this.display.guide.open) return;
    if (this.pending && action.type === 'move') return;
    this.pending = { action, until: performance.now() + (action.type === 'move' ? 180 : 700) };
    if (action.type !== 'move') this.display.notify('Sending…');
    this.update(0);
  };

  private turn(x: number, y: number) {
    this.yaw = (this.yaw + x) % (Math.PI * 2);
    this.pitch = Math.max(.12, Math.min(1.25, this.pitch + y));
  }

  private movement(): Action | null {
    const side = Number(this.pressed.has('KeyD')) - Number(this.pressed.has('KeyA')) + this.stick.x;
    const forward = Number(this.pressed.has('KeyW')) - Number(this.pressed.has('KeyS')) - this.stick.y;
    if (!side && !forward) return null;
    const m = 100 / Math.max(1, Math.hypot(side, forward));
    return {
      type: 'move',
      dx: Math.round(m * (side * Math.cos(this.yaw) + forward * Math.sin(this.yaw))),
      dz: Math.round(m * (side * Math.sin(this.yaw) - forward * Math.cos(this.yaw)))
    };
  }

  update(dt: number) {
    if (this.display.guide.open || this.connection.status !== 'online') return;
    this.turn((Number(this.pressed.has('ArrowRight')) - Number(this.pressed.has('ArrowLeft'))) * 2.4 * dt,
      (Number(this.pressed.has('ArrowDown')) - Number(this.pressed.has('ArrowUp'))) * 1.5 * dt);
    if (this.pending && performance.now() >= this.pending.until) {
      if (this.pending.action.type !== 'move') this.display.notify('Action timed out · try again');
      this.pending = undefined;
    }
    const tick = this.connection.state?.tick;
    if (tick === undefined || this.lastSent === tick) return;
    const action = this.pending?.action ?? this.movement();
    if (action && this.connection.send(action)) {
      this.lastSent = tick;
      this.pending = undefined;
    }
  }

  private keydown(event: KeyboardEvent) {
    if (event.altKey || event.metaKey || event.ctrlKey || event.repeat) return;
    if (event.code === 'Escape' || event.code === 'KeyM') {
      event.preventDefault();
      this.display.toggle(event.code === 'KeyM');
      return;
    }
    if (this.display.guide.open) return;
    this.pressed.add(event.code);
    if (event.code.startsWith('Arrow')) {
      event.preventDefault();
      this.update(.035);
    }
    if (moveKeys.includes(event.code)) {
      const move = this.movement();
      if (move) this.request(move);
    }
    if (event.code === 'KeyE') this.display.interact(this.request);
    if (/^Digit[123]$/.test(event.code)) this.request({ type: 'use', item: items[Number(event.code.slice(-1)) - 1] });
  }

  private bindLook(canvas: HTMLCanvasElement) {
    canvas.onpointerdown = event => {
      if (this.lookPointer || event.button !== 0) return;
      this.lookPointer = { id: event.pointerId, x: event.clientX, y: event.clientY };
      canvas.setPointerCapture(event.pointerId);
    };
    canvas.onpointermove = event => {
      const look = this.lookPointer;
      if (!look || look.id !== event.pointerId) return;
      this.turn((event.clientX - look.x) * .006, (event.clientY - look.y) * .004);
      look.x = event.clientX;
      look.y = event.clientY;
    };
    canvas.onlostpointercapture = () => { this.lookPointer = undefined; };
  }

  private bindStick(node: HTMLElement) {
    let pointer: number | undefined;
    const thumb = node.firstElementChild as HTMLElement;
    const drag = (event: PointerEvent) => {
      if (event.pointerId !== pointer) return;
      const box = node.getBoundingClientRect();
      const x = event.clientX - box.left - box.width / 2;
      const y = event.clientY - box.top - box.height / 2;
      const r = box.width * .35;
      const scale = Math.max(r, Math.hypot(x, y));
      this.stick = { x: x / scale, y: y / scale };
      thumb.style.translate = this.stick.x * r + 'px ' + this.stick.y * r + 'px';
    };
    node.onpointerdown = event => {
      if (pointer !== undefined) return;
      pointer = event.pointerId;
      node.setPointerCapture(pointer);
      drag(event);
    };
    node.onpointermove = drag;
    node.onlostpointercapture = () => {
      pointer = undefined;
      this.stick = { x: 0, y: 0 };
      thumb.style.translate = 'none';
    };
  }
}
