import { lounge } from '../../core/lounge.ts';
import { coinfall } from '../../core/coinfall.ts';
import { CityGuide } from './coinfall.ts';
import { biomes } from '../art/coast.ts';
import { onShore } from '../../core/islands.ts';
import type { Action, Island, Outcome, Player, Point, State, Terrain } from '../../core/types.ts';
import { rules } from '../../core/world.ts';
import type { WorldScene } from '../scene.ts';
import { Casino } from './casino.ts';
import { islandAt } from './chart.ts';
import { Cartography } from './cartography.ts';
import { casinoDoor, colors, directions, distance, items, meters, navigate, type Route } from './navigation.ts';

const atExit = (p: Player) => !!p.room && distance(p, lounge.exit) <= 1800;
const formatter = new Intl.ListFormat('en-GB');

export function element<T extends HTMLElement = HTMLElement>(id: string): T {
  const result = document.getElementById(id);
  if (!result) throw new Error('Missing interface element ' + id);
  return result as T;
}

function label(id: string, content: string) {
  const node = element(id);
  if (node.textContent !== content) node.textContent = content;
}

function icon(name: string) {
  const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
  const use = document.createElementNS(svg.namespaceURI, 'use');
  use.setAttribute('href', '#' + name);
  svg.setAttribute('aria-hidden', 'true');
  svg.append(use);
  return svg;
}

class Locator {
  private tags = new Map<string, HTMLElement>();
  private seen = new Set<string>();
  private panels: DOMRect[] = [];

  constructor() {
    // Read layout only on resize. Position labels with transforms between resizes.
    const nodes = Array.from(document.querySelectorAll('.left, .right, #vitals'));
    const observer = new ResizeObserver(() => {
      this.panels = nodes.map(node => node.getBoundingClientRect());
    });
    for (const node of [...nodes, document.body]) observer.observe(node);
  }

  draw(scene: WorldScene, state: State, me: Player, terrain: Terrain, route: Route) {
    this.seen.clear();
    const head = scene.project(me, 2.25);
    const foot = scene.project(me, 0);
    const placed: Array<{ x: number; y: number; width: number }> = [];
    const marker = (point: Point, height: number, id: string, symbol: string, text: string) => {
      if (me.room && !id.startsWith('p:')) return;
      const pos = scene.project(point, height);
      if (!pos.visible || pos.y < 48 || pos.y > innerHeight - 95) return;
      // Keep the third-person avatar and neighboring name tags readable.
      const width = 22 + text.length * 3.7;
      const x = Math.min(innerWidth - width, Math.max(width, pos.x));
      let y = pos.y;
      if (Math.abs(x - head.x) < innerHeight * .092 + width && y > head.y && y < foot.y + 26) {
        if (!id.startsWith('p:')) return;
        y = head.y;
      }
      for (let attempt = 0; attempt < 3; attempt++) {
        const hit = placed.find(p => Math.abs(y - p.y) < 32 && Math.abs(x - p.x) < width + p.width);
        if (!hit) break;
        if (attempt === 2) return;
        y = hit.y - 32;
      }
      if (y < 50 || this.panels.some(rect =>
        y > rect.top && y - 34 < rect.bottom && x + width > rect.left && x - width < rect.right)) return;
      placed.push({ x, y, width });
      this.seen.add(id);
      let tag = this.tags.get(id);
      if (!tag) {
        tag = document.createElement('div');
        tag.className = 'marker ' + (id.startsWith('p:') ? 'nameTag' : 'pin');
        tag.append(icon(symbol), document.createElement('span'));
        element('markers').append(tag);
        this.tags.set(id, tag);
      }
      if (tag.lastElementChild!.textContent !== text) tag.lastElementChild!.textContent = text;
      tag.style.translate = Math.round(x) + 'px ' + Math.round(y) + 'px';
    };
    for (const p of state.players) {
      if (p.room?.id === me.room?.id && p.id !== me.id && distance(p, me) <= 25_000) {
        marker(p, 2.25, 'p:' + p.id, p.kind === 'agent' ? 'robot' : 'people', p.name);
      }
    }
    if (route.destination && route.point) {
      marker(route.point, 3.2, 'course', 'target', route.destination.name + ' · ' + meters(me, route.point));
    } else if (route.missing.length === 0 || distance(route.home, me) < 14_000) {
      marker(route.home, 2.75, 'home', 'shelter', 'Shelter · ' + meters(me, route.home));
    }
    if (terrain.layout && distance(casinoDoor, me) < 22000 && !route.casino) {
      marker(casinoDoor, 5.6, 'pmfun', 'target', 'PMfun · ' + meters(me, casinoDoor));
    }
    for (const supply of route.markers) {
      if (distance(supply, me) <= 16_000 || supply === route.point) {
        marker(supply, .92, supply.id, supply.item, meters(me, supply));
      }
    }
    for (const [id, tag] of this.tags) {
      if (!this.seen.has(id)) {
        tag.remove();
        this.tags.delete(id);
      }
    }
  }
}

