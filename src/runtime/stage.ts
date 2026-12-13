// Okno běžícího programu: plocha, grafika a sprajty vykreslované přes three.js,
// pod tím konzola. Souřadnice Petra: 1 = jedno políčko (32 bodů), osa Y roste nahoru.
import * as THREE from 'three';
import type { SpriteData } from '../formats/peter';
import { rgbaToCanvas } from '../lib';
import { vkFromEvent } from '../keys';

export const CELL = 32;

export interface SpriteState {
  data: SpriteData | null;
  fallback: HTMLCanvasElement | null; // když sprajt chybí, zobrazí se ikona
  visible: boolean;
  x: number; // aktuální pozice (políčka)
  y: number;
  tx: number; // cílová pozice
  ty: number;
  smerN: number;
  smerR: number;
  faze: number;
  steps: number; // zbývající kroky pohybu
  dx: number;
  dy: number;
  timer: number;
  restTimer: number; // animace fází v klidu
  status: number; // uživatelský stav (prvek „stav“)
  mesh: THREE.Mesh;
  textures: THREE.Texture[];
}

export class Stage {
  readonly el: HTMLElement;
  readonly back: HTMLCanvasElement;
  readonly ctx: CanvasRenderingContext2D;
  private renderer: THREE.WebGLRenderer;
  private scene = new THREE.Scene();
  private camera: THREE.OrthographicCamera;
  private backTex: THREE.CanvasTexture;
  private backMesh: THREE.Mesh;
  private raf = 0;
  private last = 0;
  private titleEl: HTMLElement;
  private statusEl: HTMLElement;
  private consoleEl: HTMLElement;
  private consoleOut: HTMLElement;
  private consoleIn: HTMLInputElement;
  private viewport: HTMLElement;
  private scaler: HTMLElement;
  private clientEl: HTMLElement;
  /** Vrstva ovládacích prvků hlavního okna (nad grafikou). */
  readonly layer: HTMLElement;
  /** Vnitřek hlavního okna v bodech; dokud ho program nezmění, odpovídá ploše. */
  clientW = 0;
  clientH = 0;
  clientCustom = false;
  private dialogMode = false;
  private dialogGraph = false;
  /** Klávesy pro ovládací prvky (Esc, Enter); true = zpracováno. */
  onDialogKey: ((e: KeyboardEvent) => boolean) | null = null;
  /** Křížek hlavního okna; true = program zavření odložil (může se zavřít). */
  onCloseRequest: (() => boolean) | null = null;
  private closeAsked = 0;
  private closeWanted = false;
  backDirty = true;
  sprites: SpriteState[] = [];
  /** Okno sprajtů (políčka): sprajty mimo se ořezávají. null = celá plocha. */
  spriteWin: [number, number, number, number] | null = null;
  private clipPlanes = [new THREE.Plane(), new THREE.Plane(), new THREE.Plane(), new THREE.Plane()];
  W = 0;
  H = 0;

  // vstupy
  keyQueue: number[] = [];
  charQueue: string[] = [];
  keysDown = new Set<number>();
  mouseX = 0;
  mouseY = 0;
  mouseL = false;
  mouseR = false;
  clickL = false;
  clickR = false;
  dclickL = false;
  dclickR = false;
  private pendingInput: ((s: string) => void) | null = null;
  private keyWaiters: (() => void)[] = [];
  onClose: () => void = () => {};
  /** Při pozastavení laděním jdou klávesy editoru, ne programu. */
  passKeys = false;
  private debugEl: HTMLElement | null = null;

