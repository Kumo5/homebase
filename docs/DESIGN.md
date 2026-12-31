# Designsystem

Gewählt (Phase 0): **Variante A „Salbei“ mit den Akzentfarben aus A**.
`docs/design-vorschau.html` ist die **Auswahlvorschau aus Phase 0** mit allen drei Varianten. Sie lädt die
Schrift noch von Google Fonts und zeigt bei Einkauf und Vorrat die alten, etwas helleren Werte.
**Verbindlich sind die Werte in diesem Dokument.**
Grundstimmung: warm und ruhig, wohnlich, unaufgeregt. Nichts blinkt, nichts drängt sich vor.

**Umgesetzt (Phase 1a):** Die Werte unten stehen als CSS-Variablen in `src/styles/tokens.css`. Tailwind und
shadcn/ui lesen sie über `src/styles/globals.css` aus (`bg-background`, `text-foreground`, `bg-primary`,
Modulakzente als `text-mod-shopping`, `bg-mod-tasks/12` …, fertige Klassen in `src/shared/modules/accent.ts`).
Im Code stehen nie feste Farbwerte. Die shadcn-Bausteine wurden auf 44 px Mindesthöhe angepasst
(Knöpfe `h-11`, Eingabefelder `h-11`, 16 px Schrift). Alle Bausteine zeigt die **Designübersicht**
(`npm run dev` → Seitenleiste bzw. „Alle“ → Designübersicht).

---

## 1. Farben

### Grundfarben
| Name | Hell | Dunkel | Verwendung |
|---|---|---|---|
| `background` | `#F3F4EF` | `#191C1A` | Seitenhintergrund (Papierweiß mit Grünstich / tiefes Grünschwarz) |
| `surface` | `#FFFFFF` | `#232724` | Karten, Listen, Eingabefelder |
| `text` | `#1F2620` | `#E6EAE4` | Fließtext, Überschriften |
| `text-muted` | `#68716A` | `#9AA49C` | Nebeninfos, Mengen, Platzhalter |
| `border` | `#DFE3DA` | `#333A35` | Trennlinien, Rahmen |
| `primary` | `#4F6B55` | `#A3BFA6` | Hauptaktionen (Knöpfe), Fokus |
| `on-primary` | `#FFFFFF` | `#161816` | Text auf `primary` |
| `danger` | `#A2423B` | `#E39A92` | Löschen, Fehler (weiß darauf 6,2 : 1, als Text 5,6 : 1) |

### Akzentfarben je Modul
Hell = Wert unten. Dunkel = automatisch aufgehellt (`color-mix(in oklab, <farbe> 55%, white)`).

| Modul | Hell | Bemerkung |
|---|---|---|
| Einkauf | `#8A6324` Ocker | gegenüber der Vorschau (`#A0742B`) leicht abgedunkelt, damit weiße Schrift darauf gut lesbar ist (5,4 : 1) |
| Vorrat | `#5F6E2D` Oliv | gegenüber der Vorschau (`#6F7F35`) leicht abgedunkelt (5,6 : 1) |
| Aufgaben | `#4A6A86` Schieferblau | |
| Kalender | `#8A586C` Malve | |
| Finanzen | `#3B7570` Petrol | |
| Notizen | `#86704F` Walnuss | |
| Rezepte | `#7A5A3A` Zimt | neu, Kontrast 6,3 : 1 |
| Verträge | `#5B5F7A` Graublau | nicht mehr gebraucht (Bereich entfällt) |
| Dokumente | `#6A6560` Stein | nicht mehr gebraucht (Bereich entfällt) |
| Dashboard, Haushalt, Einstellungen | `primary` | |

Akzentfarben markieren nur, **wo man ist**: aktiver Navigationspunkt, Abhak-Kästchen, aktive Liste,
Modulsymbol. Knöpfe für Hauptaktionen bleiben überall `primary`, damit sich die Bedienung überall gleich anfühlt.

### Prioritätsfarben (Einkauf, Phase 3c)
Für eigene Prioritäten gibt es eine feste kleine Auswahl, Tokens `--prio-*` (Tailwind `text-prio-rot` usw.).
Dunkel = wie oben aufgehellt (55 %), „grau“ hat im Dunkelmodus einen eigenen Wert `#9AA49C`.

