# Petr ve webu – další etapy

Stav k 13. 12. 2026 a návrh, jak pokračovat. Každá etapa je samostatně použitelná a dá se odevzdat zvlášť.
Zdroj pravdy pro chování prvků: zdrojáky Petra 2.50 (github.com/Panda381/Peter, složka `Loader/` = běh programu, `Prog*.cpp` / `BufProg.cpp` = editor).

## Hotovo (fáze 1)

- Rozvržení jako v originálu: Společné / Místní proměnné, okno programu uprostřed, Základní prvky + koš, Knihovna.
- Stromy: přetahování s pravidly z Petra (masky PR_*), čáry, rozbalování, zvýraznění aktivního okna, stavová ikona „=“ (chybí hodnota).
- Horní lišta: Spustit, Otevřít, Uložit, Zpět/Vpřed, schránka, Smazat, Vybrat vše (rozbalí větve), Zvětšit/Zmenšit, historie editace, Zamknout, Vypnout, Popis, Ikona (+ implicitní), Deklarace, použití, hledání.
- Editory: číslo, příznak, text, předmět (ikona 32×32 s paletou), plocha, náhled sprajtu, obrázek, zvuk (WAV).
- Interpret: Petřík a Lucka, řízení programu, výpočty, texty, 2D grafika, klávesnice, myš, konzola, datum a čas, uživatelské funkce s parametry.
- Formáty: čtení SPR a MAP z knihovny, uložení programu do `.petr.json` + automatické ukládání do prohlížeče.

## Etapa 2 – dotažení editoru (hotovo 9. 12. 2026)

- Výběr více prvků (Ctrl/Shift+klik, Ctrl+A); schránka, mazání, Zamknout a Vypnout pro celý výběr; Zpět vrací hromadnou akci jedním krokem.
- Kontrola programu před spuštěním (F5): seznam prvků s chybějící hodnotou „=“, neplatných odkazů a nepodporovaných prvků, klik skočí na prvek, lze „Přesto spustit“.
- Editor obrázků (předmět, ikona prvku, fáze sprajtu): pero, čára, obdélník, kruh, elipsa (i vyplněné), sprej, výplň, kapátko, šířka 1–5, výběr bloku s přesunem/kopií, převrácení a otočení, rastr. Ikony nástrojů z Petra.
- Editor plochy: přepínače 1–5 a číselné hodnoty 1–3 políček (zobrazení jako v Petrovi), výplň oblasti předmětem, rastr.
- Editor sprajtu: rozměry, fáze v klidu / pohybu, směry, prodleva, fází na políčko, hladina, úprava každé fáze, náhled pohybu. Upravený sprajt se uloží do programu a použije při běhu.
- Kontextové menu (pravé tlačítko) s akcemi lišty.
- Nápověda F1 / „?“ – originální texty nápovědy Petra k vybranému prvku (převod `scripts/gen-help.py` → `public/peter-help.json`), odkazy mezi tématy.

Zbývá z editoru (menší): přetahování více prvků najednou myší, text v editoru obrázků, editor obrázku (velkého) se stejnými nástroji.

## Etapa 3 – rozšíření běhu programu (hotovo 9. 12. 2026)

- **Seznamy**: seznam s počtem položek, indexem a automatickým posunem indexu; proměnné v seznamu jsou pole (i sprajty).
- **Sprajty** kromě Petříka a Lucky: pozice, směr, viditelnost, pohyb, fáze, stav, posun všech sprajtů, okno (výřez) sprajtů, porovnání; animace v klidu.
- **Plocha**: nová plocha, kopie výřezu plochy, porovnání ploch, okraj, celá obrazovka.
- **Obrázky**: výřez z okna (obrázek i předmět), plocha/předmět jako obrázek, převrácení, otočení, zvětšení, maska, záměna barev, šířka pole pro text, porovnání, tisk.
- **Texty a čas**: blok textu (řádek/pozice začátku a konce), převod na světový a místní čas; úhly 0–315° už fungovaly.
- **Ladění**: F9 zarážka na příkazu (červená tečka), F8 krokování od začátku, při zastavení se okno programu odsune doprava, právě prováděný příkaz je žlutě zvýrazněný a panel ukazuje hodnoty proměnných.
  Pokračovat F5, Krok F8, Krok přes Shift+F8, Ven z funkce Ctrl+F8, tlačítko Pozastavit. Zarážky platí jen do zavření stránky.

Zbývá: TRANSPARENT (průhlednost obrázku) zatím nic nedělá, kolize sprajtů jsou jen přes pozice.

## Etapa 4 – zvuk a hudba (hotovo 10. 12. 2026)

