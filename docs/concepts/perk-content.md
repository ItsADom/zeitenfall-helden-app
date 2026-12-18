# 20+ Perks — content overhaul

Content draft for the 20+ perk trees. The rules and data model live in
`perk-trees.md`; this file is only about **what the perks do**. The catalog in
`perk-trees.md` (taken from `20er_Baume.pdf`) is **inspiration, not a base**:
this is a full overhaul, no perk carries over automatically.

Status: **[draft]**. Mut is the signed-off template for tone, strength and
format. Written so far: Mut, Klugheit, Intuition, Charisma, Fingerfertigkeit,
Gewandtheit, Konstitution, Körperkraft, bridges Dominanz, Magie, Handwerk,
Fernkampf, Nahkampf, and the neutral pool. Every part has a first draft. All
numbers are tuning placeholders.

**Next step: the GM reviews the whole concept** (developer, 2026-12-16).
Until then, *Vorausgedacht* (KL) and *Zuvorkommen* (IN) stay as they are,
although they assume actions are announced before they happen.

Perk texts are player-facing German: no em-dashes, no direct address (no
du/ihr, no imperatives). Design notes stay English.

---

## Decisions (developer, 2026-12-16)

1. **No pure TaW perks.** A flat TaW bonus decays: the check adds only
   `ceil(TaW/5)`, so +20 TaW is +4 against attribute sums of 60 and more. At 20+
   a check almost only fails through Erschwerungen and confirmed 20s.
2. **Bridge perks need both attributes at 20+.** Themes that the player
   brainstorm placed between two attributes (see the theme map) become perks
   that require **both** attributes at 20 or more. Since at most two trees are
   ever live, a bridge rewards exactly that combination.
   *Open:* which tier column a bridge perk sits in and which tree's spent-points
   count it raises. Working assumption: listed in both trees, tier gated by the
   **lower** of the two attributes.
3. **Points.** There is one pool of usable points. Only *spent* points are
   tracked per tree (attribute or neutral). How neutral spending interacts with
   rule 6 (column unlock by spent points) is unresolved and does not block
   content.
4. **Gaben are not handed out by tree perks.** A perk that grants or raises a
   Gabe (Zwergennase, Gefahreninstinkt, Empathie, Tierempathie, …) is either
   cut or moves to the neutral pool.
5. **A ninth, neutral pool** exists alongside the eight attribute trees; perks
   there are attribute-independent.

## Theme map (player brainstorm)

| Attribut | Eigene Themen | Brücken |
|---|---|---|
| MU | Psyche, Anführer, Beherrschung | Dominanz (CH) |
| KL | Wissen, Sprache, Problemlösung | Magie (IN), Handwerk (FF) |
| IN | Selbstwahrnehmung, Wahrnehmung, „Den Raum lesen“ | Magie (KL), Fernkampf (FF) |
| CH | Soziales, Glaube, Ausstrahlung | Dominanz (MU) |
| FF | Gaukeleien, Koordination, „Bamm, Messer im Rücken“, „Ich nehm das mal“ | Fernkampf (IN), Handwerk (KL) |
| GE | Ausweichen, Beweglichkeit, Heimlichkeit, Geschwindigkeit | Nahkampf (KK) |
| KO | Ausdauer (in jedem Sinne), Lebenskraft, Gesundheit, Stur, Widerstandsfähig | none |
| KK | Haudrauf, Hebekraft, Durchschlagskraft | Nahkampf (GE) |

KO is the only attribute without a bridge.

## Wound rules (developer, for reference)

Wounds are mostly GM-adjudicated. The only fixed rules:

- Two small wounds equal one large wound.
- Three large wounds normally mean death.
- Lost limbs reduce a being's maximum LE.

There is **no fixed check penalty per wound**. Perks must not assume one: a
perk can scale a GM-imposed penalty (halve it, remove it) or work on the wound
count itself (e.g. raise the large-wound threshold, a natural KO theme).

## Karma (developer, for reference)

Two values, both already on the sheet (`Meta.karma`, `Meta.karmaGuthaben` in
`shared/src/types.ts`):

- **Karma** is the cap: the karmic energy a character has earned. Gained
  through good deeds in the sense of the hero's own deity (more rarely another
  god's), reduced for acting against them. It almost only rises. Planned for
  later: a link to the character's Priesterstufe.
- **Karma-Guthaben** is the spendable resource. It regenerates weekly
  (in-game) by a set amount, up to Karma. It pays for Liturgien and for asking
  a göttliche Intervention.
- **Liturgien** are still an open concept. **Göttliche Interventionen** are
  always at the GM's discretion.
- **Every character has Karma**, not only priests and believers.
- **Regeneration** happens every Monday (in-game). The amount depends on the
  Karma value: the more Karma, the smaller the weekly share, down to a minimum
  of 50 % of max Karma. Exact amounts are not known to the developer.

Rules for Karma perks (developer):

- They address faith and believers in general, never a single deity, even in
  a tree flavoured with specific gods.
- Allowed levers: lower Karma costs, more regeneration, more Karma gained.
- **Göttliche Interventionen stay untouched.** No perk changes their cost,
  chance or number.
- **Liturgien are not named** while the concept is open; a cost perk speaks of
  „Karmakosten“ in general.

## Ruf (developer, for reference)

`Meta.ruf` already exists. Reputation brings its own effects, so perks must
not duplicate „people know and invite the hero“:

- from **500 Ruf** a first title, based on the hero's personality, with a
  unique power,
- from **1000 Ruf** a second title,
- from **5000 Ruf** a third title.

## Other sheet values (for reference)

- **Schicksalspunkte** exist per character (`schicksalspunkteAktuell` /
  `schicksalspunkteMax`). They reset to their maximum every in-game day, through
  the GM's „Neuer Spieltag“ button on the group overview. NSC and companions
  have none.
- **Learning** caps progress at 20 % per Lerneinheit; perks that speed up
  learning keep that cap.
- **QS (Qualitätsstufen)** exist in Zeitenfall, but are not determined
  automatically by the app.
- **AsP and AsE** are synonyms; players use either. Perk texts may use both.

## Combat facts (developer, for reference)

- **Repeated defences** in one round get harder.
- **There is no outnumbering penalty.**
- **Movement:** 1 Feld = 1 Schritt = 1 point of Geschwindigkeit.
- **Passierschläge are not universal.** Only a being that has the matching
  ability can make one.
- **There is no encumbrance rule.** Neither load nor armour imposes
  Erschwernisse or slows a character, so no perk may reduce such penalties.
  (Traglast itself exists as a value.)
- **Being unnoticed exists, surprise rules do not.** A character can act
  unnoticed by an opponent, and perks may build on that. There is just no rule
  like „the surprised lose a round“.
- **Rough terrain** slows a character only at the GM's discretion.
- **Moving through fields occupied by opponents** costs nothing extra.
- **Area attacks** can usually be dodged, with an Erschwernis, because more
  distance has to be covered.
- **Shooting into a melee** hits an ally usually only on a Patzer; then a roll
  decides whom it hits.
- **Knocking down and pushing** exist as combat actions.
- **AU costs** exist for many actions. The most prominent: Blocken turns
  damage into AU damage.
- **Provisions** have no fixed rule; the table settles them by the time that
  has passed in the game.
- **Two-handed weapons in one hand** are normally not possible.

## Design guidelines

**What a perk may do** (mechanics that keep their value as the character grows):

- **Erschwernisse halbieren oder aufheben:** in general or from a named
  source (see "Flat Erleichterungen are weak at 20+" below).
- **Neuwurf:** limited re-rolls (per fight, day, week), at most one per roll;
  a Patzer may be re-rolled once too (see the Patzer rule).
- **Schwellen:** move the confirmation threshold for a critical success or a
  Patzer by **one** point (see the Patzer rule). Shifts never stack.
- **QS / Qualität:** better results instead of a higher chance.
- **Zeit, Kosten, Aktionen:** faster, cheaper, free actions.
- **Zugang:** make something possible that was not possible before.
- **Welt:** NSC attitude, reputation, contacts, prices, followers, morale of
  opponents.
- **Gruppe:** effects on allies. These scale with the group, not with the
  character's own numbers.
- **Basiswerte / Energien:** still allowed, in moderation. They stay relevant
  longer than TaW because they are not divided by 5.

**Stages are optional.** A perk has one to three stages, each costing one
point. Use stages only where the effect has a natural progression; a perk that
is complete as one effect stays single-stage.

**Strength follows the tier, not the stage count.** A perk's power is set by
the attribute progress its column demands: a single-stage 20+ perk is by
definition weaker than a single-stage 28+ perk, which is weaker than a 32+ one.
A single-stage perk is not measured against stage 1 of a staged perk; within
one column, staged and single-stage perks sit in the same power band. Rough
target: about a third of the Reguläre and Fortgeschrittene are
single-stage; the 32+ and 34+ tiers are single-stage by default.

**Flat Erleichterungen are weak at 20+** (developer). A check compares the
total of all dice against the Probe-Zahl, so with an attribute at 20+ a flat
+2 or +4 barely moves anything; +4 is about what the old +20 TaW did. Use
effects that scale with the situation instead:

- **halve or remove Erschwernisse** (in general, or from a named source:
  Furcht, Schmerz, Fremdheit, Dunkelheit …), since the GM's Erschwernis is
  what actually makes a high-level check fail,
- **re-rolls** (once per roll),
- **result overrides** („gilt als knapp gelungen“; never on a confirmed Patzer),
- **threshold shifts by one point**, QS, access, actions.

Flat modifiers stay fine on combat **rolls** against opponents (attack,
defence: a single d20 against a target around 15 to 20) and on NSC checks
(confirmed by the developer). **Flat damage bonuses do not**: high-level
characters deal 50 and more damage, so +6 vanishes. Damage perks scale
proportionally (a quarter more, half again) or work on armour or the wound
threshold instead.
The narrow-pass margin (`NARROW_PASS_MARGIN`) counts as a flat modifier too and
is no longer used.

**Where there are stages, they should change quality, not only quantity.** „wohlwollend /
großzügig / generös“ is better than „+1 / +2 / +3“. Where only a number
grows, it must be a number that matters at 20+.

**Mix per tree** (rough target for the 10 Reguläre): about a third combat, a
third out of combat (social, exploration, crafting), at least two world or
group effects, and at most two plain number perks.

**Hard rules from review** (developer, after the IN draft):

- **No weather effects.** Weather is rolled daily by a player; a perk can
  neither predict nor influence it. Reducing a penalty the weather causes is
  fine.
- **No situational niches.** A perk that only fires in rare conditions (one
  terrain, one kind of weather, which can stay calm for weeks, poisons and
  especially diseases) is too specific.
- **No deity names in perk names or effects.** Not every character follows
  the Twelve Gods. A tree keeps its deity association as flavour for design
  (the tags in the header lines), but what a player reads names no god.
- **There is no surprise mechanic.** No perk may reference a surprise round
  or „the surprised lose their turn“. Acting unnoticed by an opponent is fine
  (see "Combat facts").
- **Perks do not replace everyday checks.** Whatever a talent covers and scales
  with its TaW (Fährtensuche, Wildnisleben, Orientierung, Menschenkenntnis …)
  stays with the talent. A perk adds what no talent does.
- **Perks do not counter roleplay.** No lie detection, no revealing what an NSC
  thinks or wants. Social perks change the hero's own options, not the GM's
  information.
- **No „pro Szene“.** The term is too vague. Use concrete units: pro Kampf,
  täglich, wöchentlich, pro Gespräch, bis zum Verlassen des Ortes.
- **No immunity to Patzer (or to critical success).** At higher levels a
  confirmed Patzer is often the only way a check can still fail at all, so it
  is the GM's last lever. Allowed, symmetrically for Patzer and critical
  success:
  - a **one-time re-roll**, and
  - moving the confirmation threshold by **one point** (Patzer confirms at 11
    instead of 10; critical success at 9 instead of 10).

  Never allowed: anything that makes a Patzer impossible, converts it into a
  success, or stacks re-rolls on the same roll. Shown to players as one global
  rule: „Ein Wurf lässt sich durch Perks höchstens einmal wiederholen, auch ein
  Patzer. Der neue Wurf kann seinerseits wieder patzen.“ Re-roll perks
  therefore need no clause of their own. Re-rolling the confirmation roll
  counts as that one re-roll.
