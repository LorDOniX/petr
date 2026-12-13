// Kódy kláves Petra (Windows virtual-key) a převod z KeyboardEvent.
import { ID } from './elements';

const VK_TABLE = [
  112, 113, 114, 115, 116, 117, 118, 119, 120, 121, 122, 123, // F1–F12
  ...Array.from({ length: 26 }, (_, i) => 65 + i), // A–Z
  96, 97, 98, 99, 100, 101, 102, 103, 104, 105, // NUM0–9
  110, 107, 109, 106, 111, 13, 144, // num . + - * / enter numlock
  49, 50, 51, 52, 53, 54, 55, 56, 57, 48, // 1–0
  192, 189, 187, 220, 219, 221, 186, 222, 188, 190, 191,
  27, 9, 20, 91, 8, 13, 93, // esc tab caps win bs enter menu
  37, 39, 38, 40, 45, 46, 36, 35, 33, 34, 42, 145, 19, 16, 17, 18, 32,
];

/** Kód klávesy pro prvek z tabulky kláves Petra (nebo undefined). */
export function vkOfElement(fn: number): number | undefined {
  const beg = ID('F1');
  const end = ID('VK_SPACE');
  if (fn >= beg && fn <= end) return VK_TABLE[fn - beg];
  if (fn === ID('VK_NOKEY')) return 0;
  return undefined;
}

const CODE_VK: Record<string, number> = {
  Escape: 27, Tab: 9, CapsLock: 20, Backspace: 8, Enter: 13, NumpadEnter: 13, Space: 32,
  ArrowLeft: 37, ArrowUp: 38, ArrowRight: 39, ArrowDown: 40, Insert: 45, Delete: 46, Home: 36, End: 35,
  PageUp: 33, PageDown: 34, ShiftLeft: 16, ShiftRight: 161, ControlLeft: 17, ControlRight: 163,
  AltLeft: 18, AltRight: 165, MetaLeft: 91, MetaRight: 92, ContextMenu: 93, Pause: 19, ScrollLock: 145,
  NumLock: 144, NumpadDecimal: 110, NumpadAdd: 107, NumpadSubtract: 109, NumpadMultiply: 106, NumpadDivide: 111,
  Backquote: 192, Minus: 189, Equal: 187, Backslash: 220, BracketLeft: 219, BracketRight: 221,
  Semicolon: 186, Quote: 222, Comma: 188, Period: 190, Slash: 191,
};

export function vkFromEvent(e: KeyboardEvent): number {
  const c = e.code;
  if (/^Key[A-Z]$/.test(c)) return c.charCodeAt(3);
  if (/^Digit[0-9]$/.test(c)) return c.charCodeAt(5);
  if (/^Numpad[0-9]$/.test(c)) return 96 + Number(c[6]);
  if (/^F([1-9]|1[0-2])$/.test(c)) return 111 + Number(c.slice(1));
  return CODE_VK[c] ?? e.keyCode ?? 0;
}