1. **Zvuk** přes Web Audio (`src/runtime/audio.ts`) se stejnými pravidly jako Petr: hlasitost, stereo vyvážení, rychlost, počet opakování, přerušení, rozlišovací kód, test, pauza a pozice posledního zvuku.
2. **Úpravy zvuku**: konverze 8/16 bitů, mono/stereo, 11/22/44 kHz, sloučení, změna rychlosti (i pozpátku), tónový generátor, zjištění bitů, kmitočtu, sterea a délky. Výpočty odpovídají `BufSnd.cpp`.
3. **Formáty**: WAV PCM, Microsoft ADPCM a IMA ADPCM (vlastní dekodér, ověřený proti ffmpeg), ostatní (MP3) dekóduje prohlížeč. Zvuk jde číst ze souboru i do něj zapisovat.
4. **Hudba MIDI** (`src/runtime/midi.ts`): vlastní rozbor MID/RMI a jednoduchý syntezátor bez zvukových bank, takže funguje i v exportované hře bez internetu. Přehrát, opakovat, zastavit, pauza, pozice, délka. V detailu hudby je tlačítko Přehrát.
5. Audio CD v prohlížeči není: test CD vrací „ne“ a příkazy nic nedělají. Směšovač (MIX) není.

Navíc: joystick přes Gamepad API, přesný čas, časy souborů a oprava parametrů funkcí v převzatých programech
(Petr je předává jako odkaz na proměnnou volané funkce, ne podle pořadí).

Možné vylepšení: věrnější nástroje MIDI pomocí SoundFontu (větší soubory, ale zvuk jako ve Windows).

## Etapa 5 – soubory a import originálních programů (hotovo 9. 12. 2026)

1. **Import původních programů Petra (.exe)**: tlačítko Otevřít přijme i `.exe`. Načte program, ikony, plochy, sprajty, texty (čeština, jinak angličtina), zvuky, hudbu a obrázky.
2. **Soubory v prohlížeči**: virtuální disk v IndexedDB. Fungují čtení a zápis čísel, textů a příznaků, velikost, posun, kopírování, mazání a seznam souborů. Chybějící soubor si program jednou vyžádá od uživatele. Funguje i dialog (MessageBox) a vlastní kurzor myši.
3. **Export**: tlačítko „Exportovat hru“ uloží program jako jeden soubor HTML. Vše z knihovny je v něm vložené a otevře se offline v libovolném prohlížeči.

Rozbor 137 ukázkových programů z `programs/`: po etapě 5 šlo spustit celých 74, po etapě 4 už 106 ze 136
(jeden soubor je jen zavaděč bez programu), po etapě 8 127 ze 136.

## Etapa 6 – 3D grafika (hotovo 12. 12. 2026)

1. **Scéna** (`src/runtime/d3d.ts`): převod `BufD3D.cpp` – rámy s hierarchií (scéna 0, kamera 1, světlo 2), měřítko, rotace v 6 pořadích, posun, klonování se sdílenou geometrií, mazání, připojování, úroveň detailů (LOD), morfování.
   Objekty: stěna, trojúhelník, krychle, kruh, koule, polokoule, torus, válec, kužel, komolý kužel, rotační objekt z textu, terén z obrázku i z plochy (s úrovní terénu), 2D objekt, statický 2D objekt, 2D obrázek, čočkový odlesk, objekty ze souborů DirectX `.X` (textové i binární, `src/runtime/d3dx.ts`) a z paměťových bloků.
2. **Vykreslování** (`src/runtime/d3dgl.ts`): vlastní WebGL2 napodobující pevný řetězec Direct3D 8, jak ho používá `D3DX8.CPP` – projekce jako `AktProjMatrix`, osvětlení po vrcholech (bodové, kuželové, směrové světlo, útlum, odlesky), materiály a dědění od rodiče, barvy vrcholů, plynulé i ploché stínování, drátový model, 4 stupně textur se všemi operacemi, adresování a filtry, průhlednost (všechny kombinace zdroje a cíle), alfa test, hloubkový test a zápis, 16 renderovacích skupin s tříděním, mlha (lineární, exponenciální, kvadratická, s korekcí vzdálenosti), pozadí barvou i texturou.
3. **Okno 3D** leží nad 2D grafikou podle zadané polohy a velikosti (`RecalcD3D`); kreslí se při čekání, čekání na klávesu a u dialogů. Při čekání 0 se čeká na další snímek obrazovky. Uplynulý čas a rychlost renderování se počítají jako v Petrovi.
4. **Paměťové bloky** (MEMORY_*): vlastní paměť s číselnými adresami jako ukazatele, čtení a zápis všech typů, kopie, porovnání, načtení ze souboru a uložení do souboru, 3D objekt z bloků a bloky z 3D objektu.
5. **Další prvky**: textura ze souboru (BMP, JPEG na aktuálním offsetu), obrázek ze souboru (čtení, zápis jako BMP), konfigurační soubory INI na virtuálním disku, směšovací zařízení a síťová hra bez skutečného zařízení (hra jde hrát jen na jednom počítači).
6. Opraveno: číselné konstanty v šestnáctkovém (`$10000`) a dvojkovém (`%101`) zápisu; test existence souboru si chybějící datový soubor vyžádá od uživatele.

