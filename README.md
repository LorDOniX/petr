# Petr ve webovém prohlížeči

Webová verze vizuálního programovacího nástroje **Petr** (Gemtree Peter 2.50) postavená na
Vite + TypeScript + three.js. Vzhled a ovládání vychází z originálu.

## Spuštění

```bash
npm install
npm run dev        # http://localhost:5173
```

`npm run dev` nejdřív sestaví přehrávač `public/petr-player.js`, který potřebuje export her.

Potřeba je Node.js 20.19+ nebo 22.12+. Knihovna Petra se čte přímo ze složky `assets` v kořeni projektu
(jiná cesta: proměnná prostředí `PETR_ASSETS`). Nic se z ní nekopíruje ani nemění.

`npm run build` vytvoří statickou verzi v `dist/` včetně `lib-index.json`. Pro nasazení
na web je k ní potřeba nahrát obsah složky `assets` jako `dist/lib/`.
`npm run preview` spustí sestavenou verzi i s knihovnou.

## Ovládání

| Akce | Jak |
| --- | --- |
| Přidat příkaz do programu | přetáhnout ze **Základních prvků** do okna uprostřed |
| Nová proměnná | přetáhnout typ (číslo, příznak, text, předmět, plocha…) nebo soubor z **Knihovny** do **Společných** nebo **Místních** proměnných |
| Použít proměnnou | přetáhnout ze Společných/Místních proměnných do programu (s potomkem = přiřazení, jinak čtení) |
| Smazat | klávesa Delete, nebo přetáhnout do **Základních prvků, koše** |
| Přejmenovat, zadat číslo nebo text konstanty | dvojklik na název nebo F2 |
| Barva | dvojklik na prvek „barva“ |
| Kopie místo přesunu | držet Ctrl při puštění |
| Spustit / ukončit | F5 / Esc (program, který čte klávesnici, ukončí křížek okna) |
| Uložit / otevřít | tlačítka v horní liště (soubor `.petr.json`); průběžně se program ukládá do prohlížeče |

Pravidla, co kam lze pustit, jsou převzatá z Petra (masky `PR_COMMAND`, `PR_EXPRES`, … a `PR_ONE`),
takže se strom chová stejně jako v originálu. Povinné části prvků (např. „platí-li, že“ / „potom proveď“
u podmínky, parametry kreslení) se vytvoří automaticky a nejdou smazat.

V `examples/` jsou dva ukázkové programy, otevřete je tlačítkem **Otevřít…**.

### Horní lišta

Tlačítka (obrázky z původního Petra) zleva: Spustit, Otevřít, Uložit | Zpět, Vpřed, Vyjmout, Kopírovat, Vložit, Smazat, Vybrat vše (rozbalí všechny větve aktivního okna) | Zvětšit, Zmenšit (zvětšení aktivního okna), Předešlá a Následující editace | Zamknout, Vypnout, Popis, Implicitní popis, Ikona (úprava ikony prvku uprostřed), Implicitní ikona | Deklarace, Předešlé a Další použití | Hledání textu, Zpětně text, Další text, pole hledaného textu | Sbalit vše, Rozbalit vše (všechny větve stromu v aktivní sekci: proměnné, program, struktury i knihovna).
Klávesy: F5, Ctrl+O, Ctrl+S, Ctrl+Z, Ctrl+Y, Ctrl+X/C/V, Delete, Ctrl+A, Alt+←/→, F2, Ctrl+F, F3, Shift+F3.

### Editory a pomůcky (etapa 2)

- Více prvků vyberete s Ctrl/Shift (Ctrl+A vše), pravé tlačítko otevře nabídku akcí, F1 nápověda k prvku.
- F5 program nejdřív zkontroluje (chybějící hodnoty „=“ apod.).
- Editor obrázků má nástroje jako Petr (tvary, výběr bloku, otočení…), plocha umí přepínače a číselné hodnoty políček, sprajt lze upravovat po fázích.
- Nápovědu vygenerujete znovu příkazem `npm run gen:help` (ze zdrojáků Petra).

### Běh programu a ladění (etapa 3)

- Seznamy, další sprajty, operace s plochou a obrázky, bloky textu, světový/místní čas.
- F9 nastaví zarážku na vybraný příkaz, F8 spustí krokování. Při zastavení je příkaz žlutě zvýrazněný
  a vedle okna programu jsou hodnoty proměnných. F5 pokračuje, F8 krok, Shift+F8 krok přes, Ctrl+F8 ven z funkce.

