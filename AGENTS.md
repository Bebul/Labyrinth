# Labyrint · Jan a Jakub Šimkovi, 1990

Hráč prochází pevným bludištěm, sbírá zelené body a utíká dvěma druhům pronásledovatelů. Srdce ho na omezenou dobu promění a obrátí účinek střetu. Ve dvou hráčích se hraje současně na jedné mapě, každý má vlastní výřez, body, energii a životy. Hra průběžně doplňuje bludiště podle skóre. Titulní obrazovka v dodaném `LABYR98.Z80` říká „HRA LABYRINT“ a „ROK 1990“.

## Práce v projektu

Pracuj v sandboxu. Pro Git v tomto checkoutu používej `git -c safe.directory=C:/dev/Labyrinth …`. Port používá JavaScript a Canvas 2D. Referencí pro rozhodnutí o pravidlech je tato konkrétní kopie hry. Z projektu FredLoader přebíráme postup ověřování přes původní instrukce, obraz a sled vstupů. Labyrint má jiné formáty dat i herní smyčku.

- [Úplný adresovaný výpis RAM](analysis/labyrinth.skool), [hranice kódu a dat pro SkoolKit](analysis/labyrinth.ctl), [327 původních symbolů assembleru](analysis/symbols.tsv). Například `UDELEJ` patří doplnění mapy, `ZABIT` vyhodnocení kontaktu a `ASCII` atlasu. Některé hodnoty symbolů jsou konstanty nebo adresy operandů uvnitř instrukce.
- [Snapshot](analysis/LABYR98.Z80) má 39 674 bajtů a SHA-256 `2f9cc100b93162246fc2e2e2c7b0d7a46489b561186a329bb7d471867e5b7699`. Z80 v2, rozšířená hlavička 23 bajtů, model 0 (48K). V pořadí souboru jsou stránky 4, 5 a 8 o komprimovaných délkách 14 543, 13 070 a 11 997. Každá se rozbalí na 16 KiB, na adresy $8000, $C000 a $4000.
- SkoolKit 10.0 sestavil z textového výpisu všech 49 152 bajtů RAM se stejným SHA-256 `57e51fc08f0bfb41faaf389c74f8e135b4cb6fb3e6c019a4de18ab0927f734da` jako rozbalený snapshot. Shoda bajtů zahrnuje i obraz, stav a neherní data. Hranice instrukcí jsme určovali od vstupů, přímých větví, přerušení a dodatečně od cílů přepisovaných skoků.
- [Referenční běh](tools/reference.py) obnoví stav procesoru včetně ROM 48K (`d55daa439b673b0e3f5897f99ac37ecb45f974d1862b4dadb85dec34af99cb42`), odešle klávesu menu a zachytí oba startovní obrazy i [sólo trasu](analysis/route.json). Simulace používá 69 888 T-stavů na přerušení bez čekání sběrnice ULA. Hexadecimální čísla v této příručce mají předponu $.

Výpis a reference lze obnovit z kořene projektu se SkoolKitem 10.0. Pro nativní přesměrování použij PowerShell 7.4 nebo novější. Atlas vyžaduje navíc Pillow.

```powershell
sna2skool.py -H -I DefbSize=16 -c analysis/labyrinth.ctl analysis/LABYR98.Z80 > analysis/labyrinth.skool
skool2bin.py analysis/labyrinth.skool "$env:TEMP/labyrinth-ram.bin"
Get-FileHash "$env:TEMP/labyrinth-ram.bin"
python tools/reference.py
python tools/atlas.py
```

## Co se obnoví a jak hra začíná

Uložené PC je **$03D7 uvnitř zvukové smyčky ROM**, SP=$F9FA, I=$F8, přerušení v režimu IM 2. Na zásobníku leží $7279, návrat z tónu v titulní melodii. Pokračování se nakonec vrátí na $5F54 a do smyčky menu $5F30. Vstup od kazetového loaderu $5DD3 postupně žádá obraz 6912 bajtů na $4000, atlas $0900 na $7FB9 a mapu $42E5 na $9858. U obnoveného snapshotu jsou tyto bloky v RAM.