  constructor(title: string) {
    this.el = document.createElement('div');
    this.el.className = 'stage-overlay';
    this.el.innerHTML = `
      <div class="stage-win">
        <div class="stage-title"><span class="t"></span><button class="close" title="Ukončit (Esc)">✕</button></div>
        <div class="stage-view"></div>
        <div class="stage-status"></div>
        <div class="stage-console hidden">
          <div class="out"></div>
          <input class="in" placeholder="vstup z konzoly…" disabled />
        </div>
      </div>`;
    this.titleEl = this.el.querySelector('.stage-title .t')!;
    this.titleEl.textContent = title;
    this.statusEl = this.el.querySelector('.stage-status')!;
    this.consoleEl = this.el.querySelector('.stage-console')!;
    this.consoleOut = this.el.querySelector('.stage-console .out')!;
    this.consoleIn = this.el.querySelector('.stage-console .in')!;
    this.viewport = this.el.querySelector('.stage-view')!;
    this.scaler = document.createElement('div');
    this.scaler.className = 'stage-scaler';
    this.clientEl = document.createElement('div');
    this.clientEl.className = 'stage-client';
    this.layer = document.createElement('div');
    this.layer.className = 'stage-layer';
    this.scaler.append(this.clientEl);
    this.viewport.append(this.scaler);
    this.el.querySelector('.close')!.addEventListener('click', () => {
      // program může zavření odložit (WINDOW_MAY_CLOSE); druhý klik do 3 s ho ukončí vždy,
      // stejně tak klik při otevřeném dialogu (program na něj čeká a požadavek by nepřevzal)
      const now = performance.now();
      if (!this.closeModal && this.onCloseRequest && now - this.closeAsked > 3000 && this.onCloseRequest()) {
        this.closeAsked = now;
        this.closeWanted = true; // skončí-li program na tento požadavek, okno se zavře
        return;
      }
      this.onClose();
    });

    this.back = document.createElement('canvas');
    this.ctx = this.back.getContext('2d', { willReadFrequently: true })!;
    this.renderer = new THREE.WebGLRenderer({ antialias: false, alpha: false });
    this.renderer.setPixelRatio(1);
    this.renderer.localClippingEnabled = true;
    this.renderer.domElement.className = 'stage-canvas';
    this.clientEl.append(this.renderer.domElement, this.layer);
    this.camera = new THREE.OrthographicCamera(0, 640, 480, 0, -2000, 2000);
    this.backTex = new THREE.CanvasTexture(this.back);
    this.backTex.magFilter = THREE.NearestFilter;
    this.backTex.minFilter = THREE.NearestFilter;
    this.backTex.colorSpace = THREE.SRGBColorSpace;
    this.backMesh = new THREE.Mesh(new THREE.PlaneGeometry(1, 1), new THREE.MeshBasicMaterial({ map: this.backTex }));
    this.scene.add(this.backMesh);

    this.consoleIn.addEventListener('keydown', (e) => {
      e.stopPropagation();
      if (e.key === 'Enter' && this.pendingInput) {
        const v = this.consoleIn.value;
        this.consoleIn.value = '';
        this.consoleIn.disabled = true;
        this.print(v + '\n');
        const r = this.pendingInput;
        this.pendingInput = null;
        r(v);
      }
    });
    const cv = this.clientEl;
    cv.addEventListener('mousemove', (e) => this.updateMouse(e));
    cv.addEventListener('mousedown', (e) => {
      this.updateMouse(e);
      if ((e.target as HTMLElement).closest('.wc')) return; // klik do ovládacího prvku
      this.mouseDown(e.button);
    });
    cv.addEventListener('dblclick', (e) => {
      if ((e.target as HTMLElement).closest('.wc')) return;
      if (e.button === 0) this.dclickL = true;
    });
    window.addEventListener('mouseup', this.onMouseUp);
    cv.addEventListener('contextmenu', (e) => e.preventDefault());
    window.addEventListener('keydown', this.onKeyDown, true);
    document.addEventListener('fullscreenchange', this.onFullscreen);
    window.addEventListener('keyup', this.onKeyUp, true);
    window.addEventListener('resize', this.fit);
  }

  private onMouseUp = (e: MouseEvent) => {
    if (e.button === 0) this.mouseL = false;
    if (e.button === 2) this.mouseR = false;
  };

  mouseDown(button: number) {
    if (button === 0) {
      this.mouseL = true;
      this.clickL = true;
    }
    if (button === 2) {
      this.mouseR = true;
      this.clickR = true;
    }
  }

  setMouse(x: number, y: number) {
    this.mouseX = x;
    this.mouseY = y;
  }

  /** Celá obrazovka jako Alt+Enter v Petrovi: jen vnitřek okna přes celý monitor. */
  toggleFullscreen(on = document.fullscreenElement !== this.el) {
    if (on && document.fullscreenElement !== this.el) return this.el.requestFullscreen?.().catch(() => {});
    if (!on && document.fullscreenElement) return document.exitFullscreen().catch(() => {});
  }
  private onFullscreen = () => {
    this.el.classList.toggle('fs', document.fullscreenElement === this.el);
    this.fit();
  };

  private onKeyDown = (e: KeyboardEvent) => {
    if (e.key === 'Enter' && e.altKey && !e.ctrlKey) {
      e.preventDefault();
      e.stopPropagation();
      this.toggleFullscreen();
      return;
    }
    if (document.activeElement === this.consoleIn) return;
    if (this.passKeys && (e.target as HTMLElement).closest?.('input, textarea')) return;
    if (this.passKeys && (e.target as HTMLElement).closest?.('.stage-dialog')) return; // dialog programu
    if (this.passKeys) {
      if (e.key === 'Escape') {
        e.preventDefault();
        this.onClose();
      }
      return;
    }
    // ovládací prvky okna (Esc = tlačítko pro Esc, Enter = implicitní tlačítko)
    if (this.onDialogKey?.(e)) {
      e.preventDefault();
      e.stopPropagation();
      this.record(e);
      return;
    }
    // Esc ukončí program, jen když program klávesnici nečte (jinak Esc patří programu, jako v Petrovi)
    if (e.key === 'Escape' && (!this.kbUsed || this.isFinished)) {
      e.preventDefault();
      this.onClose();
      return;
    }
    // klávesy v ovládacím prvku zpracuje prvek, program je ale také vidí (jako v Petrovi)
    if ((e.target as HTMLElement).closest?.('.wc, .wwin')) {
      e.stopPropagation();
      this.record(e);
      return;
    }
    e.preventDefault();
    e.stopPropagation();
    this.record(e);
  };