### Soubory, import a export (etapa 5)

- **Otevřít…** přijme i původní program Petra (`.exe`) a převede ho. Zvuky, obrázky a sprajty zůstanou v programu.
- Programy pracující se soubory používají virtuální disk v prohlížeči (IndexedDB). Když soubor chybí, program si ho jednou vyžádá.
- **Exportovat hru** uloží program jako jeden soubor HTML s celou knihovnou uvnitř. Otevře se v libovolném prohlížeči i bez internetu.

### Hromadný převod programů (etapa 9)

`npm run convert -- <složka s programy> [výstupní složka]` převede všechny programy Petra (`.exe`) ve složce i podsložkách do formátu `.petr.json` (se stejnou strukturou složek; názvy složek i souborů malými písmeny a bez diakritiky, např. `Hry/Čáp.exe` → `hry/cap.petr.json`).
Bez zadání výstupu se výsledky uloží do sousední složky `<složka>-web`. Originály se nemění, soubory, které nejsou programem Petra, se přeskočí.
Datové soubory her (např. `.DAT`) se nepřevádějí, program si je vyžádá při prvním spuštění. Nástroj je ve `scripts/convert.ts` (staví se do `tools/convert.mjs`).
Do každé výstupní složky zapíše `aliases.ini` s českými (a dalšími) názvy programů a složek z původních `ALIASES.INI`, např. `3dgraph=3D grafika`, `autodrom.petr.json=Autodrom`. Program bez přezdívky dostane původní jméno souboru.

### Otevřít program (prohlížeč programů)

Tlačítko **Otevřít program** v horní liště ukáže složku `programs-web` jako mřížku ikon jako v Petrovi: složky a programy s ikonou a českým názvem z `aliases.ini`. Dvojklik (nebo Enter) otevře složku nebo program, Backspace a **Nahoru** vede o složku výš, Esc zavře. Poslední složka se pamatuje.
Seznam a soubory dodává vývojový server (`/programs-list`, `/programs/…`), jinou složku lze zadat proměnnou `PETR_PROGRAMS`.

### Zvuk a hudba (etapa 4)

- Zvuky WAV (i komprimované ADPCM) se přehrávají s hlasitostí, vyvážením, rychlostí a opakováním. Fungují i úpravy zvuku a tónový generátor.
- Hudbu MIDI hraje vestavěný jednoduchý syntezátor, takže zní jinak než ve Windows, ale funguje i offline. Náhled je v detailu proměnné hudba.
- Joystick funguje přes herní ovladač připojený k počítači (Gamepad API).

### Okna a ovládací prvky (etapa 8)

- Prvky skupiny „okna“ fungují jako v Petrovi: tlačítka, zaškrtávací a 3-stavové boxy, přepínače, rámečky, texty, ikony, obrázky, editační řádky a pole, seznamy, rozbalovací seznamy, jezdce, posuvníky, indikátor průběhu, záložky a tabulky.
- Prvky mají stejná čísla jako v Petrovi (0 = hlavní okno) a stejné souřadnice (1 = 32 bodů, Y od spodního okraje). Program může měnit velikost hlavního okna, rámeček a titulek.
- Nová okna (vytvoření okna) jsou plovoucí okna nad oknem programu; dají se přesouvat za titulek a do zavření blokují rodičovské okno.
- Enter stiskne implicitní tlačítko, Esc tlačítko nastavené prvkem „tlačítko pro klávesu Esc“; jinak Esc ukončí program, pokud program nečte klávesnici (pak Esc patří programu, jako v Petrovi). Alt+Enter přepne celou obrazovku. Když program zakáže zavření okna, první klik na křížek jen pošle požadavek programu, druhý do 3 s (nebo když program požadavek nepřevzal) program ukončí. Skončí-li program na požadavek, okno se zavře.
- Dialogy pro zadání textu, otevření a uložení souboru (výběr z virtuálního disku, u otevření i nahrání z počítače) a výběr barvy.

### 3D grafika (etapa 6)

