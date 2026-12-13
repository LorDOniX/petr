// Prvky komunikace (etapa 7): síťová hra GAME_*/PLAYER_*/CONNECT_* (náhrada DirectPlay),
// UDP_* a komunikační porty COM_*. Převod ExecCom/ExecNum/ExecLog/ExecTxt.cpp a Exec.cpp.
import { CONNECTIONS, Play, Udp, bus, inetAddr } from './net';
import { Coms } from './serial';
import { heap, type D3DHelpers } from './d3dcmd';
import { decodeCp1250, encodeCp1250 } from './vfs';
import type { Interp } from './interp';

const ri = (v: number) => (isFinite(v) ? Math.round(v) : 0);

interface Comm {
  play: Play | null;
  udp: Udp | null;
  coms: Coms | null;
}
const ST = new WeakMap<Interp, Comm>();
function comm(it: Interp): Comm {
  let s = ST.get(it);
  if (!s) ST.set(it, (s = { play: null, udp: null, coms: null }));
  return s;
}
const play = (it: Interp) => (comm(it).play ??= new Play(it.env.prog.name || 'program'));
const udp = (it: Interp) => (comm(it).udp ??= new Udp());
const coms = (it: Interp) => (comm(it).coms ??= new Coms((name, pick) => it.stage.askSerial(name, pick)));

/** Konec programu: odchod ze hry, zavření soketu a portů. */
export function releaseComm(it: Interp) {
  const s = ST.get(it);
  if (!s) return;
  ST.delete(it);
  s.play?.close();
  s.udp?.close();
  void s.coms?.closeAll();
}

/** Parametr hry: 15 bitů číslo + 0x4000, 16. bit přepínač. */
const parN = (w: number) => (w & 0x7fff) - 0x4000;

