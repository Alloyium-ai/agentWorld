import { PlayerClient } from '../net/player.ts';

export class Connection extends PlayerClient {
  constructor() {
    const params = new URLSearchParams(location.search);
    const name = params.get('name') ?? '';
    super(new URL(location.origin), /^[a-zA-Z0-9_-]{1,18}$/.test(name) ? name : 'Ranger-' + Math.floor(100 + Math.random() * 900), 'human',
      params.get('pin') ?? undefined);
    this.reconnect();
    window.addEventListener('pagehide', () => void this.leave());
  }
}