  /** Stav přepínacích kláves (STATUS_NUMLOCK…). */
  locks = { NumLock: false, CapsLock: false, ScrollLock: false, Insert: false };

  /** Program čte klávesnici: Esc pak patří programu (ukončení křížkem). */
  private kbUsed = false;
  private isFinished = false;
  onKeyboardUse: (() => void) | null = null;
  useKeyboard() {
    if (this.kbUsed) return;
    this.kbUsed = true;
    this.onKeyboardUse?.();
  }

  private record(e: KeyboardEvent) {
    if (e.getModifierState) {
      this.locks.NumLock = e.getModifierState('NumLock');
      this.locks.CapsLock = e.getModifierState('CapsLock');
      this.locks.ScrollLock = e.getModifierState('ScrollLock');
    }
    if (e.key === 'Insert') this.locks.Insert = !this.locks.Insert;
    const vk = vkFromEvent(e);
    this.keysDown.add(vk);
    this.keyQueue.push(vk);
    if (this.keyQueue.length > 32) this.keyQueue.shift();
    if (e.key.length === 1) this.charQueue.push(e.key);
    else if (e.key === 'Enter') this.charQueue.push('\n');
    const w = this.keyWaiters;
    this.keyWaiters = [];
    w.forEach((f) => f());
  }

  private onKeyUp = (e: KeyboardEvent) => {
    this.keysDown.delete(vkFromEvent(e));
  };

  waitKey(): Promise<void> {
    return new Promise((r) => this.keyWaiters.push(r));
  }

  private updateMouse(e: MouseEvent) {
    if (this.clientEl.classList.contains('wdis')) return; // aktivní je jiné okno
    if (this.dialogMode && !this.dialogGraph) {
      // dialogový režim: souřadnice ve vnitřku okna
      const r = this.clientEl.getBoundingClientRect();
      const px = ((e.clientX - r.left) / r.width) * this.clientW;
      const py = ((e.clientY - r.top) / r.height) * this.clientH;
      this.mouseX = px / CELL;
      this.mouseY = (this.clientH - py) / CELL;
      return;
    }
    const r = this.renderer.domElement.getBoundingClientRect();
    const px = ((e.clientX - r.left) / r.width) * this.W;
    const py = ((e.clientY - r.top) / r.height) * this.H;
    this.mouseX = px / CELL;
    this.mouseY = (this.H - py) / CELL;
    if (this.cursorRegs.length) this.updateCursor();
  }

  mount(parent: HTMLElement) {
    parent.append(this.el);
    this.last = performance.now();
    const loop = (t: number) => {
      this.raf = requestAnimationFrame(loop);
      this.tick(Math.min(100, t - this.last));
      this.last = t;
      this.draw();
    };
    this.raf = requestAnimationFrame(loop);
  }

  destroy() {
    const m = this.closeModal;
    this.closeModal = null;
    m?.();
    cancelAnimationFrame(this.raf);
    window.removeEventListener('keydown', this.onKeyDown, true);
    window.removeEventListener('keyup', this.onKeyUp, true);
    window.removeEventListener('mouseup', this.onMouseUp);
    window.removeEventListener('resize', this.fit);
    document.removeEventListener('fullscreenchange', this.onFullscreen);
    if (document.fullscreenElement === this.el) document.exitFullscreen().catch(() => {});
    this.renderer.dispose();
    this.el.remove();
  }

  /** Přepne okno do režimu ladění: bez ztmavení, vpravo nahoře, editor zůstává přístupný. Vrací panel ladění. */
  dock(): HTMLElement {
    if (!this.debugEl) {
      this.el.classList.add('docked');
      this.debugEl = document.createElement('div');
      this.debugEl.className = 'stage-debug';
      this.el.querySelector('.stage-win')!.append(this.debugEl);
      this.fit();
    }
    return this.debugEl;
  }

  // --------------------------------------------------------- dialogy a kurzor

  /** Modální okno uvnitř okna programu; vrací stisknuté tlačítko (index). */
  private modal(build: (box: HTMLElement, done: (v: number) => void) => void): Promise<number> {
    return new Promise((res) => {
      const back = document.createElement('div');
      back.className = 'stage-modal';
      const box = document.createElement('div');
      box.className = 'stage-dialog';
      back.append(box);
      this.el.querySelector('.stage-win')!.append(back);
      const prev = this.passKeys;
      this.passKeys = true; // klávesy patří dialogu
      const done = (v: number) => {
        if (!back.isConnected && v !== -1) return;
        this.closeModal = null;
        back.remove();
        this.passKeys = prev;
        res(v);
      };
      this.closeModal = () => done(-1);
      build(box, done);
    });
  }
  private closeModal: (() => void) | null = null;

