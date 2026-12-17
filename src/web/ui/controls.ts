import type { Action, JumpPower, Pace, Player } from '../../core/types.ts';
import { rules } from '../../core/world.ts';
import type { Connection } from '../connection.ts';
import { Display, element } from './display.ts';
import { items } from './navigation.ts';

const moveKeys = ['KeyW', 'KeyA', 'KeyS', 'KeyD'];
const touchPaces: Pace[] = ['walk', 'run', 'sprint'];

export class Controls {
  yaw = 0;
  pitch = .42;
  private display: Display;
  private connection: Connection;
  private pressed = new Set<string>();
  private stick = { x: 0, y: 0 };
  private touchPace: Pace = 'walk';
  private recovering = false;
  private lastSent = -1;
  private pending?: { action: Action; until: number };
  private maneuver?: 'jump' | 'roll';
  private lookPointer?: { id: number; x: number; y: number };

  constructor(connection: Connection, display: Display, canvas: HTMLCanvasElement) {
    this.connection = connection;
    this.display = display;
    this.bindLook(canvas);
    this.bindStick(element('stick'));
    this.bindTouchActions();
    window.addEventListener('keydown', event => this.keydown(event));
    window.addEventListener('keyup', event => this.pressed.delete(event.code));
    window.addEventListener('blur', () => this.reset());
    this.display.casino.dialog.addEventListener('focusin', () => this.reset());
    this.display.guide.addEventListener('focusin', () => this.reset());
    document.addEventListener('visibilitychange', () => this.reset());
  }

  reset() {
    this.pressed.clear();
    this.lookPointer = undefined;
    this.pending = undefined;
    this.recovering = false;
    if (this.connection.status !== 'online') this.maneuver = undefined;
    this.stick = { x: 0, y: 0 };
    element('stick').firstElementChild!.removeAttribute('style');
  }

  resolve(action: Action) {
    if (action.type === this.maneuver) this.maneuver = undefined;
  }

  private get self() {
    return this.connection.state?.players.find(player => player.id === this.connection.selfId);
  }

  // Capture the direction and pace at press time. A short tap should survive
  // a busy tick, but never replay on the far side of a roll.
  request = (action: Action) => {
    const player = this.self;
    if (!player || this.connection.status !== 'online' || this.display.guide.open || this.display.casino.dialog.open) return;
    if (player.rollTicks > 1 || this.maneuver === 'roll') return;
    if (this.pending && this.pending.action.type !== 'move') return;
    if (action.type === 'jump' || action.type === 'roll') {
      if (this.maneuver) return;
      if (!player.grounded) return this.display.notify('Land first');
    } else if (action.type !== 'move') this.display.notify('Sending…');
    this.pending = { action, until: performance.now() + (action.type === 'move' ? 220 : 700) };
    this.update(0);
  };

  private turn(x: number, y: number) {
    this.yaw = (this.yaw + x) % (Math.PI * 2);
    this.pitch = Math.max(.12, Math.min(1.25, this.pitch + y));
  }

  private get shift() {
    return this.pressed.has('ShiftLeft') || this.pressed.has('ShiftRight');
  }

  private pace(player: Player): Pace {
    const pace = this.pressed.has('KeyQ') ? 'sprint' : this.shift ? 'run' : this.touchPace;
    // Avoid alternating between sprint and exhaustion on every other tick.
    if (pace !== 'sprint' || player.stamina >= rules.stamina.sprint * rules.hz) this.recovering = false;
    if (pace === 'sprint' && !this.recovering && player.stamina < rules.stamina.sprint) {
      this.recovering = true;
      this.display.notify('Running · recovering stamina');
    }
    return this.recovering ? 'run' : pace;
  }

  private direction() {
    const side = Number(this.pressed.has('KeyD')) - Number(this.pressed.has('KeyA')) + this.stick.x;
    const forward = Number(this.pressed.has('KeyW')) - Number(this.pressed.has('KeyS')) - this.stick.y;
    const m = 100 / Math.max(1, Math.hypot(side, forward));
    return {
      dx: Math.round(m * (side * Math.cos(this.yaw) + forward * Math.sin(this.yaw))),
      dz: Math.round(m * (side * Math.sin(this.yaw) - forward * Math.cos(this.yaw)))
    };
  }

