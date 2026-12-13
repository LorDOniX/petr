// Ladění běžícího programu: zarážky, krokování, pozastavení.
import type { PNode } from '../model';

export type StepMode = 'run' | 'step' | 'over' | 'out';

export class Debugger {
  mode: StepMode = 'run';
  /** Požadavek na pozastavení před dalším příkazem (tlačítko Pozastavit). */
  pauseReq = false;
  private mark = 0;
  private depth = 0;
  private resume: (() => void) | null = null;

  /** Volá se při zastavení (n = příkaz, který se bude provádět, f = rámec funkce). */
  onPause: (n: PNode, f: Map<string, any>) => void = () => {};
  onResume: () => void = () => {};

  constructor(public breakpoints: Set<string>, startPaused = false) {
    if (startPaused) this.mode = 'step';
  }

  get paused() {
    return !!this.resume;
  }

  /** Volá interpret před každým příkazem. */
  async hook(n: PNode, f: Map<string, any>, depth: number) {
    const stop =
      this.pauseReq ||
      this.mode === 'step' ||
      this.breakpoints.has(n.id) ||
      (this.mode === 'over' && depth <= this.mark) ||
      (this.mode === 'out' && depth < this.mark);
    if (!stop) return;
    this.pauseReq = false;
    this.depth = depth;
    await new Promise<void>((r) => {
      this.resume = r;
      this.onPause(n, f);
    });
  }

  /** Pokračování: run = do další zarážky, step = jeden příkaz, over = přes volání funkce, out = ven z funkce. */
  go(mode: StepMode) {
    const r = this.resume;
    if (!r) return;
    this.mode = mode;
    this.mark = this.depth;
    this.resume = null;
    this.onResume();
    r();
  }

  /** Uvolní pozastavený program (při ukončení). */
  release() {
    const r = this.resume;
    this.resume = null;
    r?.();
  }
}