| Name | Hell | Kontrast Text auf Karte / auf zartem Hintergrund (12 %), hell · dunkel |
|---|---|---|
| rot | `#B3372F` | 6,0 / 5,0 · 6,2 / 5,1 |
| orange | `#A8521A` | 5,4 / 4,6 · 6,5 / 5,3 |
| gelb | `#866500` | 5,4 / 4,6 (Hintergrund 14 %) · 6,6 / 5,2 |
| gruen | `#3D7542` | 5,5 / 4,7 · 6,5 / 5,2 |
| blau | `#33669C` | 6,0 / 5,1 · 6,2 / 5,0 |
| lila | `#77508F` | 6,3 / 5,3 · 6,1 / 4,9 |
| grau | `#5E6760` | 5,9 / 5,0 · 5,9 / 4,8 |

Priorität nie nur über Farbe: immer Symbol + Name (Bildschirmleser: „Priorität: Dringend“). Wichtige Einträge
(vor „Normal“) bekommen zusätzlich einen farbigen Rand links; „Normal“ zeigt nichts, damit die Liste ruhig bleibt.

### Notizfarben (Block D, 2026-12-30)
Ausnahme von „nur Tokens“: Die sechs Farben stehen in `notes/data/colors.ts`, weil auch frei gewählte dazukommen. `noteTint` mischt sie zart in die Karte (hell 17 %, dunkel 20 %), dafür gibt es die Klasse `note-tint` und
eine kräftigere zweite Schriftfarbe `--tint-muted`. `extras.test.ts` prüft den Kontrast (≥ 4,5 : 1) für über 700 Farben in beiden Designs. Farbe nie allein: Der Name wird vorgelesen und beim Lesen angezeigt.

**Langes Drücken** öffnet in der Notizen-Übersicht dasselbe kleine Menü wie auf der Startseite (`useHoldDrag`, am PC auch Rechtsklick). Alles darin muss auch auf dem gewöhnlichen Weg gehen.

### Kontrast (WCAG AA geprüft, Phase 0)
Text auf Hintergrund 14 : 1 · Nebentext 4,6 : 1 · weiß auf `primary` 5,9 : 1 · Akzente mit weißer Schrift
≥ 4,7 : 1 · Dunkelmodus Text 14 : 1, Nebentext 6,7 : 1. Neue Farben werden vor der Verwendung genauso geprüft.

### Hell / Dunkel
Standard: folgt der Systemeinstellung. Manuell umschaltbar (System / Hell / Dunkel) in den Einstellungen;
die Wahl wird je Gerät gespeichert. `theme-color` im Manifest bzw. Meta-Tag passt sich an.

---

## 2. Typografie

- Schrift: **Figtree** (frei, gut lesbar, freundlich-rund). Sie wird **mit der App ausgeliefert**
  (selbst gehostet), damit sie offline funktioniert und keine Daten an Google gehen.
  Rückfallebene: `system-ui, sans-serif`.
- Zahlen in Listen und Beträgen: `font-variant-numeric: tabular-nums` (Ziffern gleich breit).

| Rolle | Größe / Zeilenhöhe | Gewicht |
|---|---|---|
| Seitentitel | 26 px / 1.2, Laufweite −0,015 em | 700 |
| Abschnittstitel | 19 px / 1.3 | 650 |
| Fließtext, Listeneinträge | 16 px / 1.5 (auf dem Handy nie kleiner, sonst zoomt iOS beim Tippen) | 400 |
| Nebentext | 14 px / 1.45 | 500 |
| Kleinst (Navigation unten) | 12 px | 500 / 700 aktiv |

Keine Großbuchstaben-Überschriften, keine Texte in Versalien. Gruppentitel („Obst & Gemüse“) in normaler
Schreibweise, gedämpfte Farbe.

---

## 3. Abstände, Radien, Schatten, Bewegung

