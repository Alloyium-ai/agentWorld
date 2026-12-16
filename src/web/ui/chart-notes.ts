import { freshness, gapAt, type Trace } from '../art/trace.ts';

// The legend stays usable when a gap is too narrow to hit on a touch screen.
export class ChartNotes {
  private trace?: Trace;
  private age = document.createElement('span');
  private tip = document.createElement('div');
  private toggle = document.createElement('button');
  private list = document.createElement('ul');

  constructor(canvas: HTMLCanvasElement) {
    const row = document.createElement('div');
    row.className = 'chartNotes';
    row.append(this.age,this.toggle);
    this.tip.className = 'gapTip';
    this.tip.hidden = this.list.hidden = this.toggle.hidden = true;
    this.toggle.type = 'button';
    this.list.className = 'gapList';
    this.list.id = canvas.id+'Gaps';
    this.toggle.setAttribute('aria-controls',this.list.id);
    this.toggle.onclick = () => this.expand(this.list.hidden);
    canvas.after(this.tip,row,this.list);

    const inspect = (event: PointerEvent) => {
      if (!this.trace) return;
      const rect = canvas.getBoundingClientRect();
      const u = (event.clientX-rect.left)/rect.width, v = (event.clientY-rect.top)/rect.height;
      const gap = gapAt(this.trace,u*canvas.width,v*canvas.height);
      if (event.pointerType === 'touch') {
        if (gap && event.type === 'pointerdown') this.expand(true);
        return;
      }
      this.tip.hidden = !gap;
      if (!gap) return;
      this.tip.textContent = gap.message;
      const center = (gap.left+gap.right)*50/canvas.width;
      this.tip.style.left = center+'%';
      this.tip.style.transform = 'translateX(-'+center+'%)';
      this.tip.style.top = v < .5 ? rect.height+3+'px' : '4px';
    };
    canvas.onpointermove = inspect;
    canvas.onpointerdown = inspect;
    canvas.onpointerleave = () => { this.tip.hidden = true; };
    canvas.onpointercancel = () => { this.tip.hidden = true; };
  }

  private expand(show: boolean) {
    this.tip.hidden = true;
    this.list.hidden = !show;
    this.toggle.setAttribute('aria-expanded', String(show));
  }

  update(trace: Trace) {
    const count = trace.gaps.length;
    this.expand(!!count && this.trace?.feed === trace.feed && !this.list.hidden);
    this.trace = trace;
    this.tick();
    this.toggle.hidden = !count;
    this.toggle.textContent = count + (count === 1 ? ' gap' : ' gaps') + ' · Details';
    this.list.replaceChildren(...trace.gaps.map(gap => {
      const li = document.createElement('li');
      li.textContent = gap.message;
      return li;
    }));
  }

  tick() {
    if (!this.trace) return;
    const { feed, latest } = this.trace, now = Date.now()/1000;
    const status = freshness(feed,latest,now);
    const seconds = Math.max(0,Math.floor(now-(latest ?? now)));
    const ago = seconds >= 3600 ? Math.floor(seconds/3600)+'h '+Math.floor(seconds/60)%60+'m'
      : seconds < 60 ? seconds+'s' : Math.floor(seconds/60)+'m '+seconds%60+'s';
    this.age.dataset.current = String(status === 'Current');
    this.age.textContent = status === 'No data' ? 'No samples' : status+' · Last point '+ago+' ago';
  }
}
