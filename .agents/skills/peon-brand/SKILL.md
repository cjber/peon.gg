---
name: peon-brand
description: peon.gg's identity and the strict rules that keep it from looking or reading like a generated site. Use before adding or changing any page, style, icon, map drawing, image or visible text in `peon/`, and when reviewing one.
---

# Peon brand

peon.gg is a fast, dense reference for people playing WoW: Forever. The map and the item icons bring
the colour; everything around them is dark and quiet, so the answer is found in seconds.

Two ways to fail, equally bad: a page so clean it could sell accounting software, and a page dressed
as a prop from the game, where the theme gets in the way of the answer.

## Identity

- **Map.** The largest thing on any page that has one, filling the window beside its controls: shaded
  relief in each zone's own colour, roads, and a sea that glows at the coast.
  `scripts/tools-data/map.py` draws it and `lib/map.js` letters it. It shows real journeys and real
  positions from `peon/data/`.
- **Village.** The home page's picture: an orc village in Durotar at dusk, rendered in Blender
  from the game's own models and brought to life by `lib/village.js`. Each thing in it means something:
  a house for each released addon, an orc for each player building one, and the half-built house for
  the request they work on. It has one low camera, one light and one ground, so a new building or orc
  is rendered in that scene and never drawn or pasted on top.
- **Nameplate.** Bold text with a black outline and no box, as over heads in the game: green for a
  player or a finished addon, yellow for the request that is being built. Each one is a link.
- **Journey.** A gold line with a numbered pin where each step starts and a solid gold pin at the
  end. Step numbers in the list match the pins.
- **Slot.** An item, profession or node appears as a framed icon beside its name, the way a bag shows
  it. The icon is the game's own, fetched by `scripts/tools-data/icons.py`, and an item of uncommon
  quality or better has its colour on the frame.
- **Name.** "peon.gg" in Grenze, gold with ".gg" in the text colour. The icon is its p.
- **Colour.** Named in `:root` in `tools.css`. Gold is for headings, links, the current choice and
  one main button. Every other colour is one a player already reads: skill-up colours, item quality,
  the three coins, or a node on the map.
- **Type.** Grenze for titles, place names and the answer. Alegreya Sans for everything else, with
  its lining, equal-width figures.
- **Answer.** One large figure, such as a time or a cost, with steps or tables under it.

## Look

Each line is what to do, then the generated default it replaces.

1. Put related rows in one panel with a titled head, and use thin lines inside it. Replaces a card
   for each fact.
2. Use a table for anything with columns, rows close together, numbers right aligned. Replaces stat
   tiles and bento grids.
3. Give unequal things unequal size, in the order people need them. Replaces rows of three matching
   blocks.
4. Show the tool working, with real data, in the first screen. Replaces a centred headline with two
   buttons.
5. Keep surfaces flat. Shade belongs to the map, the village and the skill bar. Replaces glows, blur and
   gradient text.
6. Set labels in sentence case. Replaces spaced capitals and a short label above a heading.
7. Show the game's own icon for anything the game gives one. A way to travel has none, so it is
   drawn as one flat shape in `glyphs.svg`. Replaces icon sets and emoji.
8. Number only what happens in order.
9. Keep still. State changes are immediate; the map moves only when dragged or given a new route.
   The village alone moves by itself, and stands still for a player who asked for less motion.
10. Use native inputs, with a visible label and the browser's own behaviour.
11. Leave out parchment, scrolls, wax seals, bevels and blackletter: an old-map version of this site
    was built and rejected as too far.
12. Other pictures are captures of the site or drawings of its data, and nothing is made by an image
    model. Blizzard's art appears as the village and as icons beside the things they stand for. The
    banners in the village carry our p, and the name and favicon are our own, so the site never passes
    for an official one.

## Words

The reader plays the game and wants an answer. Write what a knowledgeable guildmate would say.

1. Name the thing and the fact: "14 materials are priced at what a vendor pays". An adjective of
   praise gets replaced by the fact behind it or deleted.
2. A label, heading or sentence that repeats what the screen already shows is deleted. That covers
   introductions, instructions for obvious controls and closing summaries.
3. Neighbouring descriptions each carry a different fact, so they do not share one sentence shape.
   Three items appear in a list because there are three.
4. State what is so. Contrasts with what it is not, and trailing clauses about why it matters, go.
5. Give the condition behind a caveat: "Waits are averages", with how they are averaged.
6. A button is a verb and its object, "Find the fastest route". A link names its destination.
7. An error says what failed and what to do next. An empty result names the next action.
8. Sentence case. Commas, colons and full stops; no dashes as punctuation, arrows, middle dots or
   exclamation marks.
9. Claims about price, privacy or installation appear once on the site, if at all. User counts,
   quotes and logos appear only with a public source.
10. The name is peon.gg. Visitors are players, never peons, and no orc jokes or voice lines.
11. A player's request or comment is shown exactly as written, spelling included. Never tidy, retitle or
    summarise one, and never invent one to fill the board.
12. Keep the Blizzard trademark line in every footer.

## Check before shipping

`tests/peon-brand.test.js` holds the rules that are facts about files. The rest needs eyes:

1. Capture every changed page at 1280 and 390 wide under the CSP in `_headers`, and look at each
   capture at full size. No console error and no sideways scroll.
2. Cover the name. If the page could belong to another product, find which element came from habit
   and replace it with something from the game's own data.
3. Point at each element and say what a player loses without it. If nothing, delete it.
4. Read all changed text aloud in one sitting, against the list above.
5. Text contrast is at least 4.5:1, and map symbols and control edges at least 3:1.
6. Use the page by keyboard alone, with focus always visible.

A change to the identity itself goes to the owner as drawn mockups before it is built. Add a rule
here only with the drift that caused it.