const failures: Record<string, string> = {
  stale: 'World updated. Try again.',
  unknown: 'Outcome unknown · check your pack',
  unavailable: 'Already collected',
  out_of_range: 'Move closer',
  full_health: 'Health is full',
  rate_limit: 'Wait a moment',
  pack_full: 'Pack full',
  incomplete_pack: 'Collect all three supplies',
  missing_supply: 'Slot empty',
  blocked: 'Path blocked',
  exhausted: 'Not enough stamina',
  airborne: 'Land first',
  cooldown: 'Roll recharging',
  rolling: 'Finish rolling first'
};

export class Display {
  guide = element<HTMLDialogElement>('guide');
  casino = new Casino();
  city = new CityGuide();
  private markers = new Locator();
  private map = new Cartography();
  private slots = new Map<string, HTMLButtonElement>();
  private previous?: Player;
  private tick = -1;
  private route?: Route;
  private timer?: number;
  private rosterKey = '';
  private selected?: Island;
  private places = new Map<Island, HTMLButtonElement>();

  constructor(use: (action: Action) => void) {
    element('cityTravel').onclick = () => use({ type:'visit', destination:coinfall.id });
    element('restore').onclick = () => this.rebuild(use);
    element('exitLounge').onclick = () => use({ type: 'visit', destination: 'street' });
    element('help').onclick = () => this.open('controls');
    element('players').onclick = () => this.open('roster');
    element('map').onclick = () => this.open('valley');
    element('resume').onclick = () => this.guide.close();
    this.guide.onclick = event => {
      if (event.target === this.guide) this.guide.close();
    };
    for (const tab of this.guide.querySelectorAll<HTMLButtonElement>('button[data-panel]')) {
      tab.onclick = () => this.open(tab.dataset.panel!);
    }
    element('interact').onclick = () => this.interact(use);
    label('socket', (location.protocol === 'https:' ? 'wss://' : 'ws://') + location.host + '/play');
    for (const [i, item] of items.entries()) {
      const slot = document.createElement('button');
      const key = document.createElement('b');
      key.textContent = String(i + 1);
      const count = document.createElement('strong');
      count.textContent = '0';
      slot.append(key, icon(item), count);
      slot.title = 'Use ' + item + ' · +' + rules.recovery[item] + ' health (' + key.textContent + ')';
      slot.onclick = () => use({ type: 'use', item });
      this.slots.set(item, slot);
      element('inventory').append(slot);
    }
    for (const key of ['water', 'food', 'medkit', 'shelter'] as const) {
      const entry = document.createElement('span');
      const swatch = icon(key);
      swatch.style.color = colors[key];
      entry.append(swatch, key);
      element('legend').append(entry);
    }
  }

  private open(id: string) {
    for (const tab of this.guide.querySelectorAll<HTMLButtonElement>('button[data-panel]')) {
      element(tab.dataset.panel!).hidden = tab.dataset.panel !== id;
      tab.setAttribute('aria-pressed', String(tab.dataset.panel === id));
    }
    if (!this.guide.open) {
      this.guide.showModal();
      element('guideTitle').focus({ preventScroll: true });
    }
    this.guide.scrollTop = 0;
  }