export function registerNet(H: Pick<D3DHelpers, 'cmd' | 'exp' | 'part'>) {
  const { cmd, exp, part } = H;
  const textCmd = (k: string, set: (it: Interp, t: string) => unknown) =>
    cmd(k, async function (n, f) {
      const a = this.arg(n);
      await set(this, a ? await this.text(a, f) : '');
    });
  const numCmd = (k: string, set: (it: Interp, v: number) => unknown) =>
    cmd(k, async function (n, f) {
      await set(this, ri(await this.argNum(n, f)));
    });
  const boolCmd = (k: string, set: (it: Interp, v: boolean) => unknown) =>
    cmd(k, async function (n, f) {
      const a = this.arg(n);
      await set(this, a ? await this.bool(a, f) : false);
    });

  // ---------------------------------------------------------- síťová hra (DirectPlay)
  part(['NET_GROUP', 'DIRECTPLAY_GROUP', 'GAME_GROUP', 'GAME_DATA_GROUP']);
  // skupiny palety, které jinak nemají vlastní obsluhu
  part(['OPER_EXTRA', 'WINCONTROL_GROUP', 'FILE_GROUP', 'FILE_FILEGROUP', 'FILE_DATA', 'FILE_ATTRIB', 'FILE_DISKGROUP']);
  exp('CONNECT_LIST', () => CONNECTIONS.map((c) => c + '\r\n').join(''));
  exp('CONNECT_ACT', function () {
    return play(this).connect;
  });
  textCmd('CONNECT_ACT', (it, t) => play(it).setConnect(t));
  exp('GAME_LIST', async function () {
    await bus.ready;
    return play(this).gameListText();
  });
  exp('GAME_ACT', function () {
    return play(this).act?.name ?? '';
  });
  textCmd('GAME_ACT', (it, t) => play(it).setGame(t));
  exp('PLAYER_LIST', function () {
    return play(this).playerListText();
  });
  exp('PLAYER_ACT', function () {
    return play(this).me?.name ?? '';
  });
  textCmd('PLAYER_ACT', (it, t) => play(it).setPlayer(t));
  exp('PLAYER_INX', function () {
    return play(this).me?.i ?? -1;
  });
  exp('PLAYER_MAX', function () {
    return play(this).max;
  });
  numCmd('PLAYER_MAX', (it, v) => play(it).setMax(v));
  exp('GAME_HOST', function () {
    return play(this).host;
  });
  for (let i = 0; i < 8; i++) {
    exp('GAME_N' + (i + 1), function () {
      return parN(play(this).par[i]);
    });
    numCmd('GAME_N' + (i + 1), (it, v) => {
      const p = play(it);
      v = Math.max(-0x4000, Math.min(0x3fff, v));
      p.setPar(i, (p.par[i] & 0x8000) | (v + 0x4000));
    });
    exp('GAME_L' + (i + 1), function () {
      return (play(this).par[i] & 0x8000) !== 0;
    });
    boolCmd('GAME_L' + (i + 1), (it, v) => {
      const p = play(it);
      p.setPar(i, (p.par[i] & 0x7fff) | (v ? 0x8000 : 0));
    });
  }
  exp('GAME_PACKET', function () {
    return play(this).receive();
  });
  cmd('GAME_PACKET', async function (n, f) {
    const a = this.arg(n);
    play(this).send(a ? ri(await this.num(a, f)) : -1);
  });
  exp('GAME_DATAN', function () {
    return new DataView(new Uint8Array(play(this).read(8)).buffer).getFloat64(0, true);
  });
  cmd('GAME_DATAN', async function (n, f) {
    const b = new Uint8Array(8);
    new DataView(b.buffer).setFloat64(0, await this.argNum(n, f), true);
    play(this).sendData(b);
  });
  exp('GAME_DATAT', function () {
    return play(this).readText();
  });
  textCmd('GAME_DATAT', (it, t) => {
    const b = encodeCp1250(t);
    const z = b.indexOf(0);
    play(it).sendData([...(z >= 0 ? b.subarray(0, z) : b), 0]);
  });
  exp('GAME_DATAL', function () {
    return play(this).read(1)[0] !== 0;
  });
  boolCmd('GAME_DATAL', (it, v) => play(it).sendData([v ? 1 : 0]));
  exp('GAME_DATAB', function () {
    return play(this).read(1)[0];
  });
  numCmd('GAME_DATAB', (it, v) => play(it).sendData([Math.max(0, Math.min(255, v))]));
  exp('GAME_IP', async function () {
    await bus.ready;
    return bus.ip;
  });

  // ---------------------------------------------------------- UDP
  part(['UDP_GROUP']);
  exp('UDP_SEND_IP', function () {
    return udp(this).sendIp;
  });
  textCmd('UDP_SEND_IP', (it, t) => (udp(it).sendIp = inetAddr(t)));
  exp('UDP_SEND_PORT', function () {
    return udp(this).sendPort;
  });
  numCmd('UDP_SEND_PORT', (it, v) => udp(it).setSendPort(v));
  exp('UDP_REC_SIZE', function () {
    return udp(this).recSize;
  });
  numCmd('UDP_REC_SIZE', (it, v) => (udp(it).recSize = Math.max(0, Math.min(16384, v))));
  exp('UDP_REC_IP', function () {
    return udp(this).gotIp;
  });
  textCmd('UDP_REC_IP', (it, t) => (udp(it).recIp = inetAddr(t)));
  exp('UDP_REC_PORT', function () {
    return udp(this).gotPort;
  });
  numCmd('UDP_REC_PORT', (it, v) => udp(it).setRecPort(v));
  exp('UDP_TEXT', function () {
    return decodeCp1250(new Uint8Array(udp(this).receive()));
  });
  textCmd('UDP_TEXT', (it, t) => udp(it).send(encodeCp1250(t)));
  exp('UDP_MEM', function () {
    const d = udp(this).receive();
    const h = heap(this);
    if (d.length && h.ok(h.write, d.length)) h.buf.set(d, h.write);
    h.write += d.length;
    return d.length;
  });
  numCmd('UDP_MEM', (it, v) => {
    const h = heap(it);
    const n = Math.max(0, v);
    const d = n && h.ok(h.read, n) ? h.buf.slice(h.read, h.read + n) : new Uint8Array(n);
    h.read += n;
    return udp(it).send(d);
  });

  // ---------------------------------------------------------- komunikační porty
  part(['COM_GROUP']);
  exp('COM_OPEN', async function (n, f) {
    const a = this.arg(n);
    return coms(this).open(a ? await this.text(a, f) : '');
  });
  numCmd('COM_CLOSE', (it, v) => coms(it).close(v));
  exp('COM_ID', function () {
    return coms(this).akt;
  });
  numCmd('COM_ID', (it, v) => coms(it).setId(v));
  exp('COM_NUM', function () {
    return coms(this).receiveByte();
  });
  numCmd('COM_NUM', (it, v) => coms(it).sendByte(v));
  exp('COM_TEXT', function () {
    const c = coms(this);
    let b = c.receiveByte();
    if (c.bits() <= 6) b |= 0x40;
    return decodeCp1250(new Uint8Array([b]));
  });
  textCmd('COM_TEXT', (it, t) => coms(it).sendText(encodeCp1250(t)));
  exp('COM_BAUD', function () {
    return coms(this).baud();
  });
  numCmd('COM_BAUD', (it, v) => coms(it).setBaud(v >>> 0));
  exp('COM_STOP', function () {
    return coms(this).stop2();
  });
  boolCmd('COM_STOP', (it, v) => coms(it).setStop2(v));
  exp('COM_BITS', function () {
    return coms(this).bits();
  });
  numCmd('COM_BITS', (it, v) => coms(it).setBits(v));
  exp('COM_PARIT', function () {
    return coms(this).parity();
  });
  numCmd('COM_PARIT', (it, v) => coms(it).setParity(v));
  exp('COM_IN', function () {
    return coms(this).hasData();
  });
  exp('COM_SEND', function () {
    return coms(this).cts();
  });
  boolCmd('COM_SEND', (it, v) => coms(it).setRts(v));
  exp('COM_RECEIVE', function () {
    return coms(this).dsr();
  });
  boolCmd('COM_RECEIVE', (it, v) => coms(it).setDtr(v));
}