Menu $5E0D otevře obrazový kanál, vynuluje dvě energie, nastaví UDG, obnoví čtyři skupiny protivníků z předloh a zavolá doplnění mapy. Textové bloky od $5F6A obsahují řídicí kódy tisku a oddělovač $FF. $62CE je přerušovací rutina menu připojená přes slovo na $F8FF. Každé čtvrté volání mění atributy v pásech kolem nadpisu a rámečku. Hudbu vybírá hlavní smyčka. Solo při startu přepne na IM 1. Velká část herního kroku běží s přerušeními zakázanými.

| Volba | Chování originálu |
|---|---|
| 1 | $6564, jeden hráč. Startovní pole $B943, souřadnice (51,58), pět životů, nula bodů, směr $64 jako počáteční klid. |
| 2 | $6B7E, výběr jednoho ze čtyř způsobů ovládání dvojice, potom $6C17. Druhý začíná na $B947 v (55,58). Oba dostanou **255 životů** ($FF, původní konstanta DVAZIV). |
| R | $61DD, postupně pět kláves vlevo, vpravo, nahoru, dolů, návrat do menu. $6231 zapisuje sken do operandu příslušného CP a přepíše popisek na obrazovce. |
| J | $721A přepíše tři bajty na $6677 z volání ROM na skok $7236. Kempston, port $1F s aktivní jedničkou, přednost pravá, levá, nahoru, dolů. Redefinice vrátí volání ROM přes $720B. |
| S | $737D ukládá páskové bloky přes ROM $04C6, mezi nimi programový blok, atlas a svět. Při ukládání zvyšuje slovo VERZE na $73F9 a nuluje BODY. Jde o výstup na kazetu. |

Ve výchozí sólové klávesnici platí O/P/Q/A, R vrací do menu. ROM KEY-SCAN $028E předává sken v E. Tabulka na obrazovce pro dva je místy matoucí, rozhodují skutečné větve. V pořadí vlevo, vpravo, nahoru, dolů má volba 2 dvojice Z/X/Q/A a Enter/P/K/L, volba 3 Z/X/Q/A a M/Symbol Shift/U/J, volba 4 A/S/1/Q a L/Enter/9/O. U volby 1 aktivní kontext s příznakem HRAC=1 čte Kempston ($715E), druhý čte předefinované klávesy ($7142). HRAC=1 právě aktualizuje **pravé** okno. Návrat kontroluje $6BDF. Bit palby se ve hře nepoužívá.

## Uložení světa, původ souřadnic a dosažitelnost

`$9858–$DB3C` je jediný souvislý obraz **125 × 137 buněk po bajtu**. Řádky se mohou na výřezu zalamovat do sousedních dat při čtení za levý okraj. Počítej adresu stejnou aritmetikou jako Z80. Pro světové souřadnice entit je `adresa = $9CBE + 125*y + x`. Světové (0,0) je v uloženém obdélníku sloupec 1, řádek 9. Obvod bludiště v uložené mapě zaujímá sloupce 0 až 108 a řádky 8 až 128 včetně. Za obvodem i v uzavřených plochách uvnitř je dekorativní krajina poskládaná z dalších dlaždic. Kamera ji ukáže u stěn. Průchodovým testem ze sólového startu před prvním pohybem protivníků je dostupných 6563 buněk, z toho 6548 bodů, 14 srdcí a startovní značka hráče.

| ID | Význam při hře |
|---|---|
| $00 | Vybraná chodba, průchozí, při vstupu bez odměny. |
| $01–$0B | Pevné segmenty stěn. $01 je svislý, $02 vodorovný, $03 křížení, $04–$07 rohy a $08–$0B odbočky. |
| $0C | Zelený bod. Hráč ho vstupem přemění na svou značku a přičte 1. |
| $0D / $0E | Dvě značky protivníků se stejnou průchodností a různým pořadím volby osy. |
| $0F | Srdce. Nastaví energii přesně na 70, skóre samo nezvyšuje. |
| $10 / $11 | Posílený / obyčejný hráč. Oba hráči používají stejný pár obrázků. |
| $12–$FF | Zbytek atlasu. Mapa používá zejména $14–$FD pro okolní krajinu. Samotný test hráče propouští i vyšší ID, normální přístup z bludiště omezuje jeho obvod. |

`UDELEJ $674F` projde přesně 16 000 bajtů od $9C40 po $DABF včetně. Změní $00, $0D, $0E, $10 a $11 na body $0C. Pak zapíše $0F na $D18F, $C665, $C0E2, $B7B1, $B0D9, $AC77, $9F33, $9F95, $ACAF, $B117, $B7EB, $C148, $C683 a $D1CF. Rozložení chodeb i startovní pozice nepřátel jsou pevné. Pro restart v menu se zvlášť kopírují záznamy protivníků. Doplnění vyvolané skórem používá jen UDELEJ.

