// Spuštění programu: příprava dat (předměty, plochy, sprajty), okno a interpret.
import { CLS, ID, atlasDataUrl } from '../elements';
import { libSprite, libUrl, loadImage } from '../lib';
import { spriteFromValue } from '../editors/sprite-editor';
import type { FncValue, MapValue, PNode, Program } from '../model';
import { Interp, RunError, type IconVal, type MapVal, type RunEnv } from './interp';
import { Debugger } from './debugger';
import { vfs } from './vfs';
import { Stage } from './stage';

async function canvasFrom(src: string): Promise<HTMLCanvasElement> {
  const img = await loadImage(src);
  const c = document.createElement('canvas');
  c.width = img.naturalWidth || img.width;
  c.height = img.naturalHeight || img.height;
  c.getContext('2d', { willReadFrequently: true })!.drawImage(img, 0, 0);
  return c;
}

export interface RunResult {
  error?: RunError | Error;
}

export class Runner {
  stage: Stage;
  interp: Interp | null = null;
  private finished = false;

  dbg: Debugger;

  constructor(
    private prog: Program,
    private resolve: (id: string) => PNode | undefined,
    private onEnd: (r: RunResult) => void,
    opts: { breakpoints?: Set<string>; step?: boolean } = {},
  ) {
    this.stage = new Stage(prog.name);
    this.stage.onClose = () => this.stop();
    this.dbg = new Debugger(opts.breakpoints ?? new Set(), opts.step);
  }

  async start(parent: HTMLElement) {
    this.stage.mount(parent);
    let error: Error | undefined;
    try {
      const env = await this.prepare();
      this.interp = new Interp(env, this.stage);
      this.interp.dbg = this.dbg;
      await this.interp.run();
      this.interp.endComm();
      this.stage.finished();
    } catch (e) {
      error = e as Error;
      if (e instanceof TypeError || e instanceof RangeError) console.error(e);
      this.stage.print('Chyba: ' + (e as Error).message + '\n', true);
    }
    if (!this.finished) this.onEnd({ error });
  }

  stop() {
    this.interp?.stop();
    this.finished = true;
    this.stage.destroy();
    this.onEnd({});
  }

  private async prepare(): Promise<RunEnv> {
    await vfs.load();
    const defs: PNode[] = [];
    const rec = (l: PNode[]) =>
      l.forEach((n) => {
        if (!n.ref) defs.push(n);
        if (n.fn === CLS.FNC && n.value) rec((n.value as FncValue).locals);
        rec(n.children);
      });
    rec(this.prog.global);

    const emptyDef = defs.find((d) => d.role === 'empty');
    const emptyCanvas = await canvasFrom(emptyDef?.value?.png ?? (await atlasDataUrl(ID('NONE'))));
    const emptyIcon: IconVal = { key: emptyDef?.id ?? 'empty', canvas: emptyCanvas };

    const initial = new Map<string, any>();
    const icons = new Map<string, IconVal>();
    if (emptyDef) icons.set(emptyDef.id, emptyIcon);
    for (const d of defs) {
      if (d.fn !== CLS.ICON || d.role === 'empty') continue;
      try {
        const src = d.value?.png ?? (d.src ? libUrl(d.src) : null);
        const iv: IconVal = src ? { key: d.id, canvas: await canvasFrom(src) } : { key: d.id, canvas: emptyCanvas };
        icons.set(d.id, iv);
        initial.set(d.id, iv);
      } catch {
        initial.set(d.id, emptyIcon);
      }
    }
    initial.set(emptyDef?.id ?? 'empty', emptyIcon);

    let mainMapId = '';
    for (const d of defs) {
      if (d.fn !== CLS.MAP) continue;
      const v = (d.value ?? { w: 20, h: 15, cells: [] }) as MapValue;
      const mv: MapVal = {
        w: v.w,
        h: v.h,
        cells: Array.from({ length: v.w * v.h }, (_, i) => (v.cells[i] && icons.get(v.cells[i]!)) || emptyIcon),
        params: Array.from({ length: v.w * v.h }, (_, i) => v.params?.[i] ?? 0),
      };
      initial.set(d.id, mv);
      if (d.role === 'map') mainMapId = d.id;
    }

    for (const d of defs) {
      if (d.fn === CLS.PIC) {
        try {
          const src = d.value?.png ?? (d.src ? libUrl(d.src) : null);
          if (src) initial.set(d.id, { key: d.id, canvas: await canvasFrom(src) });
        } catch {
          /* chybějící obrázek */
        }
      } else if (d.fn === CLS.SND || d.fn === CLS.MUS) {
        const url = d.value?.wav ?? d.value?.mid ?? (d.src ? libUrl(d.src) : null);
        if (url) initial.set(d.id, { key: d.id, url });
      }
    }

    // Petřík a Lucka
    const mkSprite = async (role: 'peter' | 'lucy', fallbackId: number) => {
      const d = defs.find((x) => x.role === role);
      let data = null;
      try {
        if (d?.value?.frames) data = await spriteFromValue(d.value);
        else if (d?.src) data = await libSprite(d.src);
      } catch {
        data = null;
      }
      const fb = data ? null : await canvasFrom(d?.value?.png ?? (await atlasDataUrl(fallbackId)));
      return this.stage.addSprite(data, fb);
    };
    const sprites: [any, any] = [await mkSprite('peter', ID('PETRIK')), await mkSprite('lucy', ID('PETRA'))];
    const peterDef = defs.find((x) => x.role === 'peter');
    const lucyDef = defs.find((x) => x.role === 'lucy');
    if (peterDef) initial.set(peterDef.id, sprites[0]);
    if (lucyDef) initial.set(lucyDef.id, sprites[1]);
    // ostatní sprajty (proměnné typu sprajt)
    for (const d of defs) {
      if (d.fn !== CLS.SPRITE || d.role) continue;
      let data = null;
      try {
        if (d.value?.frames) data = await spriteFromValue(d.value);
        else if (d.src) data = await libSprite(d.src);
      } catch {
        data = null;
      }
      const fb = data ? null : await canvasFrom(await atlasDataUrl(CLS.SPRITE));
      initial.set(d.id, this.stage.addSprite(data, fb));
    }

    return { prog: this.prog, resolve: this.resolve, initial, emptyIcon, sprites, mainMapId };
  }
}