  /** Dialog jako Windows MessageBox (FNumDialogBox): vrací IDOK=1, IDCANCEL=2, IDABORT=3, IDRETRY=4, IDIGNORE=5, IDYES=6, IDNO=7. */
  messageBox(caption: string, text: string, icon: number, buttons: number, def: number): Promise<number> {
    const sets: [string, number][][] = [
      [['OK', 1]],
      [['OK', 1], ['Storno', 2]],
      [['Přerušit', 3], ['Opakovat', 4], ['Ignorovat', 5]],
      [['Ano', 6], ['Ne', 7], ['Storno', 2]],
      [['Ano', 6], ['Ne', 7]],
      [['Opakovat', 4], ['Storno', 2]],
    ];
    const bs = sets[buttons] ?? sets[0];
    const icons = ['', '⛔', '❓', '⚠️', 'ℹ️'];
    return this.modal((box, done) => {
      const t = document.createElement('div');
      t.className = 'dlg-title';
      t.textContent = caption;
      const body = document.createElement('div');
      body.className = 'dlg-body';
      if (icons[icon]) body.append(Object.assign(document.createElement('span'), { className: 'dlg-icon', textContent: icons[icon] }));
      body.append(Object.assign(document.createElement('div'), { className: 'dlg-text', textContent: text }));
      const bar = document.createElement('div');
      bar.className = 'dlg-bar';
      const cancel = bs.find((b) => b[1] === 2)?.[1] ?? (bs.length === 1 ? 1 : -1);
      bs.forEach(([label, id], i) => {
        const b = document.createElement('button');
        b.textContent = label;
        b.addEventListener('click', () => done(id));
        b.addEventListener('keydown', (e) => {
          if (e.key === 'Escape' && cancel > 0) {
            e.stopPropagation();
            done(cancel);
          }
        });
        bar.append(b);
        if (i === Math.min(bs.length, Math.max(1, def)) - 1) setTimeout(() => b.focus());
      });
      box.append(t, body, bar);
    }).then((v) => (v < 0 ? 2 : v));
  }

  /** Zadání textu (DIALOG_TEXT, DIALOG_FIND); null = Storno. */
  inputBox(caption: string, lines: string[], preset: string): Promise<string | null> {
    let val: string | null = null;
    return this.modal((box, done) => {
      box.innerHTML = `<div class="dlg-title"></div><div class="dlg-body dlg-col"><div class="dlg-text"></div><input class="dlg-input" type="text" spellcheck="false"></div>
        <div class="dlg-bar"><button class="ok">OK</button><button class="cancel">Storno</button></div>`;
      box.querySelector('.dlg-title')!.textContent = caption;
      box.querySelector('.dlg-text')!.textContent = lines.filter((l) => l !== '').join('\n');
      const inp = box.querySelector('.dlg-input') as HTMLInputElement;
      inp.value = preset;
      const ok = () => {
        val = inp.value;
        done(1);
      };
      box.querySelector('.ok')!.addEventListener('click', ok);
      box.querySelector('.cancel')!.addEventListener('click', () => done(2));
      inp.addEventListener('keydown', (e) => {
        if (e.key === 'Enter') ok();
        if (e.key === 'Escape') {
          e.stopPropagation();
          done(2);
        }
      });
      setTimeout(() => {
        inp.focus();
        inp.select();
      });
    }).then(() => val);
  }

  /** Výběr barvy (DIALOG_COLOR); vrací 0xBBGGRR nebo null. */
  colorBox(init: number): Promise<number | null> {
    let val: number | null = null;
    return this.modal((box, done) => {
      box.innerHTML = `<div class="dlg-title">Barva</div><div class="dlg-body"><input class="dlg-color" type="color"></div>
        <div class="dlg-bar"><button class="ok">OK</button><button class="cancel">Storno</button></div>`;
      const inp = box.querySelector('.dlg-color') as HTMLInputElement;
      const v = Math.round(init) >>> 0;
      const hx = (n: number) => n.toString(16).padStart(2, '0');
      inp.value = '#' + hx(v & 255) + hx((v >>> 8) & 255) + hx((v >>> 16) & 255);
      box.querySelector('.ok')!.addEventListener('click', () => {
        const h = inp.value.slice(1);
        val = parseInt(h.slice(0, 2), 16) | (parseInt(h.slice(2, 4), 16) << 8) | (parseInt(h.slice(4, 6), 16) << 16);
        done(1);
      });
      box.querySelector('.cancel')!.addEventListener('click', () => done(2));
      setTimeout(() => (box.querySelector('.ok') as HTMLElement).focus());
    }).then(() => val);
  }