## Krok hry, pohyb a výřez

1. `KEY $6617` nastaví příznak prvního pokusu o pohyb. Porovná skóre s prahem a případně doplní svět. V sólo variantě pokračuje přímo, ve dvou připraví kontext jednoho hráče.
2. `SYCAK $67F9` vynuluje společný příznak přemístění, zpracuje deset záznamů typu $0E a pak deset typu $0D. Překreslí výřez, **pak** obnoví hráčovu značku v mapě. Rozdíl mezi právě zobrazenou dlaždicí a hodnotou uloženou po vykreslení může být vidět při překryvu.
3. $6645 a následující rutiny vypíšou skóre a životy prostřednictvím ROM. Je-li energie kladná, $653A ji sníží o jednu a vypíše novou hodnotu. Předchozí kontakty tedy ještě používaly hodnotu z počátku kroku.
4. $6677 v sólu a $6D96 ve dvojici čtou vstup. Krok vlevo/vpravo posune ukazatel o −1/+1, nahoru/dolů o −125/+125. `ST $64F6` zkoumá cílovou dlaždici, zapisuje novou polohu a při úspěchu vymaže předchozí pole na $00. Uspěje-li pohyb, upraví i znakové x/y, poslední směr a počátek výřezu. **Vstup se projeví v obrazu při příštím vykreslení.**
5. Chybí-li příkaz, $6694 opakuje poslední úspěšný směr (1 pravá, 2 levá, 3 nahoru, 4 dolů). Odbočení proti zdi spadne přes $66B4 ještě jednou do starého směru. Příznak na $66B3 brání opakovat neúspěšný náhradní pokus. V klidu se i nadále pohybují všichni pronásledovatelé.

Jednotkou pohybu je celá dlaždice 8 × 8 px. Hra používá překreslení okna po buňkách. První sólo okno začíná v mapě na $B4D5, v obrazovce na znakové (1,1) a má **19 × 19** buněk, 152 × 152 px. Hráč je na lokálních (9,9). Dvojice má dvě okna **13 × 13**, 104 × 104 px, na obrazovkových (0,0) a (19,0), středy (6,6), počátky mapových výřezů $B64F a $B653. $649F po každém řádku posune pracovní ukazatel TONY o 125. POZIC uchovává stabilní počátek. Počáteční souřadnice, meze smyček i umístění čísel si režimy zapisují přímo do operandů kódu. První dva nehybné sólové kroky měly v referenční simulaci po 308 372 T-stavech (přibližně 88 ms při 3,5 MHz). Zvuk a režim mění délku kroku.

## Postavy, obsazení polí a pronásledování

Aktivní kontext od $6DB3 má 16 významných bajtů. Na +0 je energie (word), +2 adresa hráče, +4 adresa posledního obsazeného pole, +6 skóre (word), +8 dvojice x,y, +10 životy (byte), +11 začátek okna, +13 pracovní začátek řádku a +15 směr. Slova používají little-endian. Během úspěšného přesunu se ukazatel na +4 nakonec sjednotí s +2. Práh další obnovy je samostatné slovo BODAX na $6DB1.

| Živá skupina | Počáteční předloha | Značka a první zkoušená osa |
|---|---|---|
| $6A5D ON | $6A8F ZON | $0E, svislá |
| $6AC1 ONI | $6AF3 ZONI | $0D, vodorovná |
| $6DF7 VON | $6E29 KON | $0E, svislá, při aktualizaci pravého hráče |
| $6E5B VONI | $6E8D KONI | $0D, vodorovná, při aktualizaci pravého hráče |

Každá skupina má **10 záznamů po 5 bajtech**. +0/+1 adresa buňky, +2 y, +3 x, +4 překrytá dlaždice. Předloha příslušného záznamu leží vždy přesně o 50 bajtů dál. První pronásledovatel vlevo začíná na $9CBE v (0,0), první jeho protějšek vpravo na $9D28 v (106,0). Záznam drží polohu, i když daná značka v mapě už patří někomu jinému.

