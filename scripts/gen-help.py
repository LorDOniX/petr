#!/usr/bin/env python3
"""Převod nápovědy Petra (HLP/*_cz.rtf, WinHelp RTF) na public/peter-help.json: {topics: [HTML], ids: {id prvku: index tématu}} (načítá se až při F1).
Použití: python3 scripts/gen-help.py <cesta k Peter250src>"""
import glob, html, json, os, re, sys

src = sys.argv[1] if len(sys.argv) > 1 else '/tmp/src/Peter/Peter250src'
out = os.path.join(os.path.dirname(__file__), '..', 'public', 'peter-help.json')


def strip_footnotes(t):
    return re.sub(r'[#$+K@]\{\\footnote[^{}]*(\{[^{}]*\}[^{}]*)*\}', '', t)


def rtf_to_html(t):
    t = strip_footnotes(t)
    # odkazy: {\uldb text}{\v cíl}
    links = []

    def link(m):
        links.append((m.group(1), m.group(2).strip()))
        return '\x00%d\x00' % (len(links) - 1)

    t = re.sub(r'\{\\uldb ((?:[^{}]|\\\{|\\\})*?)\}\{\\v ([^{}]*)\}', link, t)
    t = re.sub(r'\{\\ul ((?:[^{}]|\\\{|\\\})*?)\}\{\\v ([^{}]*)\}', link, t)

    def inline(s):
        s = re.sub(r'\\\{bmc IDF(\d+)\.bmp\\\}', lambda m: '\x01%s\x01' % m.group(1), s)
        s = re.sub(r'\\\{bm[clr] [^}]*\\\}', '', s)
        out = []
        bold = ital = False
        i = 0
        while i < len(s):
            c = s[i]
            if c == '\\':
                m = re.match(r"\\('([0-9a-fA-F]{2})|[a-z]+-?\d* ?|.)", s[i:])
                w = m.group(0)
                i += len(w)
                w = w.strip()
                if w.startswith("\\'"):
                    out.append(bytes([int(w[2:4], 16)]).decode('cp1250'))
                elif w in ('\\par', '\\line'):
                    out.append('\n')
                elif w == '\\tab':
                    out.append(' ')
                elif w == '\\b':
                    out.append('<b>'); bold = True
                elif w == '\\b0':
                    out.append('</b>'); bold = False
                elif w == '\\i':
                    out.append('<i>'); ital = True
                elif w == '\\i0':
                    out.append('</i>'); ital = False
                elif w in ('\\{', '\\}', '\\\\'):
                    out.append(w[1])
                elif w == '\\~':
                    out.append('\u00a0')
                elif w == '\\-':
                    pass
                continue
            if c in '{}':
                i += 1
                continue
            if c in '\r\n':
                i += 1
                continue
            out.append(html.escape(c) if c not in '\x00\x01' else c)
            i += 1
        if ital: out.append('</i>')
        if bold: out.append('</b>')
        return ''.join(out)

    body = inline(t)

    def rl(m):
        text, target = links[int(m.group(1))]
        tx = inline(text)
        if target.isdigit():
            return '<a data-id="%s">%s</a>' % (target, tx)
        return '<span class="hl">%s</span>' % tx

    body = re.sub('\x00(\\d+)\x00', rl, body)
    body = re.sub('\x01(\\d+)\x01', lambda m: '<i class="hi" data-icon="%s"></i>' % m.group(1), body)
    lines = [l.strip() for l in body.split('\n')]
    # první řádek = nadpis
    while lines and not lines[0]:
        lines.pop(0)
    if not lines:
        return ''
    head = '<h3>%s</h3>' % lines[0].replace('<b>', '').replace('</b>', '')
    paras, cur = [], []
    for l in lines[1:]:
        if l:
            cur.append(l)
        elif cur:
            paras.append('<br>'.join(cur)); cur = []
    if cur:
        paras.append('<br>'.join(cur))
    return head + ''.join('<p>%s</p>' % p for p in paras)


topics, res_ids, seen = [], {}, {}
for f in sorted(glob.glob(os.path.join(src, 'HLP', '*_cz.rtf'))):
    s = open(f, 'rb').read().decode('cp1250')
    for topic in s.split('\\page'):
        ids = re.findall(r'#\{\\footnote (\d+)\}', topic)
        if not ids:
            continue
        h = rtf_to_html(topic)
        if not h:
            continue
        if h not in seen:
            seen[h] = len(topics)
            topics.append(h)
        for i in ids:
            res_ids.setdefault(i, seen[h])
json.dump({'topics': topics, 'ids': res_ids}, open(out, 'w', encoding='utf-8'), ensure_ascii=False, separators=(',', ':'))
print(len(topics), 'témat,', len(res_ids), 'prvků ->', out)