  /** Výběr souboru na virtuálním disku (DIALOG_OPEN/SAVE). Vrací jméno, nebo null. U otevření lze nahrát soubor z počítače. */
  fileBox(title: string, save: boolean, typeName: string, names: string[], preset: string, upload: (f: File) => Promise<string>): Promise<string | null> {
    let val: string | null = null;
    return this.modal((box, done) => {
      box.innerHTML = `<div class="dlg-title"></div><div class="dlg-body dlg-col">
          <div class="dlg-files"></div>
          <label class="dlg-row">Název souboru: <input class="dlg-input" type="text" spellcheck="false"></label>
          <div class="dlg-note"></div></div>
        <div class="dlg-bar"><button class="ok"></button>${save ? '' : '<button class="up">Nahrát z počítače…</button>'}<button class="cancel">Storno</button></div>`;
      box.querySelector('.dlg-title')!.textContent = title || (save ? 'Uložit jako' : 'Otevřít');
      box.querySelector('.ok')!.textContent = save ? 'Uložit' : 'Otevřít';
      box.querySelector('.dlg-note')!.textContent = (typeName ? typeName + ' – ' : '') + 'soubory jsou uložené v prohlížeči (virtuální disk).';
      const list = box.querySelector('.dlg-files')!;
      const inp = box.querySelector('.dlg-input') as HTMLInputElement;
      inp.value = preset;
      const ok = () => {
        if (!inp.value.trim()) return;
        val = inp.value.trim();
        done(1);
      };
      if (!names.length) list.textContent = '(žádné soubory)';
      for (const n of names) {
        const d = document.createElement('div');
        d.className = 'dlg-file';
        d.textContent = n;
        d.addEventListener('click', () => {
          inp.value = n;
          list.querySelectorAll('.sel').forEach((x) => x.classList.remove('sel'));
          d.classList.add('sel');
        });
        d.addEventListener('dblclick', () => {
          inp.value = n;
          ok();
        });
        list.append(d);
      }
      box.querySelector('.ok')!.addEventListener('click', ok);
      box.querySelector('.cancel')!.addEventListener('click', () => done(2));
      const up = box.querySelector('.up');
      if (up) {
        const fi = document.createElement('input');
        fi.type = 'file';
        fi.addEventListener('change', async () => {
          const f = fi.files?.[0];
          if (!f) return;
          val = await upload(f);
          done(1);
        });
        up.addEventListener('click', () => fi.click());
      }
      inp.addEventListener('keydown', (e) => {
        if (e.key === 'Enter') ok();
        if (e.key === 'Escape') {
          e.stopPropagation();
          done(2);
        }
      });
      setTimeout(() => inp.focus());
    }).then(() => val);
  }

  /** Program chce číst soubor, který na virtuálním disku není: nabídne výběr souboru z počítače. */
  askFile(name: string): Promise<File | null> {
    let picked: File | null = null;
    return this.modal((box, done) => {
      box.innerHTML = `<div class="dlg-title">Soubor programu</div>
        <div class="dlg-body"><div class="dlg-text"></div></div>
        <div class="dlg-bar"><button class="pick">Vybrat soubor…</button><button class="skip">Pokračovat bez souboru</button></div>`;
      box.querySelector('.dlg-text')!.textContent = `Program chce číst soubor „${name}“, který ve webové verzi zatím není. Vyberte ho z počítače (uloží se do prohlížeče), nebo pokračujte bez něj.`;
      const inp = document.createElement('input');
      inp.type = 'file';
      inp.addEventListener('change', () => {
        picked = inp.files?.[0] ?? null;
        if (picked) done(1);
      });
      box.querySelector('.pick')!.addEventListener('click', () => inp.click());
      box.querySelector('.skip')!.addEventListener('click', () => done(0));
      setTimeout(() => (box.querySelector('.pick') as HTMLElement).focus());
    }).then(() => picked);
  }

  /** Program otevírá komunikační port: výběr sériového portu musí potvrdit uživatel (Web Serial). */
  askSerial(name: string, pick: () => Promise<boolean>): Promise<boolean> {
    return this.modal((box, done) => {
      box.innerHTML = `<div class="dlg-title">Komunikační port</div>
        <div class="dlg-body"><div class="dlg-text"></div></div>
        <div class="dlg-bar"><button class="pick">Vybrat port…</button><button class="skip">Pokračovat bez portů</button></div>`;
      box.querySelector('.dlg-text')!.textContent = `Program chce otevřít port ${name}. Vyberte sériový port počítače, který mu má prohlížeč přiřadit (výběr si zapamatuje), nebo pokračujte bez portů (program se už na další porty nebude ptát).`;
      box.querySelector('.pick')!.addEventListener('click', async () => {
        if (await pick()) done(1);
      });
      box.querySelector('.skip')!.addEventListener('click', () => done(0));
      setTimeout(() => (box.querySelector('.pick') as HTMLElement).focus());
    }).then((v) => v === 1);
  }