- **Abstandsraster 4 px**: 4, 8, 12, 16, 20, 24, 32, 48. Seitenrand Handy 16 px, PC 32 px.
- **Luft (Regel 2026-12-26, gilt überall):** Ruhe und Lesbarkeit haben Vorrang davor, viel ohne Scrollen unterzubringen.
  - Abstände nur aus dem Raster und gleiche Dinge gleich weit auseinander. Startseite am Handy: 16 px zwischen den Reihen, 12 px zwischen den Spalten (bei 5 Spalten 4 px), 20 px unter der Kopfzeile; am iPad 24 px und 20 px.
  - Text wird nicht abgeschnitten, nur weil es knapp wird: umbrechen, weniger Einträge zeigen („+3 weitere“) oder die Seite scrollen lassen. „…“ gibt es nur als Sicherung bei
    übermäßig langem Text und in den festen Zeilen der Kacheln am PC.
  - Innenabstand: Widgets und Karten 16 px; Inhalt klebt nie am Rand.
  - Wenige Schriftgrößen: Wichtiges 16 px und kräftiger, Nebensächliches 14 px und gedämpft. Eine Zahl, um die es allein geht, darf 22 px haben.
  - Lieber ein Element weniger als alles eng nebeneinander. Was man selten braucht, steht im Bearbeiten-Modus oder in den Einstellungen.
  - Prüfen in 320 und 360 px, mit langen Namen, hell und dunkel.
- **Radien** nach Hierarchie: Kästchen 7 px · Knöpfe und Eingabefelder 12 px · Listen und Karten 16 px ·
  Dialoge und untere Blätter 24 px · Chips voll rund.
- **Schatten**: fast keine. Flächen trennen sich über Farbe und feine Rahmen. Nur schwebende Elemente
  (Dialog, Menü, Toast) bekommen einen weichen Schatten.
- **Bewegung**: 150–250 ms, `ease-out`. Nur als Antwort auf Handlungen: Abhaken (Haken zeichnet sich,
  Eintrag rutscht nach unten), Blatt öffnet sich, Toast erscheint, Blättern gleitet, Ansicht wechselt. Nichts beim ersten Laden
  und keine Einblend-Animationen beim Scrollen. `prefers-reduced-motion` wird respektiert (dann keine Bewegung); Bewegung per
  Code deshalb immer über `animate` in `shared/lib/motion.ts` oder `ListMotion`.
  - **Einheitlich** (seit 2026-12-24): Blätter und Fenster öffnen in 220 ms und schließen in 150 ms, Menüs 150/100 ms, alle mit `ease-soft`.
    Bereiche und Ansichten blenden 160 ms über (`useFadeOnChange`).
  - **Listen** (Einkauf, Aufgaben, Vorrat) gleiten über `shared/ui/list-motion.tsx`: nur nach eigenen Handlungen (`arm()`), nie bei Änderungen
    anderer Personen, beim Suchen, Filtern oder Listenwechsel. Grenze: Trifft eine fremde Änderung binnen 0,8 s nach einer eigenen ein,
    gleitet sie mit. Ohne gezeichneten Haken bleiben die Startseiten-Kachel „Aufgaben“ und die Kästchen beim Schreiben einer Notiz.
  - **Flüssig auf dem Handy:** nur `transform` und `opacity` bewegen, nie Höhen; nur Sichtbares. Der Hintergrund hinter Blättern und Fenstern
    wird auf dem Handy (< 768 px) nur abgedunkelt, nicht weichgezeichnet. Bewegung blockiert nie das Tippen.

---

## 4. Bedienung und Layout

- **Touch-Flächen mindestens 44 × 44 px**, Listenzeilen 48 px hoch. Ausnahme: die Tage der Jahresansicht im Kalender (zwölf Monate auf einen
  Blick); dort öffnet auch der Monatsname den Monat mit großen Feldern.