  toggle(map = false) {
    if (this.guide.open && (!map || !element('valley').hidden)) this.guide.close();
    else this.open(map ? 'valley' : 'controls');
  }

  rebuild(use:(action:Action)=>void) {
    if (this.city.offer) use(this.city.offer);
    else this.notify('Meet at the Launch ring with 3 wood while a site is in ruins');
  }

  interact(use: (action: Action) => void) {
    if (this.previous?.room?.id===coinfall.id) return this.open('valley');
    if (this.previous?.room) {
      if (atExit(this.previous)) use({ type: 'visit', destination: 'street' });
      else this.casino.enter();
    } else if (this.route?.casino) use({ type: 'visit', destination: lounge.id });
    else if (this.route?.interact) use(this.route.interact);
    else if (this.route && this.previous) this.notify(directions(this.route, this.previous));
  }

  notify(message: string) {
    window.clearTimeout(this.timer);
    label('notice', message);
    this.timer = window.setTimeout(() => label('notice', ''), 2200);
  }

  result(result: Outcome, action: Action) {
    if (action.type === 'move') return;
    if (action.type === 'visit' && result.status === 'applied') this.notify('');
    if (result.status !== 'applied') {
      this.notify(failures[result.status] ?? 'Action rejected');
    } else if (action.type === 'rebuild') {
      this.notify('Greenhouse open · Shared shelter for 30 min');
    } else if (action.type === 'deliver') {
      this.notify('Supply run complete!');
    } else if (action.type === 'use') {
      this.notify('Used ' + action.item);
    }
  }

  network(status: string, detail: string) {
    const offline = status === 'offline';
    const ready = status === 'online';
    document.body.classList.toggle('connected', ready);
    element('connection').hidden = ready;
    element('rejoin').hidden = !offline;
    if (!ready) {
      label('count', offline ? 'Offline' : 'Joining');
      label('network', offline ? 'Connection lost' : status === 'verifying' ? 'Checking world state…' : 'Joining Pinefall Valley…');
      label('detail', detail);
    }
  }

  private players(state: State, me: Player) {
    label('count', state.players.length + ' online');
    element('players').setAttribute('aria-label', 'Players online, ' + state.players.length);
    // Keep the list stable while someone is reading it or scrolling it.
    const key = JSON.stringify(state.players.map(p => [p.id, p.name, p.runs, p.kind, p.room?.id]));
    if (key === this.rosterKey) return;
    this.rosterKey = key;
    element('names').replaceChildren(...state.players.map(p => {
      const row = document.createElement('li');
      const runs = document.createElement('b');
      runs.textContent = String(p.runs);
      row.append(icon(p.kind === 'agent' ? 'robot' : 'people'),
        p.name + (p.id === me.id ? ' (you)' : p.kind === 'agent' ? ' (agent)' : '') +
        (p.room?.id===coinfall.id ? ' · Coinfall' : p.room ? ' · KAI bar' : ''), runs);
      return row;
    }));
  }

  private motion(state: State, me: Player) {
    if (this.previous?.stamina !== me.stamina) {
      label('energyValue', String(me.stamina));
      element('stamina').setAttribute('aria-valuenow', String(me.stamina));
      element('energyFill').style.width = me.stamina * 100 / rules.stamina.max + '%';
    }
    const cooldown = Math.max(0, me.rollReadyAt - state.tick - 1);
    const remaining = (cooldown / rules.hz).toFixed(1) + 's';
    const description = me.rollTicks > 1 ? 'Rolling' :
      !me.grounded ? (me.jump === 'extreme' ? 'Extreme jump' : 'Airborne') :
      me.pace !== 'walk' ? me.pace : '';
    const timer = me.rollTicks > 1 ? remaining : 'Roll in ' + remaining;
    const status = [description, cooldown ? timer : ''].filter(Boolean).join(' · ');
    label('movement', status);
    element('movement').hidden = !status;
    label('rollLabel', cooldown ? remaining : 'Roll');
    for (const id of ['jump', 'extreme', 'roll'] as const) {
      const cost = rules.stamina[id === 'jump' ? 'normal' : id];
      const ready = me.grounded && me.rollTicks <= 1 && me.stamina >= cost && (id !== 'roll' || !cooldown);
      element(id).classList.toggle('recharging', !ready);
    }
  }