  /** Oblasti s vlastním kurzorem myši (souřadnice v políčkách, poslední má přednost). */
  private cursorRegs: { x1: number; y1: number; x2: number; y2: number; css: string }[] = [];
  setCursorRegion(x1: number, y1: number, w: number, h: number, css: string) {
    const x2 = x1 + w;
    const y2 = y1 + h;
    if (x2 <= x1 || y2 <= y1) return;
    this.cursorRegs = this.cursorRegs.filter((r) => !(r.x1 >= x1 && r.y1 >= y1 && r.x2 <= x2 && r.y2 <= y2));
    this.cursorRegs.push({ x1, y1, x2, y2, css });
    this.updateCursor();
  }
  private updateCursor() {
    let css = '';
    for (let i = this.cursorRegs.length - 1; i >= 0; i--) {
      const r = this.cursorRegs[i];
      if (this.mouseX >= r.x1 && this.mouseX < r.x2 && this.mouseY >= r.y1 && this.mouseY < r.y2) {
        css = r.css;
        break;
      }
    }
    this.renderer.domElement.style.cursor = css;
  }

  setTitle(t: string) {
    this.titleEl.textContent = t;
  }

  title(): string {
    return this.titleEl.textContent ?? '';
  }

  /** Poloha okna programu na obrazovce. */
  winRect(): DOMRect {
    return this.el.querySelector('.stage-win')!.getBoundingClientRect();
  }

  /** Velikost vnitřku hlavního okna nastavená programem (body). */
  setClientSize(w: number, h: number) {
    this.clientCustom = true;
    this.clientW = Math.round(w);
    this.clientH = Math.round(h);
    this.layout();
  }

  /** Dialogový režim: místo grafiky plocha v barvě tlačítek (pokud program nechce grafické pozadí). */
  setDialogMode(on: boolean, graph: boolean) {
    this.dialogMode = on;
    this.dialogGraph = graph;
    this.clientEl.classList.toggle('dialog', on && !graph);
    this.fit();
  }

  setClientDisabled(d: boolean) {
    this.clientEl.classList.toggle('wdis', d);
  }

  /** Rámeček a titulek hlavního okna. */
  setFrame(border: boolean, caption: boolean) {
    const w = this.el.querySelector('.stage-win') as HTMLElement;
    w.classList.toggle('noframe', !border);
    w.classList.toggle('nocaption', !caption);
    this.fit();
  }

  private layout() {
    const cs = this.clientEl.style;
    cs.width = this.clientW + 'px';
    cs.height = this.clientH + 'px';
    const cv = this.renderer.domElement;
    cv.style.width = this.W + 'px';
    cv.style.height = this.H + 'px';
    cv.style.left = Math.round((this.clientW - this.W) / 2) + 'px';
    cv.style.top = Math.round((this.clientH - this.H) / 2) + 'px';
    this.fit();
  }

  finished() {
    this.isFinished = true;
    this.onCloseRequest = null; // po skončení programu křížek zavírá vždy
    if (this.closeWanted) {
      this.onClose();
      return;
    }
    this.onDialogKey = null; // Esc už nepatří ovládacím prvkům programu
    // program s okenními prvky nebo 3D grafikou končí jako v Petrovi i zavřením okna
    if (this.layer.querySelector('.wc') || this.clientEl.querySelector('.stage-3d')) {
      this.onClose();
      return;
    }
    if (!this.statusEl.textContent) this.statusEl.textContent = 'Program skončil. Okno zavřete klávesou Esc.';
  }

  setStatus(t: string) {
    this.statusEl.textContent = t;
  }

  /** Nastaví velikost plochy (v políčkách). */
  resize(cw: number, ch: number) {
    this.W = cw * CELL;
    this.H = ch * CELL;
    this.back.width = this.W;
    this.back.height = this.H;
    this.ctx.imageSmoothingEnabled = false;
    this.camera.right = this.W;
    this.camera.top = this.H;
    this.camera.updateProjectionMatrix();
    this.backMesh.scale.set(this.W, this.H, 1);
    this.backMesh.position.set(this.W / 2, this.H / 2, 0);
    this.renderer.setSize(this.W, this.H, false);
    this.backTex.dispose();
    this.backTex = new THREE.CanvasTexture(this.back);
    this.backTex.magFilter = THREE.NearestFilter;
    this.backTex.minFilter = THREE.NearestFilter;
    this.backTex.colorSpace = THREE.SRGBColorSpace;
    (this.backMesh.material as THREE.MeshBasicMaterial).map = this.backTex;
    this.backDirty = true;
    if (!this.clientCustom) {
      this.clientW = this.W;
      this.clientH = this.H;
    }
    this.layout();
  }

  /** Současné měřítko zobrazení vnitřku okna. */
  fitScale = 1;

  /** Plátno 3D grafiky: nad 2D grafikou, pod ovládacími prvky. */
  attach3D(c: HTMLCanvasElement) {
    this.clientEl.insertBefore(c, this.layer);
  }