- $6828 a $6862 nejprve zapíší svoji značku do současné buňky. Rozdíl souřadnice vůči aktivnímu hráči určí směr po preferované ose. Volné pole znamená jeden krok blíž. Při shodné souřadnici nebo zdi zkusí druhou osu a při neúspěchu zůstane stát. Výběr je deterministický. Nepřátelé se aktualizují v pořadí záznamů i mimo výřez.
- $68CF používá `DEC A; CP $0B` na bajtu cíle. Překážkou jsou ID 1 až 11. `SRAZKA $6927` navíc rozpozná původní $0D/$0E. Při střetu dvou nepřátel se pohybující záznam přesměruje. První přesměrování za průchod skupin jde na $BCB0, (53,65), následná na vlastní výchozí polohu z předlohy. Příznak $5DD1 se sdílí mezi oběma skupinami právě počítaného hráče.
- $68E7 obnoví na opouštěném poli uložený podklad a uloží nový do +4. Podklad starého typu $0D/$0E nahradí bodem. Zvlášť sleduj pořadí této obnovy a zápisu $0C v $6931. V běžném přesunu tak příšera nechá bod nebo srdce za sebou, pokud je pouze zakrývala. Překrytí již vybraných polí může dopadnout jinak.
- $6901 po zpracování záznamu volá kontakt a posune IX o pět. Neúspěšná změna polohy může vést ke kontaktu také. Pro překlad nejsou potřeba hledání cesty ani generátor náhodných čísel.

## Kolize, energie, smrt a pokračování

`ZABIT $695E` porovnává **dvojice souřadnic** v BC nejprve s aktivním hráčem ($6DBB), potom s pomocnou dvojicí druhého ($6DEA). Stěny se testují hodnotou dlaždice, kontakt postav shodou souřadnic. Není tu pixelová maska, pohyb mezi dlaždicemi ani zvláštní test dvou prošlých úseček. Sólový start uloží $FFFF na $6DCD, avšak druhé porovnání na $6967 sahá na $6DEA. Z uloženého menu zde přetrvá dvojice (93,43), kterou kód testuje i při hře jednoho hráče. Hráč může vstoupit do značky nepřítele. Následek určuje následující zpracování protivníků.

- Bez energie $6994 odebere **jeden život**. Zůstane-li život, zahraje se krátký tón, záznam protivníka se přemístí pravidlem $6931 a obnoví se značka **aktivního** hráče ($698C volá $6818), i když zásah utrpěl druhý hráč. $6990 vrací HL=$0005, takže závěrečný zápis značky nepřítele dopadne do ROM a jeho nová pozice se zobrazí až při další aktualizaci. Hráč zůstane na místě, se skórem i směrem. Další protivník může ublížit v tomtéž průchodu. Ochranná lhůta po zásahu tu není.
- Při kladné energii $6971/$69DD přičte za protivníka **jeden bod** přes $699F a provede stejné zvukové a poziční kroky. Test kontaktu čte dolní bajt energie, volba obrázku kontroluje celé slovo. Srdce nastaví 70 bez ohledu na předchozí hodnotu. Každý vlastní krok odpočte 1. Samotný bod, srdce ani chůze nevolají přehrávač.
- Poslední život v sólu vede přes $69B4 a $6A51 do $7085. Osm průchodů střídá barvy zvětšeného nápisu GAMEOVER s bitmapami znaků z ROM. První čtyři písmena jsou nahoře, další čtyři dole. Následuje prodleva, čekání na klávesu, závěrečné pípnutí a menu s vyhodnocením výsledku.
- Ve dvojici se střídají dva **půlkroky**. $6CAB/$6D26 přesouvají 16 bajtů mezi aktivním blokem a odloženými bloky $6DC5 a $6DD7. Pomocná oblast od $6DEA drží souřadnice, energii, skóre a životy protějšku pro zásahy mimo jeho vlastní půlkrok. Skupiny obou hráčů zasahují do společné mapy a mohou potkat i druhého hráče. $701B mění dvě šipky mezi okny podle porovnání bodů.
- Vyčerpání životů jednoho hráče nastaví jeho souřadnice na $FFFF a přepíše cíl jednoho z JP na $6D23/$6D93, aby se přeskočila jeho běžná aktualizace. Druhý pokračuje. Jakmile jsou vyřazené oba kontexty, $6A1E vybere vyšší ze dvou odložených slov BODY1 a BODY2 a předá jej společnému konci hry. Poslední změna v aktivním kontextu se ještě nemusela zkopírovat. Restart s dvojicí znovu nastaví oba skoky na $6642.
- Na začátku kroku $6617 porovná 16bitové skóre (ve dvou součet odložených BODY1 a BODY2) s prahem, který začíná na **6500**. Při dosažení nebo překročení $6ED0 přičte 2 k aktivním i pomocným životům a posune práh o dalších 6500. Doplňuje mapu a pokračuje. Souřadnice i záznamy protivníků zůstávají na místě. Přičítání životů probíhá v osmi bitech, takže $FF + 2 dává 1. Prah i skóre mají šestnáctibitové přetečení. Samostatnou poslední místnost nebo odchod bránou tato smyčka neřeší.