- **Mobile first. Das Gerät entscheidet, nicht die Breite** (seit 2026-12-26, `shared/lib/device.ts`): Das iPad sieht 1:1 aus wie das Handy, nur mit mehr Luft und Breite. **Am iPad gibt es keine
  Seitenleiste und in keinem Bereich zwei Spalten**, auch nicht quer. iPad heißt auch: mini, mit Tastatur oder Maus, Android-Tablet. PC ist alles andere, auch ein Notebook mit Touch; ein schmales Fenster (< 768 px) zeigt dort
  die Handy-Fassung. Im Code: `app:` (Handy, iPad, schmales Fenster), `pc:` (ab 768 px), `pc-wide:` (ab 1024 px), `useIsApp()`; `sm:`, `md:` und `lg:` nur für reine Platzfragen.
  - Handy und iPad: **keine Leiste** (seit 2026-12-26). Alle Bereiche stehen auf der Startseite; auf jeder anderen Seite führt das **Haus oben links** (44 px) dorthin, die Zurück-Geste
    ebenso, nachdem sie ein offenes Blatt oder eine Detailansicht geschlossen hat.
  - **Nichts geht still verloren** (Wunsch 2026-12-26): Steht in einem Blatt oder Fenster etwas Ungespeichertes, fragt jedes Schließen „Änderungen verwerfen?“ (Verwerfen / Weiter bearbeiten). Leeres und
    Unverändertes schließt ohne Frage. Jedes neue Formular in einem Blatt ruft `useUnsaved` mit allen Feldern auf (ARCHITEKTUR.md „Ungespeichertes“).
  - iPad: Seitenrand 24 px, 20 px Abstand oben. Bereiche stehen mittig, höchstens 896 px breit, die Startseite höchstens 1152 px.
  - **Handy nur hochkant** (Wunsch 2026-12-26): Installiert auf Android sperrt das Manifest das Drehen. Im Browser-Tab und auf dem iPhone geht das nicht, dort liegt quer „Bitte dreh dein Handy“ über der App
    (`shared/pwa/RotateHint.tsx`); darunter bleibt alles stehen. Das iPad darf sich drehen.
  - PC (≥ 768 px): **Seitenleiste** links mit **Start**, den **selbst gewählten** Bereichen (anfangs alle, ohne Höchstzahl) und **Alle**; fest
    ganz unten **Einstellungen** (seit 2026-12-24). Diese drei und „Suche“ lassen sich nicht herausnehmen. „Alle“ öffnet ein Blatt mit allen Bereichen neben der Leiste, die bedienbar
    bleibt. **Bearbeiten in der Leiste selbst** (seit 2026-12-26): Bereich lange drücken, „Alle“ → „Seitenleiste bearbeiten“ oder Einstellungen; ziehen, „–“, „Hinzufügen“, „Höher“/„Tiefer“, „Fertig“. Die schmale
    Leiste klappt dabei über der Seite auf, die Seite darunter ist abgedunkelt und verrutscht nicht. Reicht die Höhe nicht, rollen nur die Bereiche.
  - PC (≥ 1024 px): Seitenleiste mit Symbol und Namen, Inhalt mehrspaltig, wo es
    nützt (z. B. Einkauf: Listen links, Einträge rechts; Dashboard: Kacheln im Raster).
  - Dazwischen (768–1023 px): schmale Seitenleiste nur mit Symbolen.
- **Aufbau der Einstellungen** (Entwurf A, 2026-12-23): eine Seite, sieben Gruppen mit Überschrift und Karte (`SettingsGroup`), darin
  Zeilen (`SettingsRow`). Selten Gebrauchtes öffnet ein Blatt (`SettingsSheetRow`, Zurück-Taste schließt es). Am PC ab 1024 px zwei Spalten.
- **Einstellungen:** auf Handy und iPad nur über das Zahnrad oben auf der Startseite. Am PC stehen sie fest unten in der Seitenleiste (Wunsch 2026-12-24).
- **Kopfzeile der Startseite** (seit 2026-12-26, ohne Begrüßung): auf Handy und iPad eine Zeile mit Datum, Haushalt als Kapsel (erst ab zwei Haushalten; lange Namen brechen in die nächste Zeile um) und
  Zahnrad; am PC das Datum als Überschrift.
- **Suche und Plus:** auf Handy und iPad zwei eigene Elemente: die Suche als Leiste oder Symbol und das Symbol „Neu“; am PC eine gemeinsame Zeile. Überall verschiebbar und ausblendbar. Am PC zusätzlich
  „Suche“ in der Seitenleiste (Taste „/“). Gefundene Wörter sind in der Farbe des Bereichs hinterlegt (`accentClasses.mark`).
- **Startseite am Handy** wie ein Homescreen: alle Bereiche als Symbole (3, 4 oder 5 je Reihe: 72, 56 oder 48 px, Vorgabe 4), dazu Suche (Symbol, Halb, Leiste, Mit Knöpfen), „Heute“ (Zeile, Breit, Groß mit morgen; anfangs aus) und „Neu“ (Symbol, Mittel, Breit) als
  gleichwertige Elemente. Am Symbol eine Zahl (Einkauf, Aufgaben, Kalender) oder ein oranger Punkt (Vorrat, Finanzen), nie ein Betrag.
- **Startseite am iPad:** dasselbe mit 5, 6 oder 7 Symbolen je Reihe (Vorgabe 6), quer von selbst zwei mehr; Symbole 72 px, bei der engsten Stufe 64 px. Schmal im geteilten
  Bildschirm (< 640 px): vier Spalten und Formen wie am Handy, die Wahl bleibt gespeichert.