  fit = () => {
    if (!this.clientW || !this.clientH) return;
    const docked = !!this.debugEl;
    if (this.el.classList.contains('fs')) {
      // celá obrazovka: vyplnit monitor se zachováním poměru stran
      const s = Math.min(window.innerWidth / this.clientW, window.innerHeight / this.clientH);
      this.fitScale = s;
      this.clientEl.style.transform = `scale(${s})`;
      this.scaler.style.width = this.clientW * s + 'px';
      this.scaler.style.height = this.clientH * s + 'px';
      return;
    }
    const maxW = window.innerWidth * (docked ? 0.4 : 0.9);
    const maxH = window.innerHeight * (docked ? 0.45 : 0.9) - (docked ? 0 : this.consoleEl.classList.contains('hidden') ? 60 : 220);
    let s = Math.min(maxW / this.clientW, maxH / this.clientH);
    s = s >= 1 ? Math.floor(s) : s;
    // dialogová okna se nezvětšují (text by byl rozmazaný a obří)
    if (this.dialogMode && !this.dialogGraph) s = Math.min(1, s);
    this.fitScale = s;
    this.clientEl.style.transform = s === 1 ? '' : `scale(${s})`;
    this.scaler.style.width = this.clientW * s + 'px';
    this.scaler.style.height = this.clientH * s + 'px';
  };

  // --------------------------------------------------------- sprajty

  private texturesOf(data: SpriteData | null, fallback: HTMLCanvasElement | null): THREE.Texture[] {
    const textures: THREE.Texture[] = [];
    const mk = (c: HTMLCanvasElement) => {
      const t = new THREE.CanvasTexture(c);
      t.magFilter = THREE.NearestFilter;
      t.minFilter = THREE.NearestFilter;
      t.colorSpace = THREE.SRGBColorSpace;
      return t;
    };
    if (data) for (const f of data.frames) textures.push(mk(rgbaToCanvas(f)));
    else if (fallback) textures.push(mk(fallback));
    return textures;
  }

  addSprite(data: SpriteData | null, fallback: HTMLCanvasElement | null): SpriteState {
    const textures = this.texturesOf(data, fallback);
    const w = data?.w ?? 32;
    const h = data?.h ?? 32;
    const mesh = new THREE.Mesh(
      new THREE.PlaneGeometry(w, h),
      new THREE.MeshBasicMaterial({ map: textures[0] ?? null, transparent: true, clippingPlanes: this.clipPlanes }),
    );
    mesh.visible = false;
    mesh.position.z = 1 + (data?.level ?? 1000) / 10000;
    this.scene.add(mesh);
    const s: SpriteState = {
      data, fallback, visible: false, x: 0, y: 0, tx: 0, ty: 0, smerN: 0, smerR: 0, faze: 0,
      steps: 0, dx: 0, dy: 0, timer: 0, restTimer: 0, status: 0, mesh, textures,
    };
    // Displej se v Petrovi překresluje jen občas: sprajt skrytý a znovu zobrazený mezi dvěma
    // snímky (např. Petřík skrytý při odkrývání políček) nemá blikat. Při skrytí se proto
    // pamatuje poslední viditelný stav a ten se v nejbližším snímku ještě vykreslí.
    let vis = false;
    Object.defineProperty(s, 'visible', {
      get: () => vis,
      set: (v: boolean) => {
        if (vis && !v) this.shown.set(s, { x: s.x, y: s.y, faze: s.faze, smerN: s.smerN });
        vis = v;
      },
      enumerable: true,
    });
    this.sprites.push(s);
    return s;
  }
  /** Sprajty skryté od posledního snímku (poslední viditelný stav). */
  private shown = new Map<SpriteState, { x: number; y: number; faze: number; smerN: number }>();

  /** Nový samostatný sprajt se stejným vzhledem (proměnné sprajtů v seznamu). */
  cloneSprite(s: SpriteState): SpriteState {
    return this.addSprite(s.data, s.fallback);
  }

  /** Přiřazení sprajtu: převezme vzhled jiného sprajtu, poloha zůstane. */
  setSpriteLook(s: SpriteState, src: SpriteState) {
    if (s === src || s.data === src.data) return;
    s.textures.forEach((t) => t.dispose());
    s.data = src.data;
    s.fallback = src.fallback;
    s.textures = this.texturesOf(src.data, src.fallback);
    s.mesh.geometry.dispose();
    s.mesh.geometry = new THREE.PlaneGeometry(src.data?.w ?? 32, src.data?.h ?? 32);
    s.mesh.position.z = 1 + (src.data?.level ?? 1000) / 10000;
    const n = src.data?.smer ?? 1;
    if (s.smerN >= n) s.smerN = 0;
    s.smerR = (s.smerN * 2 * Math.PI) / n;
    if (s.faze >= (src.data?.faze ?? 1)) s.faze = 0;
  }

  setSpriteVisible(s: SpriteState, v: boolean) {
    s.visible = v;
    if (!v) {
      // dokončení pohybu skokem (jako SetSpriteVisible v Petrovi)
      s.steps = 0;
      s.x = s.tx;
      s.y = s.ty;
      const k = s.data?.klid ?? 1;
      while (s.faze >= k && k > 0) s.faze -= k;
    }
  }

  setSpriteFaze(s: SpriteState, f: number) {
    const n = s.data?.faze ?? 1;
    s.faze = ((Math.round(f) % n) + n) % n;
  }