## Vykreslování, animace, panel a zvuk

Atlas `ASCII $7FB9–$88B8` má 256 záznamů. **Osm bajtů bitmapy shora dolů a jeden atribut**, bit 7 je levý pixel. $64CE vypočítá $7FB9 + 9 × ID. Pomocí ROM $0E9E vybere znakový řádek bitmapy, osm řádků tiskne zvýšením H a přes $0E88 uloží atribut. Pro Canvas platí atribut INK v bitech 0–2, PAPER 3–5, BRIGHT 6, FLASH 7. Bitmapový bajt displeje pro pixel (x,y) leží na $4000 + ((y & $C0) << 5) + ((y & 7) << 8) + ((y & $38) << 2) + (x >> 3), atribut na $5800 + 32 × (y >> 3) + (x >> 3).

Postavy jsou celé znaky. $11 má podobu člověka (atribut $57), $10 při energii kulatou siluetu ($7A), $0D otevřenou tlamu a $0E malou postavu (oba $50). Nemají směrové sady ani časovač chůze. Pohyb animuje výměna celých buněk a posun okna. Samostatnými efekty jsou barevné rámečky menu, sólo odpočet **3–2–1–0** ($65EE, zvětšené číslice z ROM) a koncový nápis. $67C8 kreslí jeden pixel předlohy do jedné atributové buňky. Odpočet mezi číslicemi obnovuje mapu.

`PRENES $6EF0` ukládá části původního obrazu pro panel. Sólo bitmapa 140 řádků × 9 bajtů na $7401, atributy 18 × 9 na $78F2. Dvojice má 41 × 32 bajtů na $7997 a 6 × 32 atributů na $7EBA. $700B maskuje první bajt části řádků. $6F31/$6F52 kopírují podklady zpět na displej. Panel ukazuje ENERGIE, ZIVOTU a BODU, čísla se tisknou jako desetinná přes $1A1B. Sólo používá spodní řádek 21, dvojice řádky 14–16 pod příslušnými okny.

| Událost | Zdroj a časování |
|---|---|
| Titulní melodie | $7253 posune ukazatel $7287 o čtyři bajty. Od $7289 je 60 tónů a pak nulový záznam na $7379. Dvě big-endian slova jsou prodleva HL a délka DE. První záznam má HL=630 a DE=165. Nulový horní bajt H vrací ukazatel na $7285. Řídicí smyčka zpracuje klávesy mezi tóny. |
| Potvrzení menu, redefinice, joystick | $6273/$722C volají ROM $03B6 s HL=$066A, DE=$0041. |
| Krátký herní tón | $69A5 volá ROM $03B5 s HL=$066A, DE=$0015. Při měření na sudém portu bylo 44 hran vzdálených o 6686 T-stavů, tedy 22 period při asi 261,74 Hz. Používají ho kontakt a konec hry, čtyřikrát každá číslice odpočtu a čtyřikrát každý barevný průchod GAMEOVER. |
| Výstup | Jednobitový reproduktor 48K ovládaný ROM, při přehrávání běží Z80 uvnitř tónové smyčky. Pro kontrolu zvuku sleduj změny bitu 4 zápisu na sudý port ULA a časy T. Kazetové pulzy ve volbě S patří k páskovému výstupu. |

## Rekordy, zbytky vývojového prostředí a kontrolní body

$5DA4 tiskne pět 16bitových výsledků od $5DC7 v obráceném pořadí na obrazovku. V uložené tabulce je vzestupně 100, 150, 500, 1500, 2089. $63E9 vloží skóre včetně shody, jestliže dosáhne alespoň nejmenšího výsledku. Posouvá výsledky i dvanáctibajtové bloky jmen. $643F vyčistí 12 pozic, pak čte 11 znaků včetně mezery. Po běžném návratu do menu tak mohou být jména a čísla oproti výchozí obrazovce jiná.