- Prvky skupiny „3D grafika“ fungují jako v Petrovi s Direct3D 8: objekty (od krychle po terén a soubory `.X`), kamera, světla, materiály, textury a jejich stupně, průhlednost, mlha, 2D obrázky a čočkové odlesky.
- Kreslí se přes WebGL2 do okna 3D nad grafikou programu. Prohlížeč musí WebGL2 podporovat (všechny současné ano).
- Paměťové bloky, konfigurační soubory INI a obrázky či textury ze souborů pracují s virtuálním diskem.
- Hry ze složky 3DGRAPH si při prvním spuštění vyžádají svůj datový soubor `.DAT` (vybere se z počítače a zůstane uložený v prohlížeči).
- Stíny objektů (dosah stínu) se kreslí jako v Petrovi: stínové těleso do stencil bufferu a ztmavení na polovinu (`src/runtime/d3dshadow.ts`). Mixer nemá skutečné zařízení. Síťová hra viz etapa 7.

### Komunikace (etapa 7)

- **Síťová hra** (prvky DirectPlay: spojení, hry, hráči, parametry hry, pakety) funguje mezi okny prohlížeče
  a mezi počítači v síti. Okna jednoho prohlížeče se domluví sama (BroadcastChannel), ostatní počítače přes
  vývojový server: na počítači s projektem spustit `npm run dev -- --host` a na druhém počítači otevřít
  adresu, kterou Vite vypíše (`http://192.168.x.y:5173`). Server zprávy jen přeposílá, hru řídí hostitel
  (kdo ji založil); když odejde, převezme ji další hráč jako v DirectPlay.
- Seznam spojení obsahuje jediné spojení „Internet TCP/IP Connection For DirectPlay“ (program si ho vybere
  i podle „TCP“). Hry se rozlišují podle jména programu, „IP adresa tohoto počítače“ je adresa, pod kterou
  počítač vidí server (na stejném počítači 127.0.0.1).
- **UDP pakety** (text i datový blok) se posílají stejnou cestou: na adresu jiného počítače, na 127.0.0.1
  (okna na stejném počítači) nebo všem (255.255.255.255, adresa končící .255). Výchozí porty i velikost
  bufferu jsou jako v Petrovi (5000, 512 bajtů). Skutečný UDP do jiných zařízení prohlížeč posílat neumí.
- **Komunikační porty COM** jdou přes Web Serial API (Chrome a Edge, na `localhost` nebo https). Při prvním
  otevření portu se program zeptá, který sériový port počítače mu má prohlížeč přiřadit; výběr si pamatuje.
  „Pokračovat bez portů“ = program dostane -1 jako ve Windows bez portu a už se neptá. Změna rychlosti,
  počtu bitů, parity nebo stopbitů port znovu otevře (Web Serial jinak neumí), 5 a 6 bitů prohlížeč nemá
  (použije se 7), parita mark/space se nahradí žádnou. Signály CTS/RTS a DSR/DTR fungují, ale přesné
  časování po milisekundách (např. PICDEV a jeho programátor) prohlížeč nezaručí.
- Exportovaná hra (jeden soubor HTML) komunikuje jen mezi okny stejného prohlížeče.

### Registry, předměty a sprajty v souborech (etapa 10)

- **Registry Windows** (skupina klíčů, klíč, položka, text a číslo) se ukládají v prohlížeči (localStorage)
  a vydrží i po zavření okna. Výchozí klíč je jako v Petrovi `Software\<Jméno programu>`, položka `Config`.
  Zápis bez hodnoty položku zruší, čtení nastavené položky vrátí zadanou výchozí hodnotu, když položka chybí.
- **Předmět (ICO)** a **sprajt (SPR)** jdou číst a zapisovat v souborech virtuálního disku od aktuální pozice,
  stejně jako obrázky. Předmět se ukládá jako ikona 32 × 32 s 256 barvami Petra, sprajt ve formátu SPR,
  který načte i původní Petr. Načtený sprajt se přiřazením převezme do proměnné sprajtu (poloha zůstane).
- **Přezdívka souboru** (ALIAS) čte a zapisuje `ALIASES.INI` ve složce souboru (sekce `[LANGID 5]` = čeština,
  při čtení i další jazyky). **Znaková sada** si pamatuje nastavené číslo, texty jsou v Unicode.
- Konfigurační soubory INI: zápis textu nebo čísla bez hodnoty parametr zruší (jako v Petrovi).

## Co funguje (fáze 1 – grafika a řídicí struktury)

- **Okna**: Společné proměnné a funkce (výchozí program jako v originálu: hlavní funkce, plocha,
  prázdné políčko, Petřík, Lucka – nedají se smazat a program jde hned spustit), Místní proměnné
  (vstupní/výstupní), Základní prvky s košem a Knihovna proměnných a funkcí s obsahem složky `assets`
  (české názvy z `ALIASES.INI`).
