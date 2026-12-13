// Přehrávač samostatné webové hry (exportovaný program Petra bez editoru).
import css from './style.css?inline';
import { CLS } from './elements';
import type { FncValue, PNode, Program } from './model';
import { Runner } from './runtime/runner';

const st = document.createElement('style');
st.textContent = css + `
.player-end { position: fixed; inset: 0; display: flex; align-items: center; justify-content: center; flex-direction: column; gap: 12px; color: #fff; }
.player-end button { font: inherit; font-size: 16px; padding: 6px 18px; border: 1px outset #fff; background: #d4d0c8; cursor: pointer; }`;
document.head.append(st);

const prog = JSON.parse(document.getElementById('petr-program')!.textContent!) as Program;
const index = new Map<string, PNode>();
const rec = (l: PNode[]) =>
  l.forEach((n) => {
    index.set(n.id, n);
    if (n.fn === CLS.FNC && !n.ref && n.value) {
      rec((n.value as FncValue).body);
      rec((n.value as FncValue).locals);
    }
    rec(n.children);
  });
rec(prog.global);

function start() {
  document.querySelector('.player-end')?.remove();
  const original = JSON.stringify(prog.global);
  const r = new Runner(prog, (id) => index.get(id), (res) => {
    // program mohl měnit hodnoty v definicích; další spuštění začne od původních
    prog.global = JSON.parse(original);
    index.clear();
    rec(prog.global);
    setTimeout(() => r.stage.destroy(), 0);
    const end = document.createElement('div');
    end.className = 'player-end';
    const msg = document.createElement('div');
    msg.textContent = res.error ? 'Chyba: ' + res.error.message : `Program „${prog.name}“ skončil.`;
    const again = document.createElement('button');
    again.textContent = 'Spustit znovu';
    again.addEventListener('click', start);
    end.append(msg, again);
    document.body.append(end);
    again.focus();
  });
  void r.start(document.body);
}
start();