  private islands(terrain: Terrain, state: State, me: Player, route: Route) {
    if (!terrain.layout || !route.local) return;
    const map = terrain.layout;
    if (!this.places.size) {
      this.guide.classList.add('islands');
      document.title = 'Tidelands · agentWorld';
      label('guideTitle', 'Tidelands');
      element('scene').setAttribute('aria-label', 'Tidelands · Third-person view');
      element('expedition').hidden = false;
      element('cityHelp').hidden = element('cityKeys').hidden = false;
      element('places').hidden = false;
      element('wood').hidden = false;
      const atlas = element('atlas');
      atlas.setAttribute('aria-label', 'North-up Tidelands map. Choose an island here or use the destination buttons.');
      atlas.onclick = event => {
        if (this.previous?.room) return;
        const box = atlas.getBoundingClientRect();
        const zone = islandAt((event.clientX - box.left) / box.width, (event.clientY - box.top) / box.height, terrain);
        if (zone) this.places.get(zone)?.click();
      };
      const heading = document.createElement('b');
      heading.textContent = 'Choose a crossing';
      element('places').append(heading);
      for (const zone of map.islands) {
        const button = document.createElement('button');
        const style = biomes[zone.climate];
        button.style.setProperty('--island', style.pin);
        const quantities = items.map(item => state.loot.filter(l =>
          onShore(zone, l.x, l.z) && l.item === item).length);
        const trees = terrain.obstacles.filter(o => o.kind === 'pine' && onShore(zone,o.x,o.z)).length;
        const title = document.createElement('strong'), climate = document.createElement('span');
        title.textContent = zone.name;
        climate.textContent = style.title + ' · ' + (zone.plots.length ? '8 homesites' : 'Town');
        const resources = document.createElement('small');
        for (const [i, item] of items.entries()) {
          const mark = icon(item);
          mark.style.color = colors[item];
          resources.append(mark, String(quantities[i]));
        }
        resources.append(' · ' + trees + ' trees');
        button.append(title, climate, resources);
        button.onclick = () => {
          this.selected = this.selected === zone || !!this.previous && onShore(zone, this.previous.x, this.previous.z) ? undefined : zone;
          this.tick = -1;
          this.guide.close();
        };
        element('places').append(button);
        this.places.set(zone, button);
      }
      const note = document.createElement('p');
      note.textContent = '♦ PMfun in Pinefall · Outlines show planned homes. C commons, M sawmill, S storehouse.';
      element('places').append(note);
    }
    for (const [i, button] of this.places) {
      button.dataset.here = String(route.local === i);
      button.setAttribute('aria-pressed', String(this.selected === i));
    }
    const inside = !!me.room;
    const city = me.room?.id===coinfall.id;
    element('cityTravel').hidden=inside;
    if (this.previous?.room?.id !== me.room?.id) {
      document.body.classList.toggle('indoors', inside);
      document.body.classList.toggle('coinfall',city);
      element('cityHud').hidden=!city;
      element('cityGuide').hidden=!city;
      const title = city ? 'Coinfall' : inside ? 'KAI · PMfun Casino' : 'Tidelands';
      document.title = title + ' · agentWorld';
      label('guideTitle', title);
      element('scene').setAttribute('aria-label', title + ' · Third-person view');
      element('map').setAttribute('aria-label', city ? 'Open Coinfall map' : inside ? 'Open casino floor plan' : 'Open Tidelands map');
      element('map').title = city ? 'Coinfall map (M)' : inside ? 'Casino floor plan (M)' : 'Island map (M)';
      element('atlas').setAttribute('aria-label', city ? 'BTC center, ETH northwest, SOL northeast, Lost Keys southwest, Launch Strip southeast.' : inside ? 'Bar to the north, exit to Pinefall to the south.'
        : 'North-up Tidelands map. Choose an island here or use the destination buttons.');
    }
    if (city) {
      label('where','Coinfall');
      this.city.update(me,state);
      if (this.previous?.room?.id===coinfall.id && me.survey?.length && me.survey.length>(this.previous.survey?.length ?? 0)) {
        this.notify(me.survey.length===5 ? 'Survey complete · Health restored up to 25 HP' : 'Ring scanned · '+me.survey.length+'/5');
      }
      return;
    }
    if (inside) {
      label('where', 'KAI · PMfun Casino');
      return;
    }
    label('where', route.local.name + ' · ' + biomes[route.local.climate].title);
    if (this.previous && me.wood! > this.previous.wood!) this.notify('Gathered +' + map.harvest.yield + ' wood');
    label('wood', me.harvesting ? 'Cutting · ' + Math.max(0, me.harvesting.finish - state.tick) * 100 + ' ms'
      : 'Wood   ' + me.wood + ' / ' + map.harvest.capacity);
    element('course').hidden = !route.destination;
    if (route.destination) label('course', directions(route, me));
    else if (this.selected) {
      this.notify('Arrived · ' + this.selected.name);
      this.selected = undefined;
    }
  }