- **Editory detailu**: funkce (strom programu), číslo, příznak, text, předmět (editor ikony 32×32
  s paletou Petra), plocha (přetahování předmětů na políčka, změna velikosti), sprajt (náhled fází
  a směrů), obrázek, zvuk WAV.
- **Formáty**: ICO, BMP, JPG, NUM, LOG, TXT (Windows-1250) a vlastní formáty Petra **SPR**
  (sprajty včetně komprese) a **MAP** (plochy s ikonami).
- **Interpret**: Petřík a Lucka (krok, vlevo, vpravo, vzad, viditelnost, pozice, směr, předmět před
  a pod nimi, hodnoty a přepínače políček), řízení programu (podmínka, cykly, přerušení, větvení,
  čekání, skupina, konec funkce, komentář, volání vlastních funkcí s parametry a výstupem), výpočty
  (konstanty, operace, funkce, porovnání, logika, bitové operace, úhly), texty, kreslení (bod, čára,
  obdélník, kruh, kružnice, koule, trojúhelník, výplň, výpis textu, barvy, obrázky), plocha,
  klávesnice, myš, nadpis a stavový řádek, datum a čas, konzola, přehrání zvuku.
- **Okno programu** kreslí three.js: plocha a grafika jsou jedna textura (jako v Petrovi), sprajty
  jsou samostatné objekty s animací fází. 3D grafika má vlastní plátno WebGL2 nad nimi.

Prvky, které webová verze zatím neumí, jsou v Základních prvcích **šedé** a nejdou přetáhnout
(dnes už jen komunikace, DLL a několik drobností).

## Konzola ve webové aplikaci

Konzola dává smysl i v prohlížeči, jen jinak než v původní konzolové aplikaci Windows:
výstup a vstup konzoly se zobrazí jako textový panel pod oknem běžícího programu
(`výstup textu na konzolu`, `chybový výstup`, `vstup textu z konzoly` s řádkem pro zápis).
Panel se objeví sám při prvním použití konzoly nebo prvkem „režim konzoly“.
Dál se dá rozšířit na samostatnou „terminálovou“ aplikaci bez plochy (režim konzoly) a na
parametry programu z URL (`?param=…` → „parametry programu“).

## Struktura

```
src/
  app.ts               hlavní okno, stromy, pravidla přetahování, detail
  progbrowser.ts       okno Otevřít program (mřížka složek a programů)
  tree.ts              stromový pohled (rozbalování, výběr, přetahování, přejmenování)
  model.ts             datový model programu, výchozí program, uložení
  elements.ts          definice prvků Petra a atlas ikon
  lib.ts               knihovna (assets) – index, načítání souborů
  keys.ts              kódy kláves Petra
  formats/peter.ts     dekodér SPR a MAP
  formats/petexe.ts    import původních programů (.exe)
  export/pack.ts       export samostatné hry do HTML
  player.ts            přehrávač pro exportovanou hru (vite.player.config.ts)
  editors/             editor předmětu a plochy
  runtime/             interpret, okno programu (three.js), spouštění
  data/                vygenerovaná data prvků a paleta
  runtime/vfs.ts       virtuální disk pro soubory (IndexedDB)
  runtime/audio.ts     zvuk: přehrávání, konverze, WAV a ADPCM
  runtime/midi.ts      hudba: rozbor MIDI a syntezátor
  runtime/winui.ts     okna a ovládací prvky Windows
  runtime/net.ts       síť: přenos mezi okny a počítači, náhrada DirectPlay, UDP
  runtime/serial.ts    porty COM přes Web Serial
  runtime/netcmd.ts    prvky komunikace (GAME_*, PLAYER_*, CONNECT_*, UDP_*, COM_*)
  runtime/misccmd.ts   registry, znaková sada, přezdívky, předměty a sprajty v souborech
  formats/ico.ts       čtení a zápis ikon ICO
public/peter-icons.png atlas ikon všech 1043 prvků
scripts/gen-elements.py generátor dat ze zdrojáků Petra
```

Data prvků (české názvy, ikony, strom Základních prvků, pravidla přetahování, výchozí hodnoty
parametrů) jsou vygenerovaná ze zveřejněných zdrojáků Petra 2.50
(<https://github.com/Panda381/Peter>, licence Unlicense) skriptem `scripts/gen-elements.py`.