- **Widgets auf Handy und iPad** (`shared/ui/home-widget.tsx`): Jeden Bereich gibt es als Symbol, **Mittel** (2 × 2 Felder, bei fünf Spalten am Handy 3 × 2), **Breit** (4 × 2) und **Groß** (4 × 4; am Handy beide über die ganze Breite), mit Abschnitten
  nebeneinander (`WidgetSections`), zwei Spalten (`WidgetColumns`) oder Karten (`WidgetCards`). Das ganze Widget ist **eine** Tippfläche und öffnet den Bereich, abgehakt wird dort nichts (Ausnahme: die Knöpfe zum Hinzufügen in „Neu“ und Suche). Gezeigt werden nur Einträge, die ganz
  hineinpassen. In Mittel zeigen Notizen nur Titel und Finanzen nur „Frei verfügbar“, mehr erst ab Breit. Was jede Größe zeigt, steht in VISION 6.11.
- **Feste Plätze** (seit 2026-12-31, auch am PC): Jedes Element bleibt, wo man es ablegt, Lücken bleiben; nur ganz leere Reihen verschwinden. Hochkant und quer am iPad haben getrennte Plätze.
- **Startseite bearbeiten:** Handy und iPad = direkt auf der Seite, durch langes Drücken oder den Knopf unten. Symbole wackeln (nicht bei „Bewegungen reduzieren“), ziehen verschiebt, „–“ blendet aus,
  Antippen zeigt grüne Griffe (Rand und Ecke) und im Feld unten Größe und „Links, Hoch, Runter, Rechts“; ohne Auswahl stehen dort Symbole pro Reihe, „Zahlen an den Symbolen“, „Hinzufügen“ und „Zurücksetzen“ (fragt nach; am iPad „Wie am Handy“).
  Langes Drücken (450 ms) auf ein Element öffnet zuerst ein kleines Menü (Größe, Ausblenden, Startseite bearbeiten), Weiterziehen verschiebt gleich, langes Drücken ins Leere beginnt das Bearbeiten.
  Beim Verschieben folgt das Element selbst dem Finger, ein gestrichelter Rahmen zeigt den Platz. An den Griffen rastet die Größe ein, ihr Name steht dabei auf dem Element. Der erste Tipp ins Leere hebt die Auswahl auf, der nächste beendet.
  „Fertig“, Zurück und Esc beenden. Dabei darf nichts verrutschen. PC (seit 2026-12-26) = genauso
  direkt an den Kacheln (ohne Wackeln), die Größe „Klein | Breit | Groß“ und an der gewählten die Pfeilknöpfe stehen in der Kachel; ein reines Symbol gibt es dort nicht. „Fertig“ bleibt beim Scrollen oben.
- **Export-Erinnerung:** auf Handy und iPad nur ein oranger Punkt am Zahnrad, am PC ein Hinweis auf der Startseite; in den Einstellungen überall ein Punkt an „Daten exportieren“.
- Anordnung der Startseite (Handy, iPad und PC getrennt; das iPad folgt dem Handy, bis man dort selbst etwas ändert) und Belegung der Seitenleiste gelten **je Konto** (alle Geräte). Ein Bereich, den man in den
  Einstellungen → „Bereiche auf diesem Gerät“ abschaltet, verschwindet dagegen **auf diesem Gerät ganz** (Startseite, Suche, „Alle“, Seitenleiste).
- Hauptaktion je Seite gut erreichbar: auf dem Handy unten (Eingabezeile „Artikel eingeben“ bzw. runder
  Knopf), auf dem PC oben.
  **Abweichung Einkauf (Phase 3a):** Die Eingabezeile steht auch auf dem Handy **oben** (beim Scrollen fest am
  oberen Rand). Grund: Vorschläge und Favoriten klappen darunter auf, die Handy-Tastatur verdeckt den unteren Rand.
  Im Einkaufsmodus gibt es keine Eingabe, nur Abhaken.
- Angepasste shadcn-Bausteine (Phase 3a): `checkbox` mit 24-px-Kästchen, Radius 7 px und 44 px Tippfläche;
  `dropdown-menu` mit 44 px hohen Einträgen. Einkaufsmodus: ganze Zeile tippbar, mindestens 56 px hoch.
