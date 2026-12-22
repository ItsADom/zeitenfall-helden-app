# Mascots: the companions of the Quellmühle

The showcase group „Die Gefährten der Quellmühle" is also the app's set of mascots.
This file fixes who they are and what they look like, so a new picture, text or
page shows the same characters again. All names and stories are invented.

- **Pictures:** `server/data/showcase/*.webp`. For looks, the picture wins over any text.
- **Values, items, story:** `server/src/seedShowcase.ts`. For facts, the seed wins.
- A change to a character goes into the seed and into this file.
- They are examples, not guides: they do not address players (neutral tone, `CLAUDE.md`).

## The five

### Jorunde Fennwald

![Jorunde Fennwald](../../server/data/showcase/waldlaeuferin.webp)

- **Who:** Human ranger and scout, 37, 1.74 m, played by Nele. Sheet theme `wald`.
- **Looks (paste into prompts unchanged):** a woman in her late thirties with copper-red hair in one long thick braid over her right shoulder, loose strands at the temples, pale freckled skin, grey-green eyes, a small fresh scratch on her right cheek; dark green hooded wool cloak with a bronze leaf-shaped clasp, brown leather armor, fletched arrows behind her shoulder
- **Character:** Calm, watchful, sparing with words. Twelve years of border watch at the Fennwald. Cannot stand closed cellars and tunnels.
- **Belongs to them:** The yew bow „Flüstern" (from her grandmother), the bronze leaf (Grauohr wears a matching one), a bone whistle.
- **Colors:** Green, brown, bronze.

### Borgrim Sohn des Tharn

![Borgrim Sohn des Tharn](../../server/data/showcase/schmied.webp)

- **Who:** Dwarf weaponsmith and brewer, 142, 1.38 m, widowed, played by Tom. Sheet theme `bronze`.
- **Looks (paste into prompts unchanged):** a stout, broad, short dwarf with a bald head, a full black beard streaked with grey and two long braided plaits held by plain iron rings, broad nose, dark brown eyes, a hint of a grin; rust-red linen shirt with rolled sleeves, heavy scorched leather apron, a large smithing hammer over his shoulder
- **Character:** Good-natured, stubborn, counts coins twice. Will not board a boat without loud grumbling.
- **Belongs to them:** The war hammer „Morgengruß" (his masterpiece), a small keg of dark beer, the smithy in the mill.
- **Colors:** Rust red, dark brown, iron, forge glow.

### Adalmar von Weidenbruck

![Adalmar von Weidenbruck](../../server/data/showcase/magier.webp)

- **Who:** Human scholar mage and archivist, 71, 1.81 m, played by Ravi. Sheet theme `koenigsblau`.
- **Looks (paste into prompts unchanged):** a slender man of about seventy with pale lined skin, chin-length wavy white hair, a high forehead, a full white beard, amber-brown eyes and a serious, thoughtful look; midnight blue hooded robe with faint embroidery, a small round silver amulet on a chain, an old brown leather-bound book in his hands
- **Character:** Curious beyond reason, dry humour, short of breath on stairs. An unopened door leaves him no peace.
- **Belongs to them:** The cracked silver amulet, the staff of moon ash, a tin of tea.
- **Colors:** Midnight blue, silver, candlelight.

### Silvio Tarandi

![Silvio Tarandi](../../server/data/showcase/streuner.webp)

- **Who:** Human rogue and actor, 28, 1.77 m, played by Lena. Sheet theme `amethyst`.
- **Looks (paste into prompts unchanged):** a man in his late twenties with olive skin, tousled wavy black hair to the chin, short stubble, dark brown eyes, a crooked confident smile and a small gold ring in his right ear; dark plum-colored doublet with an open collar, a grey scarf, a short black cloak
- **Character:** Charming, vain, always in debt. Has used the name „Conte Baldur" and should not do so again in Möwenhafen.
- **Belongs to them:** Rapier, three throwing knives, lock picks, marked cards; a leaping fox as his sign.
- **Colors:** Plum, black, grey, blue dusk with lantern light.

### Grauohr

![Grauohr](../../server/data/showcase/wolf.webp)

- **Who:** Wolf, about six years old, 82 cm at the shoulder, Jorunde's companion.
- **Looks (paste into prompts unchanged):** a large grey wolf with a pale muzzle and chest, darker grey on the forehead and back, a touch of rust brown on the nose bridge, amber eyes and two upright whole ears; a thin braided leather collar with a small bronze leaf pendant
- **Character:** Loyal and calm, warns with a growl. Sleeps by the fireplace. Jorunde found him in a trap.
- **Belongs to them:** The bronze leaf that matches Jorunde's clasp.
- **Colors:** Grey, cream, amber, bronze.

## Together

- Relative height matters: Adalmar is the tallest, Silvio and Jorunde are close behind,
  Borgrim reaches about to their chest, Grauohr's back to their hips.