Za atlasem zůstala část nástrojového kódu a za mapou od $DB3D čitelné útržky původního assemblerového textu (např. PRENES, MALUJ, JEJAKE a ELFINE). Od $E900 se dochovalo **327 symbolů** s hodnotou a názvem ukončeným nastavením bitu 7 posledního písmene. Záznam obsahuje ještě dva odkazy a typ před názvem. V BASICu zůstal příkaz USR 35061 ($88F5), který míří do nástrojového kódu. Rozhodující vstup do obnovené hry je uložené PC. U bloku mapy, atlasu i starých zdrojových textů používá výpis datové direktivy.

Ověřený sólový start před prvním KEY má mapu s SHA-256 `4ac394b81a1cc2f3f2e83bc8f628e956783e4c2a1d9dcebb4faae6bd189868dd`. Po **prvním průchodu nepřátel**, těsně před $6677, je hash `f08b3033f41dcd9f7e82ec871b2de3d29c7cd0a91ebf8b0084b923dcd5b42b60`. Záznam `pp..aao.qqop....` končí na $B849, s 8 body a 5 životy. Tečka znamená uvolněnou klávesnici. Každý uložený stav obsahuje i hash 6912 bajtů displeje. Řízené zavolání původních rutin zvlášť ověřilo odmítnutí zdi, +1 za bod, energii 70 ze srdce, ztrátu života 2→1, odměnu při posílení a vstup do GAMEOVER z posledního života. Ve dvojici první dva průchody vstupu probíhají napřed pro $B947 a potom pro $B943.

Při dalším převodu porovnávej stav ve stejném místě smyčky. Hraniční případy jsou nerozhodná preference osy, odbočení proti zdi, přepsání soupeře v mapě, druhý střet ve stejném kroku, poslední jednotka energie, smrt mimo aktivní okno, práh ve dvou hráčích a přetečení životů. Nezávislé review ověřilo také řízený vstup do prahu 6500 v sólu a 3500 + 3000 ve dvojici, nové životy 5 → 7 a 255 → 1 a konec dvojice po postupném vyčerpání posledních životů. V samostatné sólové hře vedlo 33 skutečných stisků bez zásahu do paměti až ke GAMEOVER s 29 body. Život ubyl při krocích 18, 26, 30, 32 a 33. Odehraný průchod do 6500 bodů ani vyčerpání všech 255 životů obou hráčů v původním programu zatím změřené nemáme.


## Obrazové podklady a ověření levého okraje

[Atlas 256 dlaždic](analysis/atlas.png) uvádí u každé dlaždice její skutečné ID. Ve spodní části skládá sedm větších motivů včetně Šmoulů, Gargamela a autorského podpisu. Při generování každého motivu se hledá v mapě alespoň jeden výskyt všech jeho dlaždic se správnou roztečí řádků.

[Mapa v souřadnicích kamery](analysis/mapa.png) ukazuje celé bludiště a osm sloupců krajiny po obou stranách. Levá zeď je v přehledu v osmém sloupci počítáno od nuly. Adresa dlaždice obrázku (x,y) je $9858 + 125 × y + x − 8. Při x < 8 čte kamera konec předchozího paměťového řádku, v úplně prvním řádku dokonce osm bajtů před začátkem mapy. Stejnou část paměti čte JavaScript při hře v levém horním rohu.

[Výřez přímo z originálu u levé zdi](analysis/levy-okraj.png) je řízená zkouška s hráčem na (0,58). Výřez 152 × 152 px vykreslil původní Z80, pro prohlížení je zvětšen třikrát. Exportér porovnává všech 64 × 152 pixelů levého pásu s celkovou mapou. Referenční test navíc porovnává všech 6912 bajtů displeje ve dvou pozicích u levé zdi, včetně horního rohu. [Export obrazů](tools/atlas.py) · [Hraniční stavy](analysis/edges.json)

## Hraní v prohlížeči