  /** Zahájí plynulý přesun sprajtu na cílovou pozici (podle Petra: Kroku fází na políčko). */
  moveSprite(s: SpriteState, x: number, y: number) {
    s.tx = x;
    s.ty = y;
    const dx = x - s.x;
    const dy = y - s.y;
    const kroku = s.data?.kroku ?? 8;
    let steps = Math.round(Math.sqrt(dx * dx + dy * dy) * kroku);
    if (dx || dy) {
      const n = s.data?.smer ?? 1;
      const d = (2 * Math.PI) / n;
      let sn = Math.round(Math.atan2(dy, dx) / d);
      sn = ((sn % n) + n) % n;
      s.smerN = sn;
      s.smerR = sn * d;
    }
    if (!s.visible || steps === 0) {
      s.x = x;
      s.y = y;
      s.steps = 0;
      return;
    }
    s.steps = steps;
    s.dx = dx / steps;
    s.dy = dy / steps;
    s.timer = 0;
  }

  setSpriteDir(s: SpriteState, angle: number) {
    const n = s.data?.smer ?? 1;
    const d = (2 * Math.PI) / n;
    let sn = Math.round(angle / d);
    sn = ((sn % n) + n) % n;
    s.smerN = sn;
    s.smerR = sn * d;
  }

  private tick(dt: number) {
    for (const s of this.sprites) {
      if (s.steps <= 0) {
        // animace v klidu (více klidových fází)
        const d = s.data;
        if (s.visible && d && d.klid > 1) {
          s.restTimer += dt;
          const delay = Math.max(10, d.delay);
          while (s.restTimer >= delay) {
            s.restTimer -= delay;
            s.faze = (s.faze + 1) % d.klid;
          }
        }
        continue;
      }
      const delay = Math.max(10, s.data?.delay ?? 55);
      s.timer += dt;
      while (s.timer >= delay && s.steps > 0) {
        s.timer -= delay;
        s.steps--;
        if (s.steps === 0) {
          s.x = s.tx;
          s.y = s.ty;
        } else {
          s.x += s.dx;
          s.y += s.dy;
        }
        const d = s.data;
        if (d && d.faze > d.klid) {
          s.faze = s.faze < d.klid ? d.klid : s.faze + 1;
          if (s.faze >= d.faze) s.faze = d.klid;
        }
      }
      if (s.steps === 0) s.faze = 0;
    }
  }

  /** Hromadný posun všech sprajtů (políčka). */
  shiftSprites(dx: number, dy: number) {
    for (const s of this.sprites) {
      s.x += dx;
      s.tx += dx;
      s.y += dy;
      s.ty += dy;
    }
  }

  isMoving(s: SpriteState) {
    return s.steps > 0;
  }

  private draw() {
    const win = this.spriteWin;
    const [p0, p1, p2, p3] = this.clipPlanes;
    if (win) {
      p0.set(new THREE.Vector3(1, 0, 0), -win[0] * CELL);
      p1.set(new THREE.Vector3(0, 1, 0), -win[1] * CELL);
      p2.set(new THREE.Vector3(-1, 0, 0), win[2] * CELL);
      p3.set(new THREE.Vector3(0, -1, 0), win[3] * CELL);
    } else for (const p of this.clipPlanes) p.set(new THREE.Vector3(1, 0, 0), 1e9);
    if (this.backDirty) {
      this.backTex.needsUpdate = true;
      this.backDirty = false;
    }
    for (const s of this.sprites) {
      const snap = s.visible ? null : this.shown.get(s);
      s.mesh.visible = s.visible || !!snap;
      if (!s.mesh.visible) continue;
      const st = snap ?? s;
      const d = s.data;
      const idx = d ? st.faze + st.smerN * d.faze : 0;
      const mat = s.mesh.material as THREE.MeshBasicMaterial;
      const tex = s.textures[idx] ?? s.textures[0];
      if (mat.map !== tex) {
        mat.map = tex;
        mat.needsUpdate = true;
      }
      const w = d?.w ?? 32;
      const h = d?.h ?? 32;
      s.mesh.position.x = Math.round(st.x * CELL + w / 2);
      s.mesh.position.y = Math.round(st.y * CELL + h / 2);
    }
    this.shown.clear();
    this.renderer.render(this.scene, this.camera);
  }

  // --------------------------------------------------------- konzola

  showConsole() {
    if (this.consoleEl.classList.contains('hidden')) {
      this.consoleEl.classList.remove('hidden');
      this.fit();
    }
  }

  print(text: string, err = false) {
    this.showConsole();
    const span = document.createElement('span');
    if (err) span.className = 'err';
    span.textContent = text;
    this.consoleOut.append(span);
    this.consoleOut.scrollTop = this.consoleOut.scrollHeight;
  }

  readLine(): Promise<string> {
    this.showConsole();
    this.consoleIn.disabled = false;
    this.consoleIn.focus();
    return new Promise((r) => (this.pendingInput = r));
  }
}