- **Sync-Status:** am PC immer sichtbar, unten in der Seitenleiste. Auf Handy und iPad erscheint das Wölkchen oben rechts **nur, wenn es etwas zu sagen gibt** (Wunsch 2026-12-26): offline, Fehler
  oder abgelaufene Anmeldung sofort, noch nicht Übertragenes nach 5 Sekunden. Kein Wölkchen heißt „alles übertragen“. Stand und „Jetzt abgleichen“ stehen in den Einstellungen.
- **Regel (2026-12-22): Nichts darf auf dem Handy das Sync-Symbol überdecken.** Es liegt oben rechts über der Seite, das Haus oben links (je 44 px,
  `AppShell`). Seiten benutzen deshalb immer `PageHeader`; er hält links immer und rechts bei Bedarf Platz frei. `notFirst` nur, wenn darüber schon etwas steht
  (`BackButton`, Listen-/Lagerort-Auswahl); dieses Element trägt dann die Klasse `page-top`. Eigene Köpfe (Kalender) benutzen `page-top` ebenfalls; der Einkaufsmodus bringt sein Haus selbst
  mit (`data-own-home`). Neue oder geänderte Köpfe in 360 px prüfen, auch mit langem Titel.
- **Tastatur** (PC): sichtbarer Fokusrahmen (2 px `primary`, 2 px Abstand), sinnvolle Tab-Reihenfolge,
  Enter = hinzufügen, Esc = schließen, `/` = Suche.
- **Bildlaufleiste:** auf Handy und iPad überall ausgeblendet (Wunsch 2026-12-28, eine Regel in `globals.css`), am PC sichtbar.
- **iPhone**: `env(safe-area-inset-*)` für Notch und Home-Leiste.

---

## 5. Komponenten (shadcn/ui als Basis, in `src/shared/ui/`)

| Komponente | Zweck / Regeln |
|---|---|
| Button | Varianten: `primary`, `secondary` (Rahmen), `ghost`, `danger`. Text sagt genau, was passiert („Liste löschen“, nicht „OK“) |
| Input, Textarea, Select, Checkbox, Switch | mit Beschriftung (`label`), Fehlermeldung unter dem Feld aus zod |
| Sheet (Blatt von unten) | auf dem Handy für Formulare; auf dem PC als Dialog |
| Dialog / ConfirmDialog | Bestätigung vor dem Löschen, wenn kein Rückgängig möglich ist |
| Toast (sonner) | nur über `notify` aus `shared/ui/notify.ts`, nie direkt (Ausnahme: Frage nach neuer Version). Regeln siehe „Meldungen“ unten |
| Tabs / Chips | Listen wechseln, Filter |
| ListRow | Standard-Zeile mit Kästchen/Symbol, Titel, Nebentext rechts, 48 px |
| EmptyState | Symbol + ein Satz, was hier hinkommt + Knopf für die erste Aktion („Lege deine erste Einkaufsliste an“) |
| SyncIndicator | Punkt + Text (siehe oben) |
| ModuleIcon | Symbol in Akzentfarbe auf leicht getöntem Grund |
| Zoom (2026-12-24) | Die App selbst lässt sich nicht zoomen (`index.html`, `touch-action` in `globals.css`, `gesturestart` in `main.tsx`). Fotos haben einen eigenen Zoom in der einen Vollbildansicht `shared/files/ImageViewer.tsx`: zwei Finger, Doppeltipp, Mausrad, Klick, Knöpfe + und −, Tasten + − 0 und Pfeile; Zurück schließt. Felder nie unter 16 px Schrift, sonst springt das iPhone hinein. Grenzen: „Zoom erzwingen“ in Chrome (Android), Bildschirmlupe und Strg +/− bleiben möglich; wandert die Zeile, während ihr Foto offen ist (anderes Gerät hakt ab), schließt es sich, und einmal „Zurück“ bewirkt nichts |
| Bilder (Phase 3d) | Vorschaubild **40 px** links neben dem Namen, nur wenn es ein Foto gibt (kein Platzhalter, kein Schalter). Antippen zeigt es bildschirmfüllend (`ImageViewer`, siehe „Zoom“), Tippfläche 44 px; das Vorschaubild ist immer ein **eigener Knopf** neben dem Zeilenknopf (`ImageZoomButton`), damit es nie abhakt oder den Bearbeiten-Dialog öffnet. Liste und „Bekannte Artikel“: links vom Namen; Einkaufsmodus: rechts am Zeilenende. Kategorie-Bild ersetzt das Symbol: 24 px in Überschriften, 36 px in der Verwaltung; ohne Bild oder solange es lädt, erscheint das Symbol. Bilder sind dekorativ (`alt=""`), der Name steht immer daneben. Auswahl im Dialog: „Foto aufnehmen“, „Aus Galerie wählen“, „Bild entfernen“; gespeichert wird erst mit „Speichern“; nur „Bild entfernt“ meldet sich (mit „Rückgängig“) |