- Home: the **Quellmühle**, an old watermill with a smithy below and a study in the attic
  (`muehle.webp`, `muehle-stube.webp`, `muehle-schmiede.webp`).
- Order in lists: Jorunde, Borgrim, Adalmar, Silvio, then Grauohr.

## Making new pictures

1. **Best: a tool that takes a reference picture** (image to image, "keep this
   character"). Give it the portrait and describe only the new scene.
2. **Text only:** style opening + looks from above, unchanged + scene + style ending.
   Text and seed alone do *not* give the same face again. It is close enough for a small
   figure or a view from behind, not for a second portrait.
3. Compare with the portrait before using it: hair, beard, clothes and clasp, colors.

Style opening: `Painterly fantasy scene illustration, classic oil painting style of a tabletop roleplaying rulebook.`

Style ending: `Muted earthy colors, visible brush strokes, no text, no frame.`

### Group picture (not made yet)

`gruppe.webp`, 1152x864, seed 1227:

> Painterly fantasy scene illustration, classic oil painting style of a tabletop roleplaying rulebook. Seen from behind at some distance, four travelers and a grey wolf stand on a rocky hilltop looking out over a wide misty valley with pine forests, a winding river and a distant ruined tower: a red-haired ranger in a dark green cloak with a bow, a stout short dwarf with a large hammer on his shoulder, an old white-haired mage in a midnight blue robe with a staff, a young man in a short black cloak. Golden light of early morning breaking through grey clouds, muted earthy colors, visible brush strokes, no text, no frame.

### Original portrait prompts

Z-Image Turbo on Hugging Face, 864x1152. The same prompt, seed and size should give the
same picture again as long as the model stays the same. The results differ from the prompts
in places (Adalmar came out pale and with longer hair, Jorunde without the eyebrow scar,
Grauohr with whole ears); the looks above describe the results.

- **Jorunde Fennwald**, seed 1207: Painterly fantasy character portrait, classic oil painting style of a tabletop roleplaying rulebook illustration. Head and shoulders of an adult woman in her late thirties, a weathered ranger from a cold northern forest: auburn hair in a loose braid with a few grey strands, freckles, a thin old scar across her left eyebrow, calm watchful grey-green eyes. She wears a dark green wool cloak with a simple bronze leaf-shaped clasp over worn brown leather armor, the fletching of arrows visible behind her shoulder. Soft overcast side light, misty pine forest blurred in the background, muted earthy colors, visible brush strokes, detailed face, no text, no frame.
- **Borgrim Sohn des Tharn**, seed 1208: Painterly fantasy character portrait, classic oil painting style of a tabletop roleplaying rulebook illustration. Head and shoulders of a stout dwarf blacksmith, a broad middle-aged man with a thick black beard streaked with grey, braided into two plaits held by plain iron rings, bald head, broad nose, soot on his cheeks, warm brown eyes and a hint of a good-natured grin. He wears a heavy scorched leather apron over a rust-red linen shirt with rolled sleeves, the head of a large smithing hammer resting on his shoulder. Warm glow of a forge from one side, dark stone smithy blurred in the background, muted earthy colors, visible brush strokes, detailed face, no text, no frame.
- **Adalmar von Weidenbruck**, seed 1209: Painterly fantasy character portrait, classic oil painting style of a tabletop roleplaying rulebook illustration. Head and shoulders of an elderly scholar mage, a slender man around seventy with dark brown skin, short white curly hair and a neatly trimmed white beard, deep laugh lines, thoughtful amber eyes. He wears a midnight blue robe with fine silver embroidery at the collar and a small round silver amulet, one hand holding an old leather-bound book against his chest. Soft candlelight, tall bookshelves of an old library blurred in the background, muted earthy colors, visible brush strokes, detailed face, no text, no frame.
- **Silvio Tarandi**, seed 1210: Painterly fantasy character portrait, classic oil painting style of a tabletop roleplaying rulebook illustration. Head and shoulders of an adult man in his late twenties, a charming city rogue: olive skin, tousled black chin-length hair, short stubble, dark eyes, one raised eyebrow and a crooked confident smile, a small gold ring in one ear. He wears a dark plum-colored doublet with a loosened collar, a grey scarf and a short black cloak. Blue dusk light with the warm glow of a street lantern, narrow old town alley with half-timbered houses blurred in the background, muted earthy colors, visible brush strokes, detailed face, no text, no frame.
- **Grauohr**, seed 1211: Painterly fantasy animal portrait, classic oil painting style of a tabletop roleplaying rulebook illustration. Head and chest of a large grey wolf with a pale muzzle, one torn ear tip and alert amber eyes, calm and loyal expression, a simple braided leather collar with a small bronze leaf pendant half hidden in the thick fur. Soft overcast light, misty pine forest blurred in the background, muted earthy colors, visible brush strokes, detailed fur, no text, no frame.