Otevři [index.html](index.html) přímo z disku. Sólo se spustí tlačítkem nebo klávesou **1**. O/P/Q/A, šipky a dotykový ovladač určují směr. Postava jde dál i po uvolnění klávesy. Krátké ťuknutí na šipku si dotykový ovladač podrží do příštího kroku. **2** otevře předvolby dvojice. Hra střídá aktualizace obou hráčů, oba mohou držet svůj směr současně. Esc hru pozastaví. R v menu předefinuje pět kláves. V rozehrané hře vrací výchozí R do menu. Volba J povoluje gamepad. Nový rekord lze zapsat pod jedenáctiznakovým jménem a tabulka vydrží do zavření nebo obnovení stránky.

Přepínač **CRT řádkování** přidává tenký tmavý proužek ke každému ze 192 původních řádků. Lze jej přepnout i v pauze a v menu. Základní obraz v Canvasu se dál generuje ve 256 × 192 pixelech. Legenda pod obrazovkou bere šest znaků přímo z atlasu, včetně obou druhů pronásledovatelů a obou podob hráče.

[Herní pravidla](src/game.js) pracují s původními ID a adresami buněk. [Obrazovka](src/display.js) skládá bajty ve formátu Spectra a teprve na konci je přenese na Canvas. [Ovládání a přechody](src/app.js) propojují klávesnici, gamepad, menu, odpočet a konec hry. JavaScript běží přímo v prohlížeči. Referenční Python a SkoolKit slouží k obnově podkladů a ověřování.

**Časování.** Web odměřuje termíny kroků mezi snímky prohlížeče. Základ je 88 ms v sólu a 47 ms na půlkrok ve dvojici, k tomu doba zvuku kontaktů. První dva půlkroky dvojice v simulaci trvaly 164 948 a 164 988 T-stavů. Po vyřazení jednoho hráče se jeho šipky a životy dál překreslují. Přeskočená část vede rovnou k aktualizaci přeživšího bez dalšího čekání na vstup. Originál má délku jednotlivých kroků proměnlivou podle průchodu kódem a synchronní práce zvuku.

**Zvuk.** [Jednobitový reproduktor](src/audio.js) přepočítá argumenty ROM na výšku a počet period obdélníkového tónu. První vstup hráče zpřístupní Web Audio. Ztlumení, pauza a návrat do menu zastaví hrající i předem naplánované tóny. V simulovaném tempu zůstává započítána délka zvuků také při vypnutém reproduktoru.

**Kazeta.** Klávesa S a stejnojmenná volba v menu stáhnou `LABYRINT.tap`. Exportér skládá všech sedm bloků, propočte jejich kontrolní součty a do programového bloku zapíše aktuální rekordy, jejich jména a ovládání. Ostatní pracovní bajty vycházejí ze zachycené volby S v dodaném snapshotu. Výchozí export má 32 809 bajtů a SHA-256 `4d7f5ed2ae292513d17a7f6d9d14b7154be30966c042b9e9f12ed353948d0d40`. Shoduje se s bajty skutečně zpracovanými původní ROM včetně neobvyklého třetího bloku o 7205 bajtech s příznakem 0. [Implementace TAP](src/tape.js) · [Měření zápisu ROM](tools/export_tape.py) · [Sedm kontrolních součtů](analysis/tape.json)

## Jak ověřit změnu

Spusť `npm.cmd test` (Node 20 nebo novější, bez instalace balíčků). Při změně herních pravidel sleduj vždy ve stejném místě smyčky pozici, směr, životy, energii, skóre a SHA-256 mapy i celého displeje. Tři základní trasy mají dohromady 67 kontrolních stavů. Dvě další polohy u levé zdi kontrolují přechod do předchozího paměťového řádku.

| Delší nebo hraniční zkouška | Vstupy a pozorovaný výsledek na Z80 i v JavaScriptu |
|---|---|
| Srdce v bludišti | 121 vstupů ze startu. Srdce v kroku 52, hon na příšery, poslední jednotka energie, konečné skóre 106 a 4 životy. |
| Vyřazení ve dvojici | Na první hranici vstupu jsou řízeně nastaveny poslední životy obou hráčů. Dalších 276 vstupů zahrnuje vyřazení jednoho hráče, pokračování zbývajícího a GAMEOVER s 32 body. |
| Návrat ze dvojice do sóla | Po návratu klávesou R následuje 140 sólových vstupů. Kontrola zachycuje i pomocný záznam druhého hráče uchovaný v RAM mezi partiemi. |
| Bodové prahy | Řízené nastavení skóre na 6500 v sólu a odložených výsledků na 3500 a 3000 ve dvojici. Ověřují se doplněná mapa, nový práh 13 000, přírůstek životů i ukazatele v obou oknech. |