### Meldungen (Regel, festgelegt 2026-12-20)
So wenig wie möglich. Alle laufen über `notify` (`shared/ui/notify.ts`):
- **Keine Meldung** bei selbstverständlichen Aktionen, deren Ergebnis man sofort sieht: Abhaken, Speichern,
  Eintragen, Verschieben, Priorität setzen, Menge ändern, Bild ändern, selbst gewähltes Nachkaufen, Einbuchen.
- `notify.undo` (4 s, mit „Rückgängig“) **nur** bei Löschen, Entfernen, Aufbrauchen/Wegwerfen und
  automatischem Nachkaufen (Mindestbestand unterschritten). Ausnahme seit 2026-12-24: auch beim Verschieben von Terminen per Ziehen,
  weil der Finger leicht danebenliegt. Seit 2026-12-25 auch am Rezept (Zutaten auf die Liste, Gekocht, nicht mehr vormerken): Ein Tipp ändert
  dort viele Einträge auf einmal.
- `notify.important` (5 s) erklärt Unerwartetes (Gast darf nichts ändern, Haushalt nicht mehr verfügbar).
- `notify.info` (3 s) für kleine Bestätigungen, z. B. „steht schon auf der Liste“, Haushalt gewechselt.
- `notify.error` (5 s) erscheint immer.
Einstellungen → Benachrichtigungen, je Gerät: **Alle** (alles oben), **Weniger** (ohne `info`), **Keine** (nur Fehler und
die Frage nach einer neuen Version; auch kein „Rückgängig“). Neue Meldungen ordnen sich hier ein.