  private movement(): Action | null {
    const player = this.self;
    const { dx, dz } = this.direction();
    if (!player || (!dx && !dz)) return null;
    return { type: 'move', dx, dz, pace: this.pace(player) };
  }

  private jump(power: JumpPower) {
    const player = this.self;
    if (player) this.request({ type: 'jump', power, ...this.direction(), pace: this.pace(player) });
  }

  private roll() {
    const { dx, dz } = this.direction();
    const backward = { dx: Math.round(-100 * Math.sin(this.yaw)), dz: Math.round(100 * Math.cos(this.yaw)) };
    this.request({ type: 'roll', ...(dx || dz ? { dx, dz } : backward) });
  }

  update(dt: number) {
    if (this.display.casino.dialog.open || this.display.guide.open || this.connection.status !== 'online') return;
    this.turn((Number(this.pressed.has('ArrowRight')) - Number(this.pressed.has('ArrowLeft'))) * 2.4 * dt,
      (Number(this.pressed.has('ArrowDown')) - Number(this.pressed.has('ArrowUp'))) * 1.5 * dt);
    const player = this.self;
    if (!player || player.rollTicks > 1 || this.maneuver === 'roll') {
      this.pending = undefined;
      return;
    }
    if (this.pending && performance.now() >= this.pending.until) {
      if (this.pending.action.type !== 'move') this.display.notify('Action timed out · try again');
      this.pending = undefined;
    }
    const tick = this.connection.state?.tick;
    if (tick === undefined || this.lastSent === tick) return;
    const action = this.pending?.action ?? this.movement();
    if (action && this.connection.send(action, true)) {
      if (action.type === 'jump' || action.type === 'roll') this.maneuver = action.type;
      this.lastSent = tick;
      this.pending = undefined;
    }
  }

  private keydown(event: KeyboardEvent) {
    if (this.display.casino.dialog.open) return;
    if (event.altKey || event.metaKey || event.ctrlKey || event.isComposing) return;
    const target = event.target;
    if (target instanceof HTMLElement && (target.isContentEditable || target.closest('input,textarea,select'))) return;
    const code = event.code;
    if (code === 'Escape' || code === 'KeyM') {
      event.preventDefault();
      if (!event.repeat) this.display.toggle(code === 'KeyM');
      return;
    }
    if (this.display.guide.open || this.connection.status !== 'online') return;
    if (code === 'Space' || code.startsWith('Arrow')) event.preventDefault();
    if (event.repeat || this.pressed.has(code)) return;
    this.pressed.add(code);
    if (moveKeys.includes(code)) {
      const move = this.movement();
      if (move) this.request(move);
    }
    if (code === 'Space') this.jump(event.shiftKey || this.shift ? 'extreme' : 'normal');
    if (code === 'KeyX' && this.self?.room) this.request({ type: 'visit', destination: 'street' });
    if (code === 'KeyC' && this.self?.wood !== undefined && !this.self.room) this.request({ type:'visit', destination:'coinfall-v1' });
    if (code === 'KeyR') this.roll();
    if (code === 'KeyB' && this.self?.room?.id==='coinfall-v1') this.display.rebuild(this.request);
    if (code === 'KeyE') this.display.interact(this.request);
    if (/^Digit[123]$/.test(code)) this.request({ type: 'use', item: items[Number(code.slice(-1)) - 1] });
  }

  private bindTouchActions() {
    const tap = (id: string, perform: () => void) => {
      const button = element(id);
      // Pointerdown also fires when a second thumb holds the movement stick.
      button.onpointerdown = event => { if (event.button === 0) perform(); };
      button.onclick = event => { if (event.detail === 0) perform(); };
    };
    tap('jump', () => this.jump('normal'));
    tap('extreme', () => this.jump('extreme'));
    tap('roll', () => this.roll());
    tap('pace', () => {
      this.touchPace = touchPaces[(touchPaces.indexOf(this.touchPace) + 1) % touchPaces.length];
      element('paceLabel').textContent = this.touchPace;
      element('pace').setAttribute('aria-label', this.touchPace + ' · cycle movement speed');
    });
  }

  bindLook(canvas: HTMLCanvasElement) {
    this.lookPointer = undefined;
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
      const move = this.movement();
      if (move) this.request(move);
    };
    node.onpointermove = drag;
    node.onlostpointercapture = () => {
      pointer = undefined;
      this.stick = { x: 0, y: 0 };
      thumb.style.translate = 'none';
    };
  }
}