  private refresh(state: State, me: Player, route: Route) {
    this.motion(state, me);
    const prev = this.previous?.id === me.id ? this.previous : undefined;
    if (prev && me.deaths > prev.deaths) this.notify('Respawned · pack lost');
    else if (prev && me.health <= 20 && prev.health > 20) this.notify('Low health · use a supply');
    if (prev?.health !== me.health) {
      label('hp', String(me.health));
      element('health').setAttribute('aria-valuenow', String(me.health));
      element('fill').style.width = me.health + '%';
    }
    for (const item of items) {
      const slot = this.slots.get(item)!;
      const quantity = me.pack[item];
      if (quantity === prev?.pack[item]) continue;
      if (prev && quantity > prev.pack[item]) this.notify('Collected ' + item);
      slot.lastElementChild!.textContent = String(quantity);
      slot.setAttribute('aria-label', slot.title + ', ' + quantity + ' in backpack');
      slot.classList.toggle('filled', quantity > 0);
    }
    const progress = 3 - route.missing.length;
    label('progress', progress + ' / 3');
    const needed = route.missing.map(item => item === 'medkit' ? 'a medkit' : item);
    label('objective', progress === 3 ? 'Return to the shelter.' :
      'Find ' + formatter.format(needed) + '.');
    document.querySelectorAll('.segments i').forEach((node, i) => node.classList.toggle('filled', i < progress));
    const interact = element('interact');
    const city = me.room?.id===coinfall.id;
    const prompt = city ? 'District stats' : me.room ? (atExit(me) ? 'Exit to Pinefall' : 'BTC markets') : route.prompt;
    interact.hidden = !me.room && !route.interact && !route.casino;
    if (interact.lastElementChild!.textContent !== prompt) interact.lastElementChild!.textContent = prompt;
    label('destination', city ? 'Scan 5 rings for up to 25 HP. At Launch, press B with 3 wood to rebuild. Rest in the greenhouse or ring for 30 min. X returns to Tidelands.' :
      me.room ? 'E opens the market board. X returns to Pinefall.' : directions(route, me));
    this.players(state, me);
    this.previous = me;
  }

  draw(scene: WorldScene, state: State, me: Player, terrain: Terrain, yaw: number, latency: number, saved: boolean) {
    if (state.tick !== this.tick || !this.route || me.id !== this.previous?.id) {
      this.tick = state.tick;
      this.route = navigate(state, me, terrain, this.selected);
      this.islands(terrain, state, me, this.route);
      this.refresh(state, me, this.route);
      label('identity', me.name + ' · ' + me.runs + (me.runs === 1 ? ' run' : ' runs') +
        (saved ? ' · Saved world' : ' · Temporary world') +
        (latency > 0 ? ' · ' + Math.round(latency) + ' ms' : ''));
    }
    this.map.update(state, me, terrain, yaw, this.route, this.guide.open && !element('valley').hidden);
    this.markers.draw(scene, state, me, terrain, this.route);
  }
}