### Startseiten-Kacheln (Regel, festgelegt 2026-12-15)
Jede Kachel zeigt **das Wichtigste direkt antippbar**, **keine Statistik**: also z. B. die Einkaufslisten selbst
(max. 5, dann „Alle Listen“) statt „12 Einträge, 3 erledigt“. Zahlen nur, wenn sie eine Handlung auslösen;
Dringendes als kleiner Punkt in der Warnfarbe statt als Zähler. Die Überschrift der Kachel öffnet das Modul.
Die Regel „keine Zahlen“ gilt für Kacheln, nicht für die Symbole auf Handy und iPad.
**Kacheln gibt es in drei festen Größen** (Wunsch 2026-12-26, `shared/ui/home-tile.tsx`): Klein 1×1 (Kopf, genau fünf Zeilen zu 44 px, Fuß), Breit 2×1 und Groß 2×2 (so hoch wie zwei Kacheln mit
Abstand). Größer heißt mehr Inhalt, nie dasselbe größer. Start ist klein, nur der Kalender breit; Finanzen klein und dort ohne Abbuchungen (erst ab Breit), weil andere auf den Bildschirm schauen können. Alle Bereiche bieten die drei an, „Heute“ nur Klein und Breit. In Breit und Groß stehen Abschnitte mit eigener Überschrift nebeneinander (`TileSections`) oder Karten (`TileCards`); ist nur einer da, bekommt er die ganze Breite. Lange Texte enden mit „…“, bei mehr als fünf
Einträgen ist die fünfte Zeile „… 3 weitere“ (öffnet alle). Eine neue Kachel benutzt immer diese Bausteine (`HomeTile`, sonst `TileFrame` mit `TileList`), keine Kachel wächst mit ihrem Inhalt. Kacheln gibt es nur am PC.
Erste Umsetzung: Einkauf-Kachel, Variante B (`shopping/components/ShoppingTile.tsx`): Überschrift-Zeile (öffnet
seit 2026-12-20 die Übersicht „Alle Listen“, `?listen=alle`), darunter bis zu 5 Listen als eigene Zeilen (Punkt `bg-prio-rot` + Screenreader-Text), Fußzeile mit
„+ Neue Liste“. Die Kachel ist eine `section`, kein großer Link.
Vorrat-Kachel (`pantry/components/PantryTile.tsx`, seit 4d wie die Einkauf-Kachel): bis zu 5 Lagerorte als Zeilen
(„Ohne Lagerort“ zuletzt, nur wenn dort etwas liegt), oranger Punkt `bg-prio-orange` + Screenreader-Text, wenn dort
etwas abgelaufen ist oder in höchstens 3 Tagen abläuft. Die Überschrift öffnet
die Lagerort-Übersicht (`?lagerorte=alle`).
Aufgaben-Kachel (`tasks/components/TasksTile.tsx`, seit 5a): bis zu 5 fällige Aufgaben (überfällig + heute), die mir oder
niemandem zugeteilt sind, direkt abhakbar; Tipp auf den Titel öffnet das Blatt. Roter Punkt = überfällig, Schloss = nur für mich.
Aufgaben-Kategorien (5b): Symbol in der Kategoriefarbe (`shared/ui/colors.ts`), immer mit Namen daneben, nie nur Farbe. Filter als
runde Knöpfe wie im Einkauf („Nur meine“ zuerst): auf dem Handy eine waagrecht scrollende Zeile, ab `md` mit Umbruch. Bei Wiederholungen steht der Termin als
kleine Zeile mit „Ändern“, nicht als Pflichtfeld.
Aufgaben und Putzplan (seit 2026-12-30 zwei Bereiche, Putzplan mit eigener Farbe `--mod-cleaning`): oben die Suche (sobald es etwas gibt), darunter der Umschalter
der Ansichten. Im Blatt stehen zuerst Titel, Termin, Wiederholung, Person und „Nur für mich“, Seltenes unter „Mehr“. Kategorien und Putzplan-Bereiche stehen
überall getrennt: in der Auswahl als zwei Abschnitte mit Überschrift und Trennlinie, in der Verwaltung auf zwei Seiten.
Putzplan-Kachel (`cleaning/components/CleaningTile.tsx`): was bis Sonntag offen ist und mir oder niemandem zugeteilt ist, abhakbar; in Breit und Groß dazu, was danach kommt, und wer Wochendienst hat.
Notizen-Kachel (`notes/components/NotesTile.tsx`, seit 5c): bis zu 5 angeheftete Notizen, Tipp öffnet sie, darunter „+ Neue Notiz“.
Kalender-Kachel (`calendar/components/CalendarTile.tsx`, seit 6a): Termine von heute und morgen (max. 5) mit farbigem Streifen und Uhrzeit, Tipp öffnet
die Einzelheiten, Schloss = nur für mich, darunter „+ Neuer Termin“. Die Terminfarbe ist nur Schmuck und trägt keine eigene Bedeutung.
Rezepte-Kachel (`recipes/components/RecipesTile.tsx`, seit 2026-12-25): die drei auf diesem Gerät zuletzt angesehenen Rezepte, sonst die neuesten, darunter „+ Neues Rezept“.
„Heute“-Kachel (`dashboard/components/Today.tsx`, anfangs aus): dieselben Zeilen wie die Karte am Handy, in Breit links Termine und rechts Aufgaben.
Breit und Groß der übrigen (seit 2026-12-26): **Einkauf** zwei bzw. vier Listen mit ihren offenen Einträgen, ein Tipp öffnet die Liste, abgehakt wird dort. **Aufgaben** heute und die nächsten 7 Tage, in Groß dazu
Aufgaben ohne Datum, nichts steht doppelt. **Vorrat** Lagerorte und „Läuft bald ab“, in Groß dazu „Nachkaufen“. **Notizen** drei bzw. sechs Zettel mit Textanfang. **Rezepte** drei bzw. sechs Karten mit Foto und Dauer.
In der Vorrat-Liste trägt jede Zeile zusätzlich einen farbigen Rand links (rot/orange).

## 6. Sprache in der Oberfläche

- Duzen, kurz, aktiv: „Artikel hinzufügen“, Rückmeldung „Hinzugefügt“. Dieselbe Aktion heißt überall gleich.
- Fehler sagen, was passiert ist und was man tun kann. Sie entschuldigen sich nicht und sind nie vage.
- Zahlen, Datum und Euro immer im Format de-DE: `1,5 kg`, `12,90 €`, `Mo., 14. Dez.`.

## 7. App-Icon (Phase 1)

Einfaches Zeichen auf `primary`-Grund: stilisiertes Haus aus einer Linie. Größen 192, 512, „maskable“
512 mit Schutzrand, Apple-Touch-Icon 180, Favicon (SVG + 32 px). Entwurf wird in Phase 1 gezeigt.