Neumí se: vyhledání objektu (v Petrovi také není), uložení objektu do souboru, volba ovladače a videomódu (prohlížeč volí sám).
Po etapě 6 má všechny prvky podporované 135 ze 136 ukázkových programů (chybí jen sériový port v PICDEV).
Všech 8 programů ve složce 3DGRAPH běží včetně her Třináct duchů, Bechtor a Turbo Cars (datový soubor `.DAT` si vyžádají při prvním spuštění).

## Etapa 7 – komunikace (hotovo 13. 12. 2026)

1. **Přenos** (`src/runtime/net.ts`): okna jednoho prohlížeče přes BroadcastChannel, počítače v síti přes vývojový server (plugin `petr-net` ve `vite.config.ts` přeposílá zprávy websocketem HMR a každému oknu sdělí jeho IP adresu). Zprávy se nezdvojí (id zprávy), odpojení okna server ohlásí ostatním.
2. **Síťová hra** místo DirectPlay: spojení „Internet TCP/IP Connection For DirectPlay“, hry stejného programu (podle jména programu), hostitel hru ohlašuje každých 0,5 s a obsluhuje připojení a hráče (nejnižší volné číslo hráče, jedinečná jména jako `SetNumObj`), parametry hry (8 slov: číslo + 0x4000, bit 15 = přepínač) mění jen hostitel, pakety se záhlavím odesílatele jako v Petrovi (vlastní se ignorují, číslo hráče mimo seznam = všem). Hostitel při odchodu předá hru dalšímu, když zmizí bez rozloučení, převezme ji první zbývající okno po 3 s.
3. **UDP** na stejném přenosu: adresy podle IP okna (127.0.0.1 = stejný počítač, 255.255.255.255 a *.255 = všem), porty, velikost bufferu, přijatá adresa a port, text i datový blok přes paměťové bloky.
4. **Porty COM** přes Web Serial (`src/runtime/serial.ts`): výběr portu v dialogu uvnitř okna programu (zapamatuje se podle USB výrobce a výrobku), příjem do bufferu na pozadí, rychlost, bity, parita, stopbity (znovuotevření portu), CTS/RTS, DSR/DTR.
5. Skupiny palety bez vlastní obsluhy (soubory, komunikace, rozšíření řízení, tlačítka) už nejsou šedé.

Ověřeno: Turbo Cars ve dvou oknech (různé profily prohlížeče, tedy přes server): založení a připojení ke hře, společný závod, po zavření okna hostitele hlášení „Spojení s hostitelským počítačem bylo přerušeno“. PICDEV se na port zeptá jednou a bez portu ohlásí nenalezenou jednotku. Testy UDP, parametrů hry a portu COM (s napodobeným sériovým portem) prošly.
Ukázky: podporováno všech 136 ukázkových programů.

## Etapa 8 – okna a ovládací prvky Windows (hotovo 10. 12. 2026)

1. **Prvky okna** (`src/runtime/winui.ts`): tabulka prvků s čísly jako v Petrovi, výchozí velikosti a umístění podle `WindowItemNew`, souřadnice v políčkách od spodního okraje rodiče.
   Všechny typy: tlačítko (i implicitní, ikonové, přepínací), zaškrtávací a 3-stavový box, přepínač (skupiny), rámeček, text (vlevo, na střed, vpravo), ikona, obrázek, editační řádek, editační pole, RichEdit (RTF jen jako prostý text), seznam, seznam s editací, rozbalovací seznam (i s editací), indikátor, jezdce, posuvníky, záložky, tabulka.
2. **Okna**: hlavní okno v dialogovém režimu (barva tlačítek místo grafiky, nebo grafické pozadí), změna velikosti, rámeček a titulek; nová okna jako modální plovoucí okna.
3. **Události**: stisk tlačítka nebo změna prvku (i u rodičovského okna), vstupní zaměření, Enter = implicitní tlačítko, Esc = tlačítko pro Esc, požadavek zavření okna.
4. **Písmo prvku**: tučné, šikmé, podtržené, přeškrtnuté, s patičkami, pevná rozteč, výška, šířka, barva písma a pozadí.
5. **Dialogy**: zadání textu, otevření a uložení souboru (virtuální disk + nahrání z počítače), hledání, barva. Dále parametry programu, stav Num/Caps/Scroll Lock a Insert, atributy souborů, test myši v prvku.
6. Opraveno: znak z kódu a kód znaku používají kódování Windows-1250 jako Petr (např. 154 = „š“).