- **Threshold shifts never stack** (developer). Two perks that both move the
  same threshold on the same roll (e.g. *Sicherer Instinkt* and
  *Lieblingswaffe* on an attack) still move it by one point: the effect was
  bought twice. Shown to players as: „Perks verschieben die Schwelle für
  kritische Erfolge und Patzer höchstens um einen Punkt, auch wenn mehrere
  Perks das bewirken.“
- **Combat perks serve more than one fighting style.** A perk that only helps
  melee (or only ranged) belongs in a bridge for that style, not in a tree.

**Halbgöttlich (60) = one pick, two aspects:** a permanent trait and a great
act. Great acts carry no calendar limit; each is bounded by its own cost or
nature (collapse afterwards, GM consent, an hour of trance, once per crowd,
one stolen thing at a time, once per combat, a day's labour). Reaching 60 in one attribute takes
real specialisation, and 60 in both live trees is close to impossible
(developer), so these may change the world. The hard rules still hold (no
Patzer immunity, no deity names). Hidden until reached, like the 34+ tier.

**Heldenkraft = one pick, two aspects:** one usable in combat, one outside
combat (resolved earlier, see `perk-trees.md` §10).

**Format per perk:** name, theme, type (`berechnet` / `anzeige` / `aktiv`),
number of stages (`1 Stufe` / `2 Stufen` / `3 Stufen`), the effect as German
player text, optional design note, and its automation code („Auto: …“, see the
"Automation levels" appendix).

---

## Mut (Rondra / Praios)

Identity: the one who stands firm and makes others stand firm. Rondra brings
honourable combat and defiance, Praios brings truth, oath and order. Themes:
Psyche, Anführer, Beherrschung.

### 20+ Reguläre (10)

**Standhaft** · Beherrschung · `anzeige` · 3 Stufen · Auto: `B−` `T`
1. Furcht- und Schreckeffekte wirken nur halb so lange.
2. Zusätzlich sind ihre Erschwernisse halbiert.
3. Ein Furchteffekt kann den Helden nicht mehr zur Flucht oder Handlungsunfähigkeit zwingen; es bleiben nur Erschwernisse.

**Schmerzgrenze** · Beherrschung · `anzeige` · 3 Stufen · Auto: `B−` `T`
1. Erschwernisse, die durch Schmerz entstehen (Wunden, Folter, Gift, Verbrennung), sind halbiert.
2. Zusätzlich kann Folter dem Helden nichts abringen, was er nicht preisgeben will.
3. Erschwernisse durch Schmerz entfallen vollständig.

> Wounds carry no fixed penalty in Zeitenfall (see "Wound rules" below), so
> this perk works on whatever pain penalty the GM imposes, as a fraction.

**Trotz** · Beherrschung · `anzeige` · 1 Stufe · Auto: `B+`
Liegt die LE des Helden unter einem Viertel des Maximums, sind alle Erschwernisse auf seine Proben halbiert.

**Fels in der Brandung** · Psyche · `anzeige` · 3 Stufen · Auto: `T`
1. Der erste Psycheschaden eines Tages ist um ein Viertel verringert.
2. Um die Hälfte verringert.
3. Er entfällt vollständig.

**Mit gutem Beispiel** · Anführer · `anzeige` · 3 Stufen · Auto: `B−` `E`
Besteht der Held eine Mutprobe, gilt das auch für seine Verbündeten:
1. Erschwernisse auf ihre Probe gegen dieselbe Gefahr sind halbiert.
2. Sie entfallen.
3. Die Probe gilt für alle Verbündeten in Sichtweite als bestanden.

**Sammelruf** · Anführer · `aktiv`, 1x pro Kampf, kostet eine Aktion · 3 Stufen · Auto: `Z` `T`
Verbündete in Hörweite regenerieren Psyche: 1W6 / 2W6 / 3W6. Auf Stufe 3 endet zusätzlich bei jedem von ihnen ein Furchteffekt.

**Vorhut** · Rondra, Kampf · `anzeige` · 1 Stufe · Auto: `B+`
In der ersten Kampfrunde handelt der Held immer zuerst.

**Herausforderung** · Rondra, Kampf · `aktiv`, 1x pro Kampf · 3 Stufen · Auto: `Z` `B−`
Der Held fordert einen Gegner offen heraus. Bis zum Ende des Kampfes gilt für diesen Gegner:
1. Angriffe gegen andere Ziele als den Helden sind um 2 erschwert.
2. Um 4 erschwert.
3. Er muss den Helden angreifen, solange dieser steht. Gegner mit eigenem Willen dürfen sich mit einer Mutprobe einmal pro Runde widersetzen.

> A taunt: protects weaker party members and gives a front-line role that is
> not about damage.

**Ehrenwort** · Praios, Welt · `anzeige` · 3 Stufen · Auto: `T`
Ein ausdrücklich gegebenes Wort des Helden wird geglaubt:
1. von Gleichgestellten und Bekannten,
2. auch von Fremden und Misstrauischen,
3. auch vor Obrigkeit und Gericht, wo es als Beweis zählt.

Ein gebrochenes Ehrenwort hebt die Wirkung auf, bis die Spielleitung sie wieder zugesteht. Wie weit das Wort im Einzelfall trägt, liegt im Ermessen der Spielleitung.

**Ruf der Tapferkeit** · Welt · `anzeige` · 3 Stufen · Auto: `T`
Wo der Held bekannt ist, eilt ihm sein Ruf voraus:
1. Gesindel und Wegelagerer zögern; ein Angriff auf die Gruppe bleibt aus, wenn sie nicht klar überlegen sind.
2. Gegner mit geringer Moral fliehen, sobald der erste von ihnen fällt.
3. Solche Gegner suchen vor dem Kampf die Verhandlung oder legen die Waffen nieder.

> GM-adjudicated morale. Adds an effect on the world rather than on the sheet.

### 28+ Fortgeschrittene (5)

**Eiserner Wille** · Beherrschung · `anzeige` · 3 Stufen · Auto: `N` `Z` `T`
Gegen Beeinflussung (Beherrschungs- und Psychezauber, Einschüchterung, Verführung):
1. Einmal täglich darf eine misslungene Probe dagegen wiederholt werden.
2. Zweimal täglich.
3. Jede solche Beeinflussung verlangt vom Urheber zwei gelungene Proben statt einer.

**Todesverachtung** · Beherrschung, Kampf · `anzeige` · 3 Stufen · Auto: `T`
Fällt die LE auf 0, bleibt der Held noch handlungsfähig: 1 / 3 / 5 Aktionen lang. Erst danach greifen Ohnmacht und Todesschwelle.

**Feldherr** · Anführer · `aktiv`, 1x pro Runde, kostet eine Aktion · 3 Stufen · Auto: `Z` `B−`
Der Held koordiniert: Erschwernisse auf die nächste Probe von
1. einem Verbündeten,
2. zwei Verbündeten,
3. allen Verbündeten in Hörweite

sind halbiert.

**Bannerträger** · Anführer · `anzeige` · 2 Stufen · Auto: `T`
Solange der Held ein sichtbares Zeichen trägt (Banner, Wappen, Götterzeichen), gilt für Verbündete in Sichtweite:
1. Gruppenpsychemali sind halbiert.
2. Sie entfallen.

**Richtspruch** · Praios, Kampf · `anzeige` · 3 Stufen · Auto: `B−`
Gegen einen Gegner, der nachweislich gelogen, einen Eid gebrochen oder ein Unrecht begangen hat, das der Held bezeugt hat:
1. Der Schaden des Helden steigt um ein Viertel.
2. Zusätzlich sinkt seine Magieresistenz gegen Zauber des Helden um 5.
3. Der Schaden steigt um die Hälfte und die Magieresistenz sinkt um 10; das gilt auch gegen seine Gefolgsleute, die von dem Unrecht wussten.

### 32+ Meisterliche (3, single stage)

**Unbeugsam** · Beherrschung · `aktiv`, 1x täglich · 1 Stufe · Auto: `E` `Z`
Eine misslungene Probe des Helden gilt als knapp gelungen. Ein bestätigter Patzer bleibt ein Patzer.

**Der Eid** · Praios · `aktiv` · 1 Stufe · Auto: `T` `B−`
Der Held schwört vor Zeugen eine konkrete Aufgabe. Bis sie erfüllt ist, kann seine Psyche nicht unter die Hälfte ihres Maximums fallen, und Erschwernisse auf alle Proben, die der Aufgabe direkt dienen, sind halbiert. Ein gebrochener Eid kostet sofort die Hälfte der maximalen Psyche. Es ist immer nur ein Eid zugleich möglich.

> A narrative engine: the player proposes the oath, the GM approves it.

**Löwenherz** · Anführer · `anzeige` · 1 Stufe · Auto: `T`
Solange der Held steht und handlungsfähig ist, sind Verbündete in Hörweite gegen Furchteffekte immun.

### 34+ Heldenhaft (1, hidden until reached)

**Ruf zu den Waffen** · Heldenkraft · `aktiv`, 1x wöchentlich · Auto: `Z` `T`
- *Im Kampf:* Alle Verbündeten in Hörweite erhalten sofort eine zusätzliche Aktion, und alle Furcht- und Psycheeffekte auf ihnen enden.
- *Außerhalb des Kampfes:* Eine Ansprache bewegt eine ganze Menge (Dorf, Truppe, Schiffsbesatzung) zu einer Tat, die sie fürchtet, solange sie nicht offensichtlich in den Tod führt.

### 60 Halbgöttlich (1, hidden until reached)

**Lebende Legende** · Halbgöttlich · Auto: `T`
- *Dauerhaft:* Solange der Held steht, kann kein Verbündeter in Sichtweite durch Furcht handlungsunfähig werden, und die Psyche keines Verbündeten fällt unter ein Viertel ihres Maximums.
- *Letztes Gefecht:* Bis zum Ende eines Kampfes kann die LE des Helden nicht unter 1 fallen. Endet der Kampf, bricht er bewusstlos zusammen.

---

## Klugheit (Hesinde / Tsa)

Identity: the one who knows, plans and finds a way. Hesinde brings knowledge,
writing and teaching, Tsa brings invention and the unexpected solution. Themes:
Wissen, Sprache, Problemlösung. KL is naturally out-of-combat heavy; its combat
share comes from analysis and planning, not from hitting harder.

> Round 1 accepted (developer): ideas approved, some perks partly too strong.
> Needs a balancing pass later. Likely candidates: *Das habe ich gelesen*,
> *Kalkül*, *Vollkommene Einsicht*, *Belesen* stage 3.

### 20+ Reguläre (10)

**Belesen** · Wissen · `anzeige` · 3 Stufen · Auto: `B−` `T`
1. Erschwernisse auf Wissensproben sind halbiert.
2. Sie entfallen.
3. Zusätzlich liefert auch eine misslungene Wissensprobe eine Teilinformation, sofern sie kein Patzer war.

**Gedächtnispalast** · Wissen · `anzeige` · 3 Stufen · Auto: `T`
Einmal Gelesenes, Gehörtes oder Gesehenes kann der Held wortgetreu wiedergeben:
1. für einen Tag,
2. für eine Woche,
3. dauerhaft.

**Polyglott** · Sprache · `anzeige` · 3 Stufen · Auto: `T`
1. Bei einem Text in einer unbekannten, aber mit einer beherrschten Sprache verwandten Sprache erschließt der Held die grobe Bedeutung.
2. Nach einem Tag Zuhören ist eine einfache Verständigung in jeder Sprache möglich.
3. Nach einer Stunde Zuhören.

**Schriftgelehrter** · Sprache · `anzeige` · 1 Stufe · Auto: `B−`
Um ein Schriftstück zu prüfen (Entstehungszeit, Herkunft, Verfasser, Echtheit), genügt dem Helden ein kurzer Blick. Die Probe bleibt nötig, doch Erschwernisse durch Alter, Beschädigung oder fremde Schrift sind halbiert.

> Was automatic, including forgery detection: replaced a check and overrode
> *Fälscherhand* (FF), which itself requires a check.

**Schwachstelle** · Problemlösung, Kampf · `aktiv`, kostet eine Aktion · 3 Stufen · Auto: `B−` `T`
Der Held analysiert einen Gegner, den er seit mindestens einer Runde beobachtet:
1. Er erfährt eine Schwäche (verwundbare Stelle, Resistenz, Rüstungslücke).
2. Zusätzlich sind seine Angriffe gegen diesen Gegner um 2 erleichtert.
3. Die Erleichterung gilt auch für Verbündete, denen er die Schwäche mitteilt.

**Taktiker** · Kampf · `anzeige` · 1 Stufe · Auto: `B−`
Hatte die Gruppe vor einem Kampf Zeit, einen Plan des Helden zu hören, ist die Initiative aller, die ihm folgen, in der ersten Kampfrunde um 4 erhöht.

**Vorausgedacht** · Kampf · `aktiv`, 1x pro Kampf · 1 Stufe · Auto: `Z` `T`
Der Held darf eine bereits angesagte Aktion zurücknehmen und neu wählen, nachdem ein Gegner gehandelt hat.

**Lehrmeister** · Hesinde, Gruppe · `anzeige` · 3 Stufen · Auto: `T`
Wer eine Fähigkeit vom Helden lernt, gewinnt zusätzlichen Lernfortschritt (die Grenze von 20 % pro Lerneinheit gilt weiterhin):
1. +10 %,
2. +25 %,
3. +50 %.

> Hooks into the existing Lernfortschritt of abilities. A group perk: its value
> grows with the people around the hero, not with his own numbers.

**Archivar** · Hesinde, Welt · `anzeige` · 3 Stufen · Auto: `T`
1. Öffentliche Archive und Bibliotheken stehen dem Helden offen, auch ohne Stand oder Bezahlung.
2. Akademien und Tempelarchive gewähren Einsicht.
3. Gelehrte suchen von sich aus den Austausch und teilen auch Wissen, das sie sonst zurückhalten.

**Geistesfunke** · Tsa, Problemlösung · `aktiv`, 1x täglich · 1 Stufe · Auto: `Z` `T`
Eine Probe darf mit einem anderen, ungewöhnlichen Talent abgelegt werden, wenn der Held einen plausiblen Lösungsweg beschreibt, den die Spielleitung anerkennt.

> Creative access: rewards the player for thinking around a problem.

### 28+ Fortgeschrittene (5)

**Geistesblitz** · Wissen · `aktiv` · 3 Stufen · Auto: `N` `Z`
1. Einmal täglich darf eine misslungene Wissensprobe wiederholt werden.
2. Zweimal täglich.
3. Zusätzlich sind Erschwernisse auf die wiederholte Probe halbiert.

**Lagebild** · Kampf · `aktiv` · 2 Stufen · Auto: `Z` `T`
Zu Beginn einer Kampfrunde erfährt der Held die Absicht eines Gegners seiner Wahl (Ziel und Art der nächsten Aktion) und darf sie ohne Aktion an die Gruppe weitergeben:
1. 1x pro Kampf,
2. 2x pro Kampf.

> Was unlimited (every round), too strong (developer).

**Zunge der Völker** · Sprache · `anzeige` · 1 Stufe · Auto: `T`
In jeder beherrschten Sprache spricht der Held einen frei gewählten Dialekt so, dass er für Einheimische als einer der ihren gilt.

**Neuerer** · Tsa, Problemlösung · `anzeige` · 3 Stufen · Auto: `T`
Bei der Entwicklung von etwas Neuem (Rezept, Konstruktion, Zauberformel):
1. Die Entwicklungszeit sinkt um ein Viertel.
2. Um die Hälfte.
3. Zusätzlich gelingt der erste Versuch mit einer QS mehr.

**Lehrbuch** · Hesinde, Welt · `anzeige` · 1 Stufe · Auto: `T`
Der Held kann sein Wissen niederschreiben. Ein solches Werk wirkt für jeden Leser wie Unterricht beim Helden (einschließlich *Lehrmeister*) und kann verkauft, verschenkt oder einer Akademie überlassen werden.

### 32+ Meisterliche (3, single stage)

**Das habe ich gelesen** · Wissen · `aktiv`, 1x täglich · 1 Stufe · Auto: `Z` `T`
Der Held kennt die Antwort auf eine Wissensfrage, sofern sie irgendwo in der Welt niedergeschrieben steht. Die Spielleitung liefert die Information ohne Probe.

**Kalkül** · Kampf · `aktiv`, 1x pro Kampf · 1 Stufe · Auto: `Z` `B−`
Der Held plant eine Kampfrunde für die Gruppe: Alle Verbündeten handeln in dieser Runde in der von ihm bestimmten Reihenfolge, und jeder von ihnen darf in dieser Runde eine misslungene Probe wiederholen.

**Zweigleisig** · Problemlösung · `anzeige` · 1 Stufe · Auto: `T`
Der Held kann pro Runde eine zusätzliche rein geistige Handlung ausführen (Analyse, Wissensprobe, kurzer Befehl, Berechnung), ohne dass eine andere Handlung dadurch erschwert wird.

### 34+ Heldenhaft (1, hidden until reached)

**Vollkommene Einsicht** · Heldenkraft · `aktiv`, 1x wöchentlich · Auto: `Z` `T` `B−`
- *Im Kampf:* Für eine Runde kennt der Held alle gegnerischen Aktionen im Voraus. Angriffe gegen ihn und gegen Verbündete, die er warnt, sind in dieser Runde um 4 erschwert.
- *Außerhalb des Kampfes:* Eine Frage zu einem Rätsel, Geheimnis oder Problem beantwortet die Spielleitung wahrheitsgemäß und vollständig.

### 60 Halbgöttlich (1, hidden until reached)

**Erkenntnis** · Halbgöttlich · Auto: `E` `T`
- *Dauerhaft:* Eine misslungene Wissensprobe gilt für den Helden als knapp gelungen. Ein bestätigter Patzer bleibt ein Patzer.
- *Entdeckung:* Der Held legt eine Erkenntnis fest, die von da an in der Spielwelt wahr ist: eine Schwäche eines Wesens, ein vergessener Weg, die Wirkweise eines Artefakts. Die Spielleitung muss zustimmen und bestimmt den Rahmen.

---

## Intuition (Firun)

Identity: the one who notices first and trusts the gut. Firun brings the hunt,
wilderness and winter. Themes: Selbstwahrnehmung, Wahrnehmung, „Den Raum
lesen“. No perk grants a Gabe (Gefahreninstinkt, Magiegespür, Prophezeien,
Empathie stay out, decision 4). Strength deliberately a notch below the KL
draft.

> Round 2 (after review): Spurenleser, Jagdgemeinschaft (replaced talents),
> Wetterfühlig (weather is rolled), Witterung (no surprise mechanic), Lügen
> riechen and Das Unausgesprochene (counter roleplay) and Blindkampf (melee
> only) are gone. Nachtjäger moved to 32+ and got stronger.

### 20+ Reguläre (10)

**Den Raum lesen** · `anzeige` · 3 Stufen · Auto: `B−` `N`
Hat der Held einen Ort mit mehreren Personen eine Weile beobachtet, gilt für seine eigenen Gesellschaftsproben dort bis zum Verlassen des Ortes:
1. Erschwernisse auf die erste Probe sind halbiert.
2. Erschwernisse auf alle Proben sind halbiert.
3. Zusätzlich darf eine misslungene einmal wiederholt werden.

> Changes the hero's own options instead of handing over information, so it
> neither replaces Menschenkenntnis nor counters the GM's roleplay.

**Bauchgefühl** · `aktiv`, 1x täglich · 1 Stufe · Auto: `Z` `T`
Der Held fragt die Spielleitung, ob eine geplante Handlung eine gute Idee ist. Die Antwort lautet „gutes Gefühl“, „schlechtes Gefühl“ oder „unklar“.

> From the PDF author's own note on *Vorhersehung* („Bauchgefühl“). Kept
> vague on purpose so it never replaces play.

**Körpergespür** · Selbstwahrnehmung · `anzeige` · 3 Stufen · Auto: `T`
Der Held erkennt an sich selbst genau
1. Art und Schwere seiner Verletzungen,
2. zusätzlich Vergiftungen und Krankheiten samt ihrem Verlauf,
3. zusätzlich jede Beeinflussung seines Geistes (Zauber, Wahn), auch wenn sie unbemerkt wirken soll.

**Trugbilder durchschauen** · Wahrnehmung · `anzeige` · 2 Stufen · Auto: `N` `Z` `B−`
1. Einmal täglich darf eine misslungene Probe gegen eine Illusion wiederholt werden.
2. Zusätzlich sind Erschwernisse durch Illusionen für den Helden halbiert.

**Augenmaß** · Wahrnehmung · `anzeige` · 1 Stufe · Auto: `T`
Entfernungen, Höhen, Gewichte und Mengen schätzt der Held auf einen Blick genau ein.

**Gegner lesen** · Kampf · `anzeige` · 2 Stufen · Auto: `B−`
Gegen einen Gegner, mit dem der Held schon kämpft, sind seine Verteidigungen um 2 erleichtert:
1. ab der dritten Kampfrunde,
2. ab der zweiten Kampfrunde.

**Instinktive Abwehr** · Kampf · `anzeige` · 1 Stufe · Auto: `B−`
Erschwernisse auf Verteidigungen gegen Angriffe von hinten oder aus dem Verborgenen sind halbiert.

> Works on whatever penalty the GM sets, like *Schmerzgrenze*.

**Reflex** · Kampf · `aktiv`, 1x pro Kampf · 1 Stufe · Auto: `N` `Z`
Eine misslungene Verteidigung darf wiederholt werden.

**Warnruf** · Gruppe, Kampf · `aktiv`, ohne Aktion · 2 Stufen · Auto: `N` `Z`
Ein Verbündeter in Hörweite darf eine misslungene Verteidigung wiederholen:
1. 1x pro Kampf,
2. 2x pro Kampf.

**Leichter Schlaf** · Wahrnehmung · `anzeige` · 2 Stufen · Auto: `T`
1. Nähert sich im Schlaf Gefahr in Hörweite, wacht der Held auf.
2. Zusätzlich ist er sofort voll handlungsfähig und kann die Gruppe ohne eigene Aktion wecken.

### 28+ Fortgeschrittene (5)

**Vorahnung** · Kampf · `anzeige` · 1 Stufe · Auto: `B−`
In der ersten Kampfrunde sind alle Angriffe gegen den Helden um 2 erschwert.

**Zweiter Blick** · Wahrnehmung · `aktiv` · 3 Stufen · Auto: `N` `Z`
1. Einmal täglich darf eine misslungene Wahrnehmungsprobe wiederholt werden.
2. Zweimal täglich.
3. Zusätzlich sind Erschwernisse auf die wiederholte Probe halbiert.

**Sicherer Instinkt** · `anzeige` · 1 Stufe · Auto: `P`
Bei Wahrnehmungs- und Kampfproben bestätigt sich eine einzelne 1 schon ab 9 statt ab 10 als kritischer Erfolg.

> Uses the confirmation threshold from `dice.ts`.

**In sich ruhen** · Selbstwahrnehmung · `aktiv` · 3 Stufen · Auto: `Z` `T`
Der Held unterdrückt einen Zustand an sich selbst (Rausch, Übelkeit, Wahn, Erschöpfung) für eine Stunde:
1. 1x wöchentlich,
2. 1x täglich,
3. 2x täglich.

Der Zustand kehrt danach zurück; er wird nur aufgeschoben, nicht geheilt.

**Ruhender Pol** · Wahrnehmung · `anzeige` · 2 Stufen · Auto: `B−`
Erschwernisse auf Wahrnehmungsproben durch Ablenkung, Lärm und Kampfgetümmel sind
1. halbiert,
2. aufgehoben.

> Replaces *Winterkind* (weather niche).

### 32+ Meisterliche (3, single stage)

**Nachtjäger** · Firun, Kampf · `anzeige` · 1 Stufe · Auto: `B−`
Erschwernisse durch Dunkelheit entfallen für Wahrnehmung und Kampf vollständig, im Nah- wie im Fernkampf. Gegen unsichtbare Gegner, die der Held hören oder riechen kann, sind sie halbiert.

**Spurlos** · Firun · `anzeige` · 1 Stufe · Auto: `T`
Wählt der Held den Weg, lässt sich die Gruppe nur noch mit magischen Mitteln verfolgen, in der Wildnis wie in Städten.

**Zuvorkommen** · Kampf · `aktiv`, 1x pro Kampf · 1 Stufe · Auto: `Z` `T`
Nachdem ein Gegner seine Aktion angesagt hat, darf der Held sofort vor ihm handeln.

### 34+ Heldenhaft (1, hidden until reached)

**Sechster Sinn** · Heldenkraft · `aktiv`, 1x wöchentlich · Auto: `Z` `T`
- *Im Kampf:* Eine Runde lang darf der Held jeden Angriff gegen sich abwehren, ohne dass weitere Abwehren dadurch erschwert werden.
- *Außerhalb des Kampfes:* Der Held spürt Richtung und ungefähre Entfernung einer Person, eines Ortes oder eines Gegenstands, den er sucht und schon einmal gesehen hat.

### 60 Halbgöttlich (1, hidden until reached)

**Zeitblick** · Halbgöttlich · Auto: `T`
- *Dauerhaft:* Unsichtbarkeit und Illusionen wirken nicht auf den Helden; er sieht, was wirklich da ist.
- *Blick durch die Zeit:* Nach einer Stunde ungestörter Versenkung sieht der Held, was an seinem Ort geschehen ist (bis zu einem Menschenalter zurück), oder was dort in den nächsten Stunden droht. Die Spielleitung beschreibt das Gesehene.

---

## Charisma (Travia / Rahja)

Identity: the one people gather around. Travia brings hearth, hospitality and
loyalty, Rahja brings beauty, art and joy. Themes: Soziales, Glaube,
Ausstrahlung. Social talents (Überreden, Betören, Etikette, Menschenkenntnis …)
keep their own work; CH perks change the hero's options around them and never
dictate what an NSC thinks. Empathie and Tierempathie stay out (decision 4).

### 20+ Reguläre (10)

**Gewinnende Art** · Soziales · `anzeige` · 2 Stufen · Auto: `B−`
Erschwernisse auf Gesellschaftsproben durch Standesunterschied, fremde Kultur oder Sprachbarriere sind
1. halbiert,
2. aufgehoben.

**Zweiter Anlauf** · Soziales · `aktiv` · 2 Stufen · Auto: `N` `Z`
Schlägt der Held in einem Gespräch einen neuen Weg ein, darf er eine misslungene Gesellschaftsprobe wiederholen:
1. 1x täglich,
2. 1x pro Gespräch.

**Frohnatur** · Rahja · `berechnet` · 3 Stufen · Auto: `W`
Die maximale Psyche steigt um ein Zehntel / ein Fünftel / ein Viertel.

> Proportional like *Zäh* (KO), so the neutral *Seelenstärke* can stay
> measurably below it.

**Gastrecht** · Travia, Welt · `anzeige` · 3 Stufen · Auto: `T`
Wo der Held um Obdach bittet, findet die Gruppe Aufnahme:
1. in Gasthäusern, auch wenn sie eigentlich voll sind,
2. auch bei einfachen Leuten für eine Nacht,
3. auch auf Höfen und Burgen, unter dem Schutz des Gastrechts.

**Herdfeuer** · Travia, Gruppe · `aktiv`, bei einer Rast · 3 Stufen · Auto: `T`
Richtet der Held bei einer Rast ein gemeinsames Mahl oder Lagerfeuer aus, fällt die Regeneration aller Energien (LE, AU, AsE, Psyche) für alle Teilnehmer um ein Zehntel / ein Fünftel / ein Drittel höher aus.

**Beistand** · Glaube, Gruppe · `aktiv`, ohne Aktion · 2 Stufen · Auto: `N` `Z`
Ein Verbündeter in Hörweite darf eine misslungene Probe gegen Furcht, Verzweiflung oder Beeinflussung wiederholen:
1. 1x täglich,
2. 2x täglich.

**Spott** · Ausstrahlung, Kampf · `aktiv`, 1x pro Kampf, kostet eine Aktion · 3 Stufen · Auto: `Z` `B−`
Der Held reizt einen Gegner bis aufs Blut. Dessen nächste Verteidigung ist
1. um 2 erschwert,
2. um 4 erschwert,
3. um 4 erschwert, und das gilt für alle Gegner, die ihn hören und verstehen.

> Helps every fighting style in the group, since anyone can exploit the opening.

**Schlachtgesang** · Rahja, Kampf · `aktiv`, 1x pro Kampf, kostet eine Aktion · 3 Stufen · Auto: `Z` `B−`
Singt, spielt oder ruft der Held den Takt vor, sind Erschwernisse durch Furcht, Schmerz und Erschöpfung für alle Verbündeten in Hörweite halbiert:
1. für drei Kampfrunden,
2. für fünf Kampfrunden,
3. bis zum Ende des Kampfes.

**Parlamentär** · Soziales, Kampf · `anzeige` · 1 Stufe · Auto: `B−`
Reden kostet den Helden im Kampf keine Aktion, und seine Gesellschaftsproben während eines Kampfes sind nicht durch das Kampfgeschehen erschwert.

> Reworked: the first draft paused all opponents for a round, an area stun.

**Fromm** · Glaube · `anzeige` · 3 Stufen · Auto: `T`
Die wöchentliche Regeneration des Karma-Guthabens fällt um ein Zehntel / ein Fünftel / ein Drittel höher aus (höchstens bis zum Karma).

### 28+ Fortgeschrittene (5)

**Glanzvoller Auftritt** · Ausstrahlung · `anzeige` · 1 Stufe · Auto: `E`
Misslingt die erste Gesellschaftsprobe des Helden an einem Ort, an dem er neu ist, gilt sie als knapp gelungen. Ein bestätigter Patzer bleibt ein Patzer.

> Replaces *Bekannte Größe*, whose effects the Ruf titles already cover.

**Glückliche Fügung** · Soziales · `anzeige` · 2 Stufen · Auto: `P`
Bei Gesellschaftsproben
1. bestätigt sich eine einzelne 1 schon ab 9 als kritischer Erfolg,
2. zusätzlich bestätigt sich eine 20 erst ab 11 als Patzer.

**Seelenhirte** · Glaube · `aktiv` · 3 Stufen · Auto: `Z` `T`
Der Held schiebt einen Zustand bei einer anderen Person (Furcht, Verzweiflung, Wahn) für eine Stunde auf:
1. 1x wöchentlich,
2. 1x täglich,
3. 2x täglich.

Der Zustand kehrt danach zurück; er wird nur aufgeschoben, nicht geheilt.

> Counterpart to *In sich ruhen* (IN), which works on the hero himself.

**Demut** · Glaube · `anzeige` · 3 Stufen · Auto: `T`
Alle Karmakosten des Helden sinken um ein Zehntel / ein Fünftel / ein Drittel.

**Ehrenvoller Ausweg** · Soziales, Kampf · `aktiv`, 1x pro Kampf · 1 Stufe · Auto: `Z` `B−`
Bietet der Held einem Gegner mit eigenem Willen die Aufgabe an, ist dessen Mutprobe, um weiterzukämpfen, um 4 erschwert.

> Gives the GM a mechanical lever instead of dictating the outcome.

### 32+ Meisterliche (3, single stage)

**Unvergesslich** · Ausstrahlung, Welt · `anzeige` · 1 Stufe · Auto: `T`
Wer dem Helden einmal begegnet ist, erinnert sich an ihn und an seine Worte. Bei einem Wiedersehen ist die Begegnung mindestens so freundlich wie der letzte Abschied, sofern seither nichts zwischen ihnen vorgefallen ist. Im Einzelfall entscheidet die Spielleitung.

**Fürsprecher** · Soziales, Gruppe · `aktiv`, 1x täglich · 1 Stufe · Auto: `Z` `T`
Muss ein Verbündeter eine Gesellschaftsprobe ablegen, darf der Held für ihn einspringen und die Probe selbst ablegen, auch wenn er nicht angesprochen war.

> Replaces *Bund*, which belongs to a future Travia Liturgie rather than a perk.

**Seite an Seite** · Gruppe, Kampf · `aktiv`, 1x pro Kampf · 1 Stufe · Auto: `Z` `B−`
Der Held und ein Verbündeter handeln in einer Runde gemeinsam. Erschwernisse auf ihre Proben dieser Runde entfallen, und jeder darf eine misslungene Probe wiederholen, gleich ob im Nah-, Fern- oder Zauberkampf.

### 34+ Heldenhaft (1, hidden until reached)

**Bannender Glanz** · Heldenkraft · `aktiv`, 1x wöchentlich · Auto: `Z` `T`
- *Im Kampf:* Für eine Runde greift kein Gegner mit eigenem Willen an, der den Helden sehen kann; sie sind von ihm gebannt.
- *Außerhalb des Kampfes:* Zwei verfeindete Parteien setzen sich für einen Tag an einen Tisch und lassen die Waffen ruhen. Ob sie sich einigen, bleibt offen.

### 60 Halbgöttlich (1, hidden until reached)

**Gründer** · Halbgöttlich · Auto: `T`
- *Dauerhaft:* Um den Helden bildet sich eine Gemeinschaft (Orden, Bund, Gefolgschaft, Dorf), die seine Ziele teilt und in seiner Abwesenheit in seinem Sinne handelt. Sie besteht über seinen Tod hinaus. Größe und Mittel bestimmt die Spielleitung nach dem Lauf des Spiels.
- *Ruf an die Vielen:* Eine ganze Menge (Stadt, Heer, Volksversammlung) hört den Helden an und wendet sich ihm um eine Stufe freundlicher zu. Wie weit das trägt, bestimmt die Spielleitung. Jede Menge lässt sich nur einmal so ansprechen.

---

## Fingerfertigkeit (Phex)

Identity: quick hands, in a fight and in someone else's pocket. Phex brings
thieves, tricksters and traders. Themes: Gaukeleien, Koordination, „Bamm,
Messer im Rücken“, „Ich nehm das mal“. The FF talents (Taschendiebstahl,
Schlösserknacken, Falschspiel, Gaukeleien, Feinmechanik) keep their checks;
the perks add speed, access and combat use around them.

### 20+ Reguläre (10)

**Hinterhältig** · „Messer im Rücken“, Kampf · `anzeige` · 3 Stufen · Auto: `B−`
Angriffe gegen einen Gegner, der dem Helden den Rücken zukehrt oder ihn nicht bemerkt hat, im Nah- wie im Fernkampf:
1. Der Schaden steigt um ein Viertel.
2. Der Schaden steigt um die Hälfte.
3. Der Schaden steigt um die Hälfte, und die Rüstung des Gegners zählt nur halb.

**Lange Finger** · „Ich nehm das mal“, Kampf · `aktiv`, ersetzt einen Angriff · 3 Stufen · Auto: `T`
Statt anzugreifen entwendet der Held einem Gegner in direktem Kontakt einen Gegenstand (der Gegner darf sich verteidigen):
1. Lose Getragenes (Beutel, Schlüssel, Amulett),
2. auch Befestigtes (Gürteltasche, Scheide samt Waffe, Trankgürtel),
3. auch die Waffe aus der Hand.

**Zuwurf** · Koordination, Gruppe · `anzeige` · 1 Stufe · Auto: `T`
Einmal pro Runde wirft oder fängt der Held einen Gegenstand (Waffe, Trank, Seil) ohne Aktion, an einen Verbündeten oder von ihm in Wurfweite.

**Schnelle Hände** · Koordination, Kampf · `anzeige` · 1 Stufe · Auto: `T`
Einmal pro Runde kostet es keine Aktion, eine Waffe zu ziehen oder zu wechseln oder einen Gegenstand aus Gürtel oder Beutel zu nehmen.

**Versteckte Taschen** · „Ich nehm das mal“ · `anzeige` · 3 Stufen · Auto: `T`
Bei einer Durchsuchung bleiben am Körper des Helden 1 / 2 / 3 kleine Gegenstände (Münze, Dietrich, Phiole, Wurfmesser) unentdeckt, sofern ohne Magie gesucht wird.

**Goldene Finger** · Phex · `anzeige` · 1 Stufe · Auto: `P`
Bei Proben auf Taschendiebstahl, Schlösserknacken, Falschspiel, Gaukeleien und Feinmechanik bestätigt sich eine einzelne 1 schon ab 9 als kritischer Erfolg.

**Dietrichkunst** · „Ich nehm das mal“ · `anzeige` · 3 Stufen · Auto: `T`
1. Schlösser öffnet der Held in der halben Zeit.
2. In einem Viertel der Zeit.
3. Zusätzlich genügt ihm improvisiertes Werkzeug (Draht, Haarnadel) ohne Erschwernis.

**Hehlerkontakte** · Phex, Welt · `anzeige` · 3 Stufen · Auto: `T`
In jeder größeren Stadt findet der Held einen Hehler, der
1. Diebesgut zu einem Viertel seines Werts abnimmt,
2. zur Hälfte seines Werts,
3. zusätzlich Verbotenes oder Seltenes auf Bestellung beschafft.

**Fälscherhand** · Phex · `anzeige` · 3 Stufen · Auto: `T`
Dem Helden genügt ein kurzer Blick auf ein Vorbild, um es später nachzuahmen. Die Nachbildung selbst verlangt weiterhin eine Probe. Möglich sind
1. Handschriften,
2. auch Siegel und Wappen,
3. auch amtliche Dokumente samt Prüfzeichen.

**Helfende Hand** · Koordination, Gruppe · `anzeige` · 2 Stufen · Auto: `B−`
Hilft der Held einem Verbündeten bei einer Handwerks- oder Fingerfertigkeitsprobe, sind Erschwernisse auf dessen Probe
1. halbiert,
2. aufgehoben.

### 28+ Fortgeschrittene (5)

**Entwinden** · Kampf · `aktiv` · 2 Stufen · Auto: `Z` `T`
Gelingt dem Helden die Verteidigung gegen einen Angriff mit einer Waffe, entwindet er dem Gegner die Waffe:
1. 1x pro Kampf,
2. 2x pro Kampf.

**Meuchler** · „Messer im Rücken“, Kampf · `anzeige` · 1 Stufe · Auto: `T`
Gegen einen Treffer des Helden, den der Gegner nicht bemerkt hat, ist dessen Wundschwelle halbiert.

**Sand in die Augen** · Gaukeleien, Kampf · `aktiv`, ohne Aktion · 2 Stufen · Auto: `Z` `B−`
Der Held blendet einen Gegner in Wurfweite mit Sand, Staub, einem Mantel oder einem Taschenspielertrick. Bis zum Ende der Runde sind alle Angriffe gegen diesen Gegner um 2 erleichtert und seine eigenen Angriffe um 2 erschwert:
1. 1x pro Kampf,
2. 2x pro Kampf.

> Replaces *Flinker Rückzug*, which only mattered against beings with the
> Passierschlag ability. Helps every fighting style in the group.

**Notbehelf** · Koordination · `anzeige` · 2 Stufen · Auto: `B−`
Erschwernisse durch schlechtes Werkzeug sind bei Handwerks- und Fingerfertigkeitsproben (ansatzweise brauchbares Werkzeug muss vorhanden sein)
1. halbiert,
2. aufgehoben.

**Spielerglück** · Phex · `aktiv`, 1x pro Spiel · 1 Stufe · Auto: `N` `Z`
Bei einem Glücksspiel darf der Held einen eigenen Wurf wiederholen.

### 32+ Meisterliche (3, single stage)

**Zweite Hand** · Koordination, Kampf · `anzeige` · 1 Stufe · Auto: `T`
Der Held hat pro Runde eine zusätzliche Aktion, die nur zum Hantieren dient: einen Trank trinken, nachladen, einen Gegenstand nehmen, werfen oder übergeben.

**Unauffindbar** · „Ich nehm das mal“ · `anzeige` · 1 Stufe · Auto: `T`
Ein Gegenstand, den der Held versteckt hat, wird ohne magische Mittel nicht gefunden.

**Schattengriff** · Phex · `aktiv`, 1x täglich · 1 Stufe · Auto: `Z` `T`
Eine Handgreiflichkeit vor den Augen anderer (etwas einstecken, vertauschen, in einen Becher geben) bleibt unbemerkt, solange niemand gezielt auf den Helden achtet.

### 34+ Heldenhaft (1, hidden until reached)

**Schneller als der Blick** · Heldenkraft · `aktiv`, 1x wöchentlich · Auto: `Z` `T`
- *Im Kampf:* Für eine Runde erhält der Held zwei zusätzliche Aktionen. In der folgenden Runde hat er keine.
- *Außerhalb des Kampfes:* Ein Gegenstand, den der Held sehen kann, gelangt unbemerkt in seinen Besitz. Er muss in eine Hand passen, darf von niemandem gehalten werden und weder gesichert (angekettet, verschlossen, bewacht) noch magisch oder geweiht sein.

### 60 Halbgöttlich (1, hidden until reached)

**Dieb des Unfassbaren** · Halbgöttlich · Auto: `T`
- *Dauerhaft:* Nichts, was der Held am Körper trägt, kann ihm gegen seinen Willen genommen werden, auch nicht durch Magie.
- *Der große Griff:* Durch Berührung stiehlt der Held etwas Unfassbares: eine Erinnerung oder eine Fähigkeit bzw. einen Zauber, den das Opfer eine Woche lang nicht einsetzen kann, während der Held ihn in dieser Zeit beherrscht. Der Held hält immer nur eine Beute zugleich: Der nächste Griff gelingt erst, wenn die vorige verbraucht, zurückgegeben oder zurückgekehrt ist.

---

## Gewandtheit (Efferd)

Identity: never where the blow lands. Efferd brings water, wind and the
restless motion of the sea. Themes: Ausweichen, Beweglichkeit, Heimlichkeit,
Geschwindigkeit. The movement talents (Akrobatik, Klettern, Schleichen, Sich
verstecken, Schwimmen, Körperbeherrschung) keep their checks; the perks remove
specific Erschwernisse, add movement and turn dodging into a weapon.

### 20+ Reguläre (10)

**Ausweichserie** · Ausweichen, Kampf · `anzeige` · 2 Stufen · Auto: `B−`
Erschwernisse für jedes weitere Ausweichen in derselben Runde sind
1. halbiert,
2. aufgehoben.

**Blitzreflexe** · Geschwindigkeit, Kampf · `berechnet` · 3 Stufen · Auto: `W`
Initiative +1 / +2 / +3.

> Replaces *Schritt zur Seite*: dodging already moves a character, by a
> distance that depends on several factors.

**Abrollen** · Beweglichkeit · `anzeige` · 3 Stufen · Auto: `T`
1. Fallschaden ist um ein Viertel verringert.
2. Um die Hälfte verringert.
3. Um drei Viertel verringert.

**Schlangenmensch** · Beweglichkeit · `anzeige` · 2 Stufen · Auto: `T`
Der Held zwängt sich durch Öffnungen, die
1. kaum schulterbreit sind,
2. nur so groß wie sein Kopf sind.

**Leichtfüßig** · Geschwindigkeit · `anzeige` · 2 Stufen · Auto: `B−`
Verlangsamt unwegsames Gelände (Geröll, Morast, Unterholz, Schnee) den Helden nach Ermessen der Spielleitung, ist der Geschwindigkeitsverlust
1. halbiert,
2. aufgehoben.

**Sprinter** · Geschwindigkeit · `berechnet` · 2 Stufen · Auto: `W`
Geschwindigkeit +1 / +2.

**Fließende Bewegung** · Geschwindigkeit, Kampf · `anzeige` · 1 Stufe · Auto: `T`
Der Held darf seine Bewegung in einer Runde vor und nach seiner Aktion aufteilen.

**Schattenschritt** · Heimlichkeit, Kampf · `anzeige` · 2 Stufen · Auto: `T`
Nach einem Angriff aus dem Verborgenen (Nah- oder Fernkampf) darf sich der Held ohne Aktion bewegen:
1. um ein Feld,
2. um zwei Felder.

> Replaces *Lautlos*: there is no armour encumbrance rule.

**Sprungkraft** · Beweglichkeit · `anzeige` · 2 Stufen · Auto: `T`
Die Weite und Höhe, die der Held springen kann, steigt um ein Viertel / die Hälfte.

> Replaces *Leichtes Gepäck* (no load rule), which had replaced *Seebein*.

**Seilschaft** · Beweglichkeit, Gruppe · `anzeige` · 2 Stufen · Auto: `B−`
Verbündete, die einer Kletter- oder Kriechroute folgen, die der Held vorgegeben und gesichert hat, haben auf ihre Proben
1. halbierte Erschwernisse,
2. keine Erschwernisse.

### 28+ Fortgeschrittene (5)

**Gegenstoß** · Ausweichen, Kampf · `anzeige` · 2 Stufen · Auto: `B−`
Nach einem gelungenen Ausweichen ist der nächste Angriff des Helden gegen diesen Gegner
1. um 2 erleichtert,
2. um 4 erleichtert.

**Mitreißen** · Ausweichen, Gruppe, Kampf · `aktiv`, ohne Aktion · 2 Stufen · Auto: `Z` `T`
Wird ein Verbündeter in direktem Kontakt angegriffen, darf der Held an seiner Stelle ausweichen und ihn mit sich aus der Gefahr reißen. Gelingt das Ausweichen, verfehlt der Angriff beide. Misslingt es, trifft der Angriff den Verbündeten wie vorgesehen; der Held bleibt unverletzt, das Ausweichen zählt aber als seine Verteidigung in dieser Runde (weitere Verteidigungen werden entsprechend schwerer).
1. 1x pro Kampf,
2. 2x pro Kampf.

> Replaces *Unerreichbar*: there is no outnumbering penalty to reduce.

**Spurt** · Geschwindigkeit · `aktiv`, 1x pro Kampf · 1 Stufe · Auto: `Z` `T`
Der Held bewegt sich in einer Runde doppelt so weit, ohne dafür eine Aktion aufzuwenden.

**Zweiter Schatten** · Heimlichkeit · `aktiv`, 1x täglich · 1 Stufe · Auto: `N` `Z`
Eine misslungene Probe auf Schleichen oder Sich verstecken darf wiederholt werden.

**Aus der Schusslinie** · Ausweichen, Kampf · `anzeige` · 2 Stufen · Auto: `B−`
Erschwernisse beim Ausweichen vor Flächenangriffen (Feueratem, Explosion, Flächenzauber) sind
1. halbiert,
2. aufgehoben.

> Replaces *Sturmläufer*: weather can stay calm for weeks, so a weather perk
> may never fire.

### 32+ Meisterliche (3, single stage)

**Ausweichkünstler** · Ausweichen, Kampf · `anzeige` · 1 Stufe · Auto: `T`
Gelingt dem Helden ein Ausweichen mit kritischem Erfolg, trifft er diesen Gegner sofort und ohne Aktion: Der Gegenangriff braucht keine Probe und lässt sich nicht verteidigen.

**Nicht zu fassen** · Beweglichkeit, Kampf · `anzeige` · 1 Stufe · Auto: `T`
Festhalten, Umklammern, Netze und Fesseln halten den Helden nicht: Er befreit sich ohne Probe und ohne Aktion. Magische Effekte, die ihn festhalten oder seine Bewegung verhindern, wirken nur halb so lange.

> Replaces *Durch die Reihen*: moving through opponents costs nothing extra,
> so only a Passierschlag niche was left. Also the answer to *Klammern*
> (bridge Nahkampf).

**Schattenhaft** · Heimlichkeit, Kampf · `anzeige` · 1 Stufe · Auto: `B−`
Bei schlechter Sicht (Dämmerung, Nebel, Rauch, Dunkelheit) sind alle Angriffe gegen den Helden um 4 erschwert.

### 34+ Heldenhaft (1, hidden until reached)

**Wie Wasser** · Heldenkraft · `aktiv`, 1x wöchentlich · Auto: `Z` `T`
- *Im Kampf:* Eine Runde lang verfehlen alle Fernangriffe den Helden und einen Verbündeten in direktem Kontakt, und Nahkampfangriffen darf der Held ohne jede Erschwernis beliebig oft ausweichen.
- *Außerhalb des Kampfes:* Der Held überwindet ein Hindernis, das sonst unüberwindbar wäre: einen Abgrund bis zehn Schritt, eine glatte Steilwand oder einen reißenden Fluss.

### 60 Halbgöttlich (1, hidden until reached)

**Zwischen den Herzschlägen** · Halbgöttlich · Auto: `Z` `T`
- *Dauerhaft:* Der Held hat in jeder Kampfrunde eine zusätzliche Aktion.
- *Ortswechsel (1x pro Kampf, außerhalb von Kämpfen beliebig):* Ohne Aktion steht der Held an einem anderen Ort in Sichtweite, ohne den Raum dazwischen zu durchqueren.

---

## Konstitution (Peraine / Boron)

Identity: the one who is still standing at the end. Peraine brings health and
healing, Boron brings sleep and the threshold of death. Themes: Ausdauer (in
jedem Sinne), Lebenskraft, Gesundheit, Stur, Widerstandsfähig. KO has no
bridge. Values that grow with the character (LE, Wundschwelle, damage) scale
proportionally, per the damage rule.

### 20+ Reguläre (10)

**Zäh** · Lebenskraft · `berechnet` · 3 Stufen · Auto: `W`
Die maximale LE steigt um ein Zehntel / ein Fünftel / ein Viertel.

**Dickes Fell** · Widerstandsfähig, Kampf · `berechnet` · 2 Stufen · Auto: `W`
Die Wundschwelle steigt um ein Viertel / die Hälfte.

**Langer Atem** · Ausdauer · `anzeige` · 3 Stufen · Auto: `T`
Die AU-Kosten aller Handlungen sinken um ein Zehntel / ein Fünftel / ein Viertel.

**Zweite Luft** · Ausdauer, Kampf · `aktiv`, 1x pro Kampf, ohne Aktion · 1 Stufe · Auto: `Z` `T`
Der Held regeneriert sofort ein Viertel seiner maximalen AU.

**Nicht kleinzukriegen** · Stur, Kampf · `aktiv`, ohne Aktion · 2 Stufen · Auto: `Z` `T`
Verursacht ein Treffer eine große Wunde, darf der Held sie zu einer kleinen herabstufen:
1. 1x pro Kampf,
2. 2x pro Kampf.

> Works with the fixed wound rule (two small = one large, three large are
> normally death).

**Bollwerk** · Widerstandsfähig, Kampf · `anzeige` · 2 Stufen · Auto: `B−`
Erschwernisse für jedes weitere Blocken in derselben Runde sind
1. halbiert,
2. aufgehoben.

> Counterpart to *Ausweichserie* (GE) for blocking. Moved here from KK; KK
> took *Standfest* in exchange.

**Abschütteln** · Gesundheit · `anzeige` · 3 Stufen · Auto: `T` `B−`
Körperliche Zustände (Benommenheit, Übelkeit, Blutung, Betäubung)
1. halten nur halb so lange an,
2. nur ein Viertel so lange,
3. zusätzlich sind ihre Erschwernisse halbiert.

> Replaces *Robuste Gesundheit*: poisons and diseases are rare at this table.

**Schnelle Genesung** · Peraine, Lebenskraft · `anzeige` · 3 Stufen · Auto: `T`
1. Die natürliche Regeneration von LE fällt um ein Viertel höher aus.
2. Zusätzlich heilen kleine Wunden in der halben Zeit.
3. Zusätzlich heilen auch große Wunden in der halben Zeit.

**Tiefer Schlaf** · Boron · `anzeige` · 1 Stufe · Auto: `T`
Dem Helden genügt die Hälfte der üblichen Schlafzeit, um ausgeruht zu sein.

**Marschtakt** · Ausdauer, Gruppe · `anzeige` · 1 Stufe · Auto: `B−`
Marschiert die Gruppe im Tempo des Helden, sind Erschwernisse durch Erschöpfung für alle halbiert.

### 28+ Fortgeschrittene (5)

**Kraftreserve** · Ausdauer · `anzeige` · 1 Stufe · Auto: `T`
Ist die AU des Helden erschöpft, darf er stattdessen LE aufwenden, um weiterzumachen, Punkt für Punkt.

> Replaces *Gegengift im Blut* (poison niche).

**Panzerhaut** · Widerstandsfähig, Kampf · `anzeige` · 2 Stufen · Auto: `T`
Schaden aus jeder Quelle ist um ein Zehntel / ein Fünftel verringert.

**Nachatmen** · Lebenskraft · `anzeige` · 2 Stufen · Auto: `T`
Am Ende jedes Kampfes regeneriert der Held sofort ein Zehntel / ein Fünftel seiner maximalen LE.

**Am Rand des Todes** · Boron · `berechnet` · 2 Stufen · Auto: `W`
Die Todesschwelle steigt um ein Viertel / die Hälfte.

**Durchhalten** · Ausdauer · `anzeige` · 1 Stufe · Auto: `T`
Lang anhaltende Tätigkeiten (Wache, schwere Arbeit, Reise, Ritual) ermüden den Helden erst nach doppelter Zeit.

### 32+ Meisterliche (3, single stage)

**Unverwüstlich** · Lebenskraft · `anzeige` · 1 Stufe · Auto: `T`
Für den Helden ist erst die vierte große Wunde tödlich.

**Unverrückbar** · Stur, Kampf · `anzeige` · 1 Stufe · Auto: `T`
Gegen seinen Willen lässt sich der Held weder bewegen noch zu Fall bringen, außer durch Magie oder durch Wesen, die deutlich größer und stärker sind als er.

**Lebensquell** · Peraine, Gruppe · `aktiv`, 1x täglich · 1 Stufe · Auto: `Z` `T`
Durch Berührung überträgt der Held eigene LE auf einen anderen, bis zu einem Viertel seiner maximalen LE.

### 34+ Heldenhaft (1, hidden until reached)

**Wandelnde Festung** · Heldenkraft · `aktiv`, 1x wöchentlich · Auto: `Z` `T`
- *Im Kampf:* Für drei Runden erleidet der Held nur den halben Schaden aus allen Quellen, und keine Wunde macht ihn handlungsunfähig. Danach ist er erschöpft.
- *Außerhalb des Kampfes:* Eine Gefahr, die sonst sicher tödlich wäre (Gift, Seuche, Ertrinken, Verschüttung), lässt den Helden mit 1 LE am Leben.

### 60 Halbgöttlich (1, hidden until reached)

**Unsterblich** · Halbgöttlich · Auto: `T`
- *Dauerhaft:* Der Held altert nicht mehr. Verlorene Gliedmaßen wachsen innerhalb eines Monats nach, und die dadurch gesenkte maximale LE kehrt zurück.
- *Rückkehr:* Stirbt der Held, kehrt er ins Leben zurück, mit 1 LE und allen Wunden geheilt. Die Zeit bis zur Rückkehr wächst mit jedem Tod: beim ersten Mal ein Tag, dann eine Woche, dann ein Monat, dann ein Jahr, dann ein Jahrzehnt, und so fort.

> Escalating return time (developer) instead of a yearly limit. Whether the
> count ever resets is open.

---

## Körperkraft (Ingerimm)

Identity: raw force that breaks what stands in the way. Ingerimm brings the
forge, the hammer and honest work. Themes: Haudrauf, Hebekraft,
Durchschlagskraft. Damage and carrying values scale proportionally. Combat
perks apply to melee and thrown weapons alike; what only serves melee sits in
the Nahkampf bridge.

### 20+ Reguläre (10)

**Wucht** · Durchschlagskraft, Kampf · `anzeige` · 3 Stufen · Auto: `T`
Der Schaden des Helden im Nahkampf und mit Wurfwaffen steigt um ein Zehntel / ein Fünftel / ein Viertel.

**Panzerbrecher** · Durchschlagskraft, Kampf · `anzeige` · 2 Stufen · Auto: `T`
Die Rüstung eines Gegners zählt gegen die Treffer des Helden um ein Viertel / die Hälfte weniger.

**Wegstoßen** · Haudrauf, Kampf · `anzeige` · 3 Stufen · Auto: `T`
Ein Treffer des Helden stößt den Gegner zusätzlich zurück, sofern er nicht deutlich größer ist: 1 / 2 / 3 Felder.

**Standfest** · Haudrauf, Kampf · `anzeige` · 2 Stufen · Auto: `B−`
Versuche, den Helden umzustoßen, zu verschieben oder zu Fall zu bringen, sind
1. um 2 erschwert,
2. um 4 erschwert.

> Moved here from KO in exchange for *Bollwerk*.

**Eiserner Griff** · Haudrauf, Kampf · `anzeige` · 2 Stufen · Auto: `B−`
Versuche, den Helden zu entwaffnen, sind
1. um 2 erschwert,
2. um 4 erschwert.

> Only against an opponent's disarm attempt; it does not soften a Patzer.

**Packesel** · Hebekraft · `berechnet` · 3 Stufen · Auto: `W`
Die Traglast steigt um ein Viertel / die Hälfte / das Doppelte.

**Kraftakt** · Hebekraft · `aktiv`, 1x täglich · 1 Stufe · Auto: `Z` `T`
Für einen Augenblick hebt, stemmt oder zieht der Held das Doppelte dessen, was er sonst könnte: ein Fallgitter halten, einen Karren anheben, einen Balken aufstemmen.

**Räuberleiter** · Hebekraft, Gruppe · `aktiv`, kostet eine Aktion · 1 Stufe · Auto: `T`
Der Held stemmt oder wirft einen Verbündeten in direktem Kontakt auf eine Mauer, über einen Spalt oder an einen anderen Platz: so viele Felder weit, wie der Held KK über 20 hat. Der Verbündete landet auf den Füßen.

> Replaces *Träger*, which assumed carrying slows a character (there is no
> encumbrance rule).

**Rammbock** · Durchschlagskraft · `anzeige` · 2 Stufen · Auto: `B−`
Erschwernisse beim Aufbrechen und Zerschlagen von Türen, Truhen, Gittern und Hindernissen sind
1. halbiert,
2. aufgehoben.

**Schmiedehand** · Ingerimm · `anzeige` · 1 Stufe · Auto: `T`
Werkstücke aus Handwerken, die vor allem Kraft verlangen (Schmieden, Steinmetz, Bergbau, Zimmermann), gelingen dem Helden mit einer QS mehr.

### 28+ Fortgeschrittene (5)

**Durchschlagen** · Durchschlagskraft, Kampf · `anzeige` · 1 Stufe · Auto: `T`
Fällt ein Gegner durch einen Treffer des Helden, trifft der überschüssige Schaden einen zweiten Gegner in direktem Kontakt zum ersten.

**Schildbrecher** · Durchschlagskraft, Kampf · `anzeige` · 2 Stufen · Auto: `B−`
Blockt ein Gegner einen Angriff des Helden, ist sein Blocken
1. um 2 erschwert,
2. um 4 erschwert.

**Zermürben** · Haudrauf, Kampf · `anzeige` · 2 Stufen · Auto: `T`
Jeder Treffer des Helden kostet den Gegner zusätzlich AU: ein Viertel / die Hälfte des verursachten Schadens.

> Replaces *Zerschmettern*: damaging gear was vague and irrelevant against
> high-level equipment (shields with 2000 Strukturpunkte).

**Wurfgeschoss** · Hebekraft, Kampf · `anzeige` · 1 Stufe · Auto: `T`
Der Held kann schwere Gegenstände (Steine, Fässer, Bänke, kleine Gegner) werfen, sofern er sie heben kann. Gewürfelt wird eine Fernkampfprobe auf die reine Fernkampfbasis, ohne Talentanteil; ein geworfener Gegenstand gibt keinen Bonus und keinen Malus auf die Probe. Schaden: 1W6 je angefangene 10 kg Gewicht, Reichweite: so viele Felder wie der Held KK über 20 hat.

> Damage and range formulas are placeholders.

**Erschütterung** · Haudrauf, Kampf · `aktiv`, 1x pro Kampf, kostet eine Aktion · 1 Stufe · Auto: `Z` `T`
Der Held schlägt mit voller Kraft auf den Boden. Alle in direktem Kontakt, Freund wie Feind, müssen eine Probe bestehen, sonst gehen sie zu Boden.

### 32+ Meisterliche (3, single stage)

**Niederschmettern** · Haudrauf, Kampf · `anzeige` · 1 Stufe · Auto: `T`
Nach einem bestätigten kritischen Treffer des Helden (Nahkampf oder Wurfwaffe) muss der Gegner eine KO-Probe ablegen, um 4 erschwert. Misslingt sie, ist er für 1W6 Runden bewusstlos. Wesen, die mehr als doppelt so groß sind wie der Held, sind ausgenommen.

**Mauerbrecher** · Durchschlagskraft · `anzeige` · 1 Stufe · Auto: `T`
Der Held durchbricht Holzwände, verschlossene Türen und leichtes Mauerwerk mit einem einzigen Schlag.

**Durch jede Rüstung** · Durchschlagskraft, Kampf · `anzeige` · 1 Stufe · Auto: `T`
Bestätigte kritische Treffer des Helden ignorieren die Rüstung des Gegners vollständig.

> Replaces *Kampfrausch*, which was too close to *Grenzen brechen*.

### 34+ Heldenhaft (1, hidden until reached)

**Grenzen brechen** · Heldenkraft · `aktiv`, 1x wöchentlich · Auto: `Z` `T`
- *Im Kampf:* Für fünf Aktionen verursacht der Held doppelten Schaden. Danach ist er erschöpft.
- *Außerhalb des Kampfes:* Ein Kraftakt jenseits menschlicher Grenzen: ein Burgtor aus den Angeln reißen, einen Felsen von Verschütteten heben, ein Schiff ins Wasser schieben.

### 60 Halbgöttlich (1, hidden until reached)

**Weltenformer** · Halbgöttlich · Auto: `T`
- *Dauerhaft:* Der Held hebt und bewegt, was ein Dutzend kräftiger Leute gemeinsam könnte, und sein Schaden gegen Bauwerke und Hindernisse ist verzehnfacht.
- *Landschaft formen:* In einem Tag Arbeit verändert der Held die Landschaft: einen Pass freischlagen, einen Bach umleiten, eine Burgmauer niederreißen, eine Schlucht überbrücken.

---

## Bridge: Dominanz (MU 20+ und CH 20+)

Identity: the will that others bend to. MU supplies the will, CH the presence.

**Ein Blick genügt** · `aktiv`, 1x pro Kampf · 3 Stufen · Auto: `Z` `T`
Der Held fixiert einen Gegner. Dieser muss eine Mutprobe bestehen, sonst verliert er seine nächste Aktion. Betroffen sind
1. einfache Gegner,
2. auch erfahrene Kämpfer,
3. auch Anführer und Gegner mit eigenem Willen von Rang.

**Befehlston** · `aktiv` · 3 Stufen · Auto: `Z` `T`
Ein kurzer Befehl (wenige Worte, keine Selbstgefährdung) wird von Wachen, Dienern, Soldaten oder anderen Befehlsempfängern befolgt, bevor sie nachdenken:
1. 1x täglich,
2. 2x täglich,
3. auch von Befehlsempfängern einer fremden oder feindlichen Seite.

**Hackordnung** · Welt · `anzeige` · 1 Stufe · Auto: `T`
In einer neuen Gruppe von NSC (Taverne, Lager, Hof) wird schnell klar, wer das Sagen hat: Niemand sucht von sich aus Streit mit dem Helden, und er wird als Sprecher seiner Gruppe behandelt, auch wenn ein anderer formal höher steht.

## Bridge: Magie (IN 20+ und KL 20+)

Identity: magic understood, not just wielded. IN supplies the feel for it, KL
the structure. No perk here grants a Gabe (decision 4).

**Strukturblick** · `anzeige` · 3 Stufen · Auto: `T`
Wird in Sichtweite ein Zauber gewirkt, erkennt der Held
1. dass gezaubert wird, und von wem,
2. zusätzlich die Art des Zaubers (Schaden, Beherrschung, Schutz, Verwandlung …),
3. zusätzlich den Zauber selbst und seine ungefähre Stärke.

**Improvisation** · `aktiv`, 1x täglich · 1 Stufe · Auto: `Z` `T`
Der Held wandelt einen beherrschten Zauber spontan ab (Reichweite, Zielzahl oder Dauer), ohne die Variante eigens gelernt zu haben. Die Spielleitung legt Kosten und Erschwernis der Variante fest.

**Haushalten** · `anzeige` · 1 Stufe · Auto: `Z` `T`
Der erste Zauber jedes Tages kostet nur die Hälfte der AsP.

## Bridge: Handwerk (KL 20+ und FF 20+)

Identity: the hand that does what the head has worked out.

**Werkplan** · `anzeige` · 1 Stufe · Auto: `T`
Nimmt sich der Held vor einer Handwerksprobe mindestens eine Stunde für die Planung, gelingt das Werkstück mit einer QS mehr.

**Feldreparatur** · `anzeige` · 3 Stufen · Auto: `T`
Beschädigte Ausrüstung kann der Held unterwegs ohne Werkstatt instand setzen:
1. behelfsmäßig, bis zur nächsten Werkstatt,
2. vollwertig,
3. sogar mit einer kleinen Verbesserung nach Wahl.

**Zerlegen** · `anzeige` · 3 Stufen · Auto: `T`
Nimmt der Held einen Gegenstand auseinander, kennt er danach dessen Bauweise und kann ihn nachbauen:
1. einfache Gegenstände,
2. auch Meisterstücke,
3. auch fremdartige und magische Gegenstände (deren Verzauberung bleibt dabei außen vor).

## Bridge: Fernkampf (IN 20+ und FF 20+)

Identity: IN sees the shot, FF makes it.

**Weitschuss** · `anzeige` · 2 Stufen · Auto: `B−`
Erschwernisse durch Entfernung beim Fernkampf sind
1. halbiert,
2. aufgehoben.

> Replaces *Windleser* (weather niche).

**Ruhige Hand** · `aktiv` · 1 Stufe · Auto: `B−`
Verwendet der Held eine Aktion auf das Zielen, ist sein nächster Fernkampfangriff um 4 erleichtert.

**Ins Getümmel** · `anzeige` · 1 Stufe · Auto: `T`
Patzt der Held beim Schuss oder Wurf in einen Nahkampf, geht das Geschoss einfach daneben, statt einen zufällig bestimmten Beteiligten zu treffen.

## Bridge: Nahkampf (GE 20+ und KK 20+)

Identity: GE guides the blade, KK drives it. The only place for perks that
serve melee alone.

**Zweihänder in einer Hand** · `anzeige` · 2 Stufen · Auto: `B−`
Der Held kann eine Zweihandwaffe einhändig führen. Seine Angriffe damit sind
1. um 4 erschwert,
2. nicht erschwert.

> Access perk: one-handed use of a two-hander is normally not possible.

**Wirbel** · `aktiv`, 1x pro Kampf · 1 Stufe · Auto: `Z` `T`
Ein Angriff trifft alle Gegner in direktem Kontakt. Gegen jeden wird einzeln gewürfelt, und jeder darf sich verteidigen.

**Klammern** · `anzeige` · 1 Stufe · Auto: `T`
Ein Gegner in direktem Kontakt mit dem Helden kann sich nur mit einer gelungenen Probe von ihm lösen.

---

## Neutraler Pool

Identity: a deliberate grab bag. Everything here could be filed under one
attribute, but is meant to be open to every character regardless of which
trees are live: energies, luck, learning, companions, equipment, a few combat
and meta effects. 30 perks.

Structure is still open (decision 3): how the neutral pool is gated and how
its spent points count toward rule 6. **No tiers for now** (developer); the
perks are grouped by topic only. The pool is not bound to the 10/5/3/1/1 shape
and has no Heldenkraft. Wherever a tree has a counterpart (*Zäh* in KO,
*Frohnatur*, *Fromm* in CH, *Packesel* in KK, *Schnelle Genesung* in KO), the
pool perk is **clearly weaker per point spent**, so a tree stays the better
source for its own focus (developer).

### Energien

**Lebensreserve** · Energie · `berechnet` · 2 Stufen · Auto: `W`
Die maximale LE steigt um ein Zwanzigstel / ein Zehntel.

**Ausdauerreserve** · Energie · `berechnet` · 2 Stufen · Auto: `W`
Die maximale AU steigt um ein Zwanzigstel / ein Zehntel.

**Astrale Tiefe** · Energie · `berechnet` · 2 Stufen · Auto: `W`
Die maximale AsE steigt um ein Zwanzigstel / ein Zehntel.

**Seelenstärke** · Energie · `berechnet` · 2 Stufen · Auto: `W`
Die maximale Psyche steigt um ein Zwanzigstel / ein Zehntel.

**Besondere Quelle** · Energie · `berechnet` · 2 Stufen · Auto: `W`
Das Maximum einer Spezialenergie des Helden (Wut, Chi, Blut …) steigt um ein Zwanzigstel / ein Zehntel.

**Erholung** · Energie · `anzeige` · 3 Stufen · Auto: `T`
Die Regeneration einer gewählten Energie (LE, AU, AsE oder Psyche) fällt um ein Zwanzigstel / ein Zehntel / ein Fünftel höher aus. Die Wahl ist fest; der Perk lässt sich für jede Energie einzeln nehmen.

**Gefasst** · Energie · `anzeige` · 2 Stufen · Auto: `T`
Psycheschaden ist um ein Zehntel / ein Fünftel verringert.

### Glück und Schicksal

**Glückspilz** · Glück · `berechnet` · 2 Stufen · Auto: `W`
Die verfügbaren Schicksalspunkte pro Tag steigen um 1 / 2.

**Schicksalsgunst** · Glück · `aktiv`, 1x täglich · 1 Stufe · Auto: `N` `Z`
Der Bestätigungswurf für einen eigenen Patzer darf wiederholt werden.

> Within the Patzer rule: this is the one re-roll of that roll and does not
> stack with another re-roll perk.

**Lebenslinie** · Lebenskraft · `anzeige`, 1x wöchentlich · 1 Stufe · Auto: `Z` `T`
Würde die LE des Helden auf 0 oder darunter fallen, bleibt er stattdessen mit 1 LE stehen. Der Perk greift von selbst, sobald das zum ersten Mal in der Woche eintritt; er lässt sich nicht aufsparen. Die Spielleitung kann Ausnahmen festlegen, etwa einen Sturz aus großer Höhe.

**Glücklicher Zufall** · Glück · `aktiv`, 1x wöchentlich · 1 Stufe · Auto: `Z` `T`
Der Held legt eine kleine Tatsache über die Welt fest, sofern die Spielleitung zustimmt: ein Bekannter in dieser Stadt, ein Seitenweg, den er von früher kennt, ein Händler, der gerade hier Station macht.

### Lernen und Wachstum

**Lernbegierig** · Lernen · `anzeige` · 3 Stufen · Auto: `T`
Beim Lernen einer eigenen Fähigkeit gewinnt der Held ein Zehntel / ein Fünftel / ein Viertel mehr Lernfortschritt. Die Grenze von 20 % pro Lerneinheit gilt weiterhin.

> The cap stays, otherwise the perk becomes a must-have. Counterpart to
> *Lehrmeister* (KL), which helps others learn; the same cap applies there.

**Zweite Natur** · Allgemein · `aktiv`, 1x täglich · 1 Stufe · Auto: `N` `Z`
Eine misslungene Probe auf ein bei der Wahl des Perks festgelegtes Talent darf wiederholt werden.

> Was „Erschwernisse halbiert“: too strong for rare knowledge that the GM
> gives +40 or more.

**Vielseitig** · Allgemein · `anzeige` · 1 Stufe, nur einmal wählbar · Auto: `T`
Der Held wählt einmalig einen regulären Perk (20+) aus einem Attributbaum, dessen Attribut bei ihm nicht über 20 liegt.

> A small dose of a third tree despite rule 2. Developer: 20+ only, at the
> very most 28+.

**Erwachte Gabe** · Gabe · `anzeige` · 1 Stufe · Auto: `T`
Der Held erhält eine Gabe seiner Wahl (Empathie, Gefahreninstinkt, Magiegespür, Tierempathie, Zwergennase …), die er noch nicht besitzt.

> Decision 4 allows Gaben only here. Whether the Gabe starts at a value or
> just becomes learnable is open.

**Gottgefällig** · Glaube · `anzeige` · 3 Stufen · Auto: `T`
Für gute Taten im Sinne einer Gottheit steigt das Karma um ein Zehntel / ein Fünftel / ein Viertel mehr.

**Andächtig** · Glaube · `anzeige` · 1 Stufe · Auto: `T`
Die wöchentliche Regeneration des Karma-Guthabens fällt um ein Zwanzigstel höher aus (höchstens bis zum Karma).

> Half of *Fromm* (CH) stage 1.

### Gefährten

**Treue Gefährten** · Gefährten · `anzeige` · 2 Stufen · Auto: `B−`
Gefährten mit eigenem Charakterbogen, die dem Helden folgen (Gefolgsleute, Tiere), haben, solange er in Hörweite ist,
1. halbierte Erschwernisse durch Furcht,
2. zusätzlich einen Neuwurf pro Kampf.

> Replaces *Gefolgsmann* and *Tiergefährte*: companions can be gained through
> play anyway, so the perk improves them instead of granting them.

### Welt und Reise

**Weltenbummler** · Reise · `anzeige` · 2 Stufen · Auto: `T`
Reisen der Gruppe zu Fuß oder zu Pferd dauern ein Zehntel / ein Fünftel weniger.

> Provisions follow the time passed, so they shrink with the travel time;
> no provision rule needed.

**Aufsehen** · Welt · `anzeige` · 3 Stufen · Auto: `T`
Jede Änderung des Rufs fällt um ein Zehntel / ein Fünftel / ein Viertel größer aus, Gewinn wie Verlust. Wer auffällt, wird gefeiert oder gefürchtet.

### Ausrüstung

**Gut verstaut** · Ausrüstung · `berechnet` · 2 Stufen · Auto: `W`
Die Traglast steigt um ein Zehntel / ein Fünftel.

> Smaller than *Packesel* (KK).

**Waffenpflege** · Ausrüstung · `anzeige` · 1 Stufe · Auto: `T`
Waffen, Schilde und Rüstungen des Helden verlieren nur halb so viele Strukturpunkte.

**Vorbereitet** · Ausrüstung · `aktiv`, 1x täglich · 1 Stufe · Auto: `Z` `T`
Der Held hat einen gewöhnlichen, günstigen Gegenstand dabei, den er gerade braucht (Seil, Kreide, Kerze, Dietrich, Verband). Er gilt als zuvor gekauft; der Preis wird nachträglich abgezogen.

**Waffenkenner** · Ausrüstung · `anzeige` · 1 Stufe · Auto: `T`
Bei Waffen, Schilden und Rüstungen erkennt der Held auf einen Blick Qualität, Zustand (Strukturpunkte) und Besonderheiten der Machart. Magische Eigenschaften gehören nicht dazu.

### Kampf und Magie

**Lieblingswaffe** · Kampf · `anzeige` · 1 Stufe · Auto: `P`
Mit einer festgelegten Waffe (ein bestimmtes Stück, keine Waffengattung) bestätigt sich ein kritischer Treffer schon ab 9. Geht die Waffe verloren, darf der Held nach einer Woche Übung eine neue festlegen.

> Does not stack with *Sicherer Instinkt* (IN): threshold shifts never stack.

**Erzfeind** · Kampf · `anzeige` · 3 Stufen · Auto: `B−`
Gegen eine bei der Wahl festgelegte Art von Gegnern (etwa Orks, Untote, Echsenwesen) steigt der Schaden des Helden um ein Zehntel / ein Fünftel / ein Viertel.

**Improvisierte Waffen** · Kampf · `anzeige` · 2 Stufen · Auto: `B−`
Erschwernisse beim Kampf mit improvisierten Waffen (Stuhl, Flasche, Werkzeug, Fackel) sind
1. halbiert,
2. aufgehoben.

**Wieder auf den Beinen** · Kampf · `anzeige` · 1 Stufe · Auto: `T`
Aufstehen, nachdem der Held zu Boden gegangen ist, kostet ihn keine Aktion.

**Konzentriert zaubern** · Magie · `anzeige` · 2 Stufen · Auto: `B−`
Erschwernisse auf Zauber durch Ablenkung, Bedrängnis im Nahkampf oder Bewegung sind
1. halbiert,
2. aufgehoben.

**Zauberroutine** · Magie · `anzeige` · 2 Stufen · Auto: `T`
Ein bei der Wahl festgelegter Zauber kostet ein Zehntel / ein Fünftel weniger AsE.

---

## Automation levels

How far the app could carry each perk, measured against what exists today. A
perk can combine several codes. This is an assessment for planning, not a
build plan.

### What exists today (verified in code)

- **Bonus plumbing** for permanent values: the item-bonus kinds `attr`,
  `baseValue`, `resource`, `psyche`, `traglast`, `talent` (TaW or a direct
  Erschwernis/Erleichterung on one talent's check), see `shared/src/items.ts`.
- **Roll resolution** in `shared/src/dice.ts`: sum against Probe-Zahl, one
  situational `modifier` per roll (entered by GM or player), narrow-pass
  margin 4, confirmation threshold 10 for Patzer and critical success. The
  result (Erfolg, knapp, Misserfolg, Patzer, kritisch) is computed and shown
  automatically in the feed.
- **Combat board** with rounds and initiative order (`server/src/board.ts`).
- **Charges** on items (Ladungen), a precedent for limited uses.
- **In-game days** exist as the GM's „Neuer Spieltag“ button, which resets
  Schicksalspunkte and the learning-session counter. In-game weeks do not.
- **Not there:** re-rolls, overriding a computed result, perk-bound use
  counters.

### Levels

| Code | Level | Meaning | Today |
|---|---|---|---|
| `W` | Bogenwert | Permanent number via the existing bonus plumbing | automatic |
| `P` | Probenregel | Permanent change to how a group of checks resolves (narrow margin, threshold ±1, fixed modifier on a talent group) | needs the perk as input to `dice.ts`; result stays automatic |
| `B+` | Bedingung, App kennt sie | Modifier under a condition the app can see (LE share, combat round on the board) | automatable as an auto-applied or suggested modifier |
| `B−` | Bedingung, App kennt sie nicht | Modifier under a condition only the table knows (target lied, place observed, darkness, GM-set penalty halved) | manual through the existing `modifier` field |
| `N` | Neuwurf | Re-roll a resolved roll, at most once per roll | new feature: re-roll action on a feed entry |
| `E` | Ergebnis überschreiben | Perk changes a computed result („gilt als gelungen“) | new feature: a visible override on the feed entry; without it the feed contradicts the table |
| `Z` | Zähler | Limited uses (pro Kampf, täglich, wöchentlich) | new feature: a use log windowed by board combat and in-game calendar date, see "Build decisions" |
| `T` | Nur Text | GM adjudication or narrative; the app only shows the text | display only |

The code of each perk stands in its header line („Auto: …“).

### Build decisions (developer, 2026-12-18)

- **No generic effect engine.** The perk list is fixed, so each perk gets its
  own hard-coded handler keyed by a stable perk id. A pick is
  `{ perkId, stufe, param? }`; `param` carries the chosen weapon (item uid) or
  talent for *Lieblingswaffe* / *Zweite Natur*. Stored per character as a uid
  list with ops (`diffNachUid`), never a whole-list replace.
- **Conditions belong to the table.** The app never checks whether a
  situation qualifies (illusion, Beeinflussung, new place, Glücksspiel); the
  players clarify that with the GM before using a perk. The server checks only
  the global rules: roll resolved, failed (and not a confirmed Patzer, for
  overrides), not yet re-rolled, a use left. The feed names the perk used.
- **Thresholds (`P`) are automatic.** The server checks the roll's
  `ProbeSource` against the perk's check group (below) and resolves with
  `kritAb` 9|10 / `patzerAb` 10|11 instead of the fixed 10 in `dice.ts`. Both
  are stored on the roll like `modifier`, so a later `roll.confirm` resolves
  against the same values. Free formula rolls get no threshold perks.
- **Which checks a perk covers is set through named check groups** on a
  setup page (Verwaltung, next to the catalogs): Kampf, Wahrnehmung,
  Gesellschaft, the *Goldene Finger* set, … A perk points at a group (usually
  one). Not a hidden second category on talents: that would end up as one
  category per perk anyway, and one field breaks when a talent belongs to two
  perks. A group holds any mix of:
  - single talents (*Goldene Finger*: Taschendiebstahl, Schlösserknacken,
    Falschspiel, Gaukeleien, Feinmechanik),
  - whole talent categories, so talents added to the catalog later join
    automatically (Gesellschaft),
  - attribute checks (*Glückliche Fügung* also on a plain CH check).

  The Kampf group additionally has weapon rolls built in (AT/PA/BL/FK,
  Raufen/Ringen, Ausweichen), since those are not talents.
  *Lieblingswaffe* uses the weapon stored on its pick.
- **Spells and Fähigkeiten** are free per-character entries, not a catalog,
  so the setup page cannot list them:
  - an ability whose probe has a weapon term (`probeExprHasWeaponTerm`)
    counts as Kampf automatically;
  - otherwise the ability carries an optional „Zählt als“ multi-select of
    check groups (attack spell → Kampf, perception spell → Wahrnehmung), set
    in its dialog by the player, visible to the GM. New `Ability` field, so it
    goes through the ability ops; existing abilities start untagged.
- **Re-roll (`N`)** is a new action on a feed entry. The first attempt stays
  visible on the entry. *Schicksalsgunst* re-rolls a confirmation die
  instead; it counts as that roll's one re-roll. Halved Erschwernis on the
  repeat (stage 3 of *Geistesblitz* / *Zweiter Blick*) re-resolves with half
  the positive modifier.
- **Override (`E`)** sets the stored result to „knapp gelungen“, so pooled
  verdicts (coop, competitive) follow it.
- **Ally re-rolls (*Warnruf*, *Beistand*):** the perk owner sends a re-roll
  request on the ally's failed entry. Only if the ally accepts is the roll
  repeated and the owner's use spent; a decline changes nothing.
- **Uses are a log, windowed by the calendar.** One row per use (character,
  perk, in-game date, board combat, feed entry). Available = limit minus uses
  in the current window: same in-game day (*täglich*), same in-game week
  (*wöchentlich*), same board combat (*pro Kampf*). „Neuer Spieltag“ needs no
  reset step. The window looks only at the current date, so a backwards date
  jump does not lock uses. Event groups have no calendar and need a GM
  fallback (clear the log). *Pro Spiel* / *pro Gespräch* get no counter; the
  table decides, the feed records it.
- **Triggers: one Perk button on the feed entry, after the roll** (variant B
  of the trigger mockup; chosen over dock checkboxes before the roll and
  over tagging the Erschwernis with a source). Players trigger every perk
  that has a choice in it; nothing with a use fires on its own.
  - The button appears only on the character's **latest** roll, only once it
    is resolved and failed (or a confirmed Patzer, for *Schicksalsgunst*), and
    only if at least one perk could change it. A successful roll shows
    nothing; most rolls look exactly as today. Once the character rolls
    again, the chance has passed (this is the time limit).
  - The menu lists perks whose check group matches first, with their
    remaining uses („Zweiter Blick · 1/2 heute“); other perks with uses left
    sit behind „Weitere …“; used-up perks are not listed.
  - „Erschwernis halbieren / aufheben“ perks (*Schmerzgrenze*, *Gewinnende
    Art*, *Notbehelf*, *Trotz*, …) live in the same menu: the stored modifier
    is re-resolved at half (or 0) against the same dice. They have no uses,
    so applying them only after a failure gives the same result as ticking
    them before every roll. Only a positive modifier is affected. The entry
    shows „Erschwernis 8 → 4 · Schmerzgrenze“.
  - The dice dock does not change.
  - Ally perks (*Warnruf*, *Beistand*): the same button on the ally's latest
    failed entry sends the re-roll request.
  - Automatic threshold shifts get no button; the entry notes them only when
    they decided the result („kritisch ab 9 · Sicherer Instinkt“).
  - Perks without dice (*Spurt*, *Sammelruf*, the Heldenkräfte) get an
    „Einsetzen“ button on the sheet's perk list, which logs the use and posts
    a short feed line.
