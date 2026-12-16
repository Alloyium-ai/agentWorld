import type { Player } from '../../core/types.ts';
import { rules } from '../../core/world.ts';

type Sample = { tick: number; player: Player };

// Interpolate verified positions only. Keep a small reserve of movement so
// alternating early/late packets don't repeatedly stop the follow camera.
export class MotionTrack {
  private samples: Sample[] = [];
  private cursor = 0;
  private speed = 1;
  fraction = 1;

  get from() { return this.samples[0].player; }
  get to() { return (this.samples[1] ?? this.samples[0]).player; }

  update(player: Player, tick: number, dt: number) {
    const last = this.samples.at(-1);
    if (!last || last.tick !== tick) {
      if (!last || tick < last.tick || tick - last.tick > 3 || player.deaths !== last.player.deaths ||
          Math.hypot(player.x - last.player.x, player.y - last.player.y, player.z - last.player.z) > 4_000) {
        // Never interpolate through the map after a respawn or a long stall.
        this.samples.length = 0;
        this.cursor = tick;
      } else {
        // Skip redundant idle samples when starting from rest.
        if (!last.player.dx && !last.player.dz && last.player.grounded && !last.player.rollTicks &&
            this.from.x === last.player.x && this.from.y === last.player.y && this.from.z === last.player.z) {
          this.cursor = last.tick;
        }
        this.cursor = Math.max(this.cursor, tick - 2);
        // Reconcile the clock gently at packet boundaries, never per frame.
        const ahead = tick - this.cursor;
        this.speed = Math.max(.8, Math.min(1.25, 1 + (ahead - 1.45) * .28));
      }
      this.samples.push({ player, tick });
    }
    this.cursor = Math.min(tick, this.cursor + dt * rules.hz * this.speed);
    while (this.samples.length > 1 && this.samples[1].tick <= this.cursor) this.samples.shift();
    const [a, b] = this.samples;
    this.fraction = b ? (this.cursor - a.tick) / (b.tick - a.tick) : 1;
  }
}