Po etapě 8 má všechny prvky podporované 127 ze 136 ukázkových programů a všech 127 se spustí bez chyby.
Zbývá jen 3D (8 programů, jeden z nich i síťová hra) a sériový port (PICDEV).
Rozdíly proti Windows: okno nejde maximalizovat jinak než na celou obrazovku ani minimalizovat; vzhled prvků je napodobený v HTML.

## Etapa 9 – ladění a stíny (hotovo 13. 12. 2026)

1. **Stíny ve 3D** (`src/runtime/d3dshadow.ts`) podle `D3DF_RendShadow`: obrys objektu z hran mezi osvícenými a neosvícenými ploškami, kužel do bodu dopadu stínu (směr ke světlu 0 × dosah stínu, potomci od rodiče), přední strany +1 a zadní −1 do stencil bufferu, pak ztmavení míst ve stínu na polovinu. Kreslí se po skupině 7, před průhlednými objekty.
2. **Hromadný převod** `npm run convert -- <složka> [výstup]`: všechny `.exe` programy Petra ve složce → `.petr.json`, názvy složek a souborů malými písmeny bez diakritiky.
3. **Opravy z hraní**: zavírání okna křížkem (i nad dialogem, program končící na požadavek zavře okno), program s okenními prvky nebo 3D po skončení zavře okno, Esc po skončení, Alt+Enter = celá obrazovka, program se neptá na vlastní konfiguraci (.cfg, .ini, .sav). Esc patří programu, který čte klávesnici (herní menu), takový program se ukončí křížkem. Nadpis v dialozích zadání textu a souboru (uložení a načtení hry).
4. **Prošlé hry**: Třináct duchů (úvod, menu, hra, menu Esc, uložení pozice), Bechtor (obchod, mise), Turbo Cars (závod), Penguins (high detail se stíny), Point 236 (hra, menu). Výkon: JavaScript zabere jen pár procent času snímku, zbytek je vykreslení na grafické kartě.

## Etapa 10 – registry a soubory předmětů a sprajtů (hotovo 13. 12. 2026)

1. **Registry** (`src/runtime/misccmd.ts`): REG_KEY, REG_SUBKEY, REG_VALUE, REG_STRING, REG_NUM nad úložištěm prohlížeče (localStorage `petr-registry`), klíče a položky bez rozlišení velikosti písmen jako ve Windows. Výchozí klíč `Software\<Jméno programu>`, položka `Config`; zápis bez hodnoty = zrušení položky, čtení s parametrem = výchozí hodnota.
2. **Předmět a sprajt v souboru** (FILE_ICON, FILE_SPRITE) podle `CIcon::LoadFile/SaveFile` a `CSprite::LoadFile/SaveFile`: ICO se vybírá 32 × 32 (jinak 16 × 16 zvětšená), 4/8/24/32 bitů s maskou; zápis jako 256barevná ikona s paletou Petra. SPR se čte komprimovaný i nekomprimovaný, zapisuje se nekomprimovaný (formát 0, Petr ho načte). Nový `src/formats/ico.ts`, `encodeSpr` a `sprLength` v `src/formats/peter.ts`.
3. **Přezdívka souboru** (ALIAS) přes `ALIASES.INI` ve složce souboru, **znaková sada** (CODEPAGE) jako uložené číslo.
4. Oprava: INI_STRING a INI_NUM bez hodnoty parametr zruší (dřív zapsaly prázdný text nebo 0).
5. **Otevřít program**: tlačítko v horní liště a okno s mřížkou složek a programů (`src/progbrowser.ts`) s ikonami a českými názvy; seznam dodává plugin `petrPrograms` ve `vite.config.ts`. Převod `npm run convert` zapisuje do každé složky `aliases.ini` s názvy z původních `ALIASES.INI`.

Neimplementované zůstávají jen knihovny DLL (volání funkcí Windows z prohlížeče nejde).

## Průběžně

- Testy: automatické testy interpretu na vzorových programech (`examples/`) a snímky obrazovky UI.
- Vzorové programy: přidávat ke každé etapě aspoň jeden.
- Konzola: zatím jako textový panel pod oknem běžícího programu – čeká na potvrzení, zda takto vyhovuje.

## Zbývající prvky

Webová verze neumí jen knihovny DLL (načtení, import a volání funkcí). Žádná z ukázek ani z převedených programů je nepoužívá.

## Doporučené pořadí

Všechny etapy jsou hotové. Dál podle zájmu: síťová hra bez vývojového serveru (samostatný malý relay server
nebo WebRTC pro exportované hry), případně náhrada nejčastějších funkcí DLL (např. zvuk nebo čas z Windows API).