[Generátor tras](tools/campaign_checks.py) ukládá čitelné mezistavy a kontrolní součet všech po sobě jdoucích pozorování každé trasy. [Výsledky](analysis/campaign-checks.json) · [Test herních pravidel](test/campaign.test.cjs)

S Playwrightem a Chromiem spustí `node tools/check-browser.cjs` kontrolu současných vstupů dvojice, krátkého dotyku na mobilním plátně, pauzy, legendy, CRT, skutečných uzlů Web Audio a stažení kazety přes uživatelské rozhraní. `node tools/check-scenes.cjs` odehraje přirozenou trasu až do smrti a druhou až k zápisu rekordu. Každý ze čtyř obrazů odpočtu a všech osm barevných fází GAMEOVER porovnává po všech pixelech RGBA s původním Z80. Vlastní instalaci Chrome lze zadat v `CHROME_PATH`. [Referenční obrazy scén – SHA-256](analysis/scenes.json) · [Jejich obnova](tools/scene_checks.py)

## Síťová hra pro 2–4 hráče

V menu otevři **Po síti · 2–4 hráči**, napiš své jméno a zvol **Založit místnost**. Spoluhráči mohou ve stejném menu zadat osmiznakový kód, vložit odkaz nebo otevřít pozvánku přes QR. Po zadání jména zvolí **Připojit se**. Hostitel spouští hru pro připojené hráče. Partie končí, když poslední živý hráč vede bez remízy nebo když jsou vyřazení všichni. Všichni uvidí tabulku se jmény, pořadím a body. Při shodném nejvyšším skóre se první místo sdílí. Místnost zůstane otevřená se stejným kódem a tlačítkem **Spustit další partii**. Každý začíná s dvaceti životy a vlastní sadou dvaceti černých pronásledovatelů na sólových startovních pozicích. Hlavní výřez má 19 × 19 polí, pravá okna ostatních hráčů 13 × 13. Při startu může být pozvánka na pozadí. Esc znamená odstoupení mezi diváky. Po prvním povelu k pohybu znamená odstoupení také skrytí stránky. Vyřazený hostitel může místnost dál obsluhovat s otevřenou stránkou. Zavření jeho hry ukončí spojení všem.

Pohyb, zásahy, energii a skóre vlastní postavy vyhodnocuje každý prohlížeč místně. Hostitel rozesílá stavy hráčů, sebraná políčka a aktuální pozice pronásledovatelů pro náhledy. Při každých společných 6500 bodech rozesílá číslo nové obnovy mapy. Během zpoždění mohou oba hráči získat bod z téhož políčka. Střety s pronásledovateli se vyhodnocují místně. Srdce nabije hráče na 150 jeho herních kroků. Posílený hráč získá za pronásledovatele 20 bodů. Hostitel vyhodnocuje střety hráčů na stejném políčku. Za nový kontakt s nenabitým soupeřem získá posílený hráč 100 bodů. Soupeř ztratí jeden život a pokud přežije, nabije se na 20 kroků. Dva posílení hráči se při překryvu ignorují. Hlavní výřez zobrazuje vlastní pronásledovatele, postranní výřezy používají poslední přijaté pozice pronásledovatelů příslušného hráče.

Pro internetovou pozvánku zpřístupni stejnou statickou hru všem hráčům přes HTTPS. Součástí hry je klient PeerJS i generátor QR, místní režimy lze stále spustit otevřením souboru. Výchozí spojení používá službu PeerJS. Pro vlastní signalizační server nebo ICE/TURN lze mezi načtením herních skriptů a spuštěním aplikace nastavit objekt `Labyrinth.peerOptions` s volbami konstruktoru PeerJS.

`npm.cmd test` ověřuje také nezávislé světy, souběžné zásahy, sběr a obnovu mapy. S dostupnými balíčky Playwright, peer a express spustí `node tools/check-network.cjs` vlastní signalizační server na loopbacku a otevře dvě až čtyři instance Chromium. Podporuje `CHROME_PATH`. Pro obnovu přibalených knihoven použij `node tools/bundle-network.cjs` s dostupnými peerjs 1.5.5, qrcode 1.5.4 a esbuild 0.25.12.
