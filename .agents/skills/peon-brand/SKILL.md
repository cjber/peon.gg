---
name: peon-brand
description: peon.gg's identity and the strict rules that keep it from looking or reading like a generated site. Use before adding or changing any page, style, icon, image or visible text in `public/`, and when reviewing one.
---

# Peon brand

peon.gg is a request board for addons and mods, for any game on CurseForge. Players ask for an addon and vote; builders make them and upload them to CurseForge, and players pick the build that works. The peon theme carries the voice: a peon is a worker who builds. How an addon gets built is the builder's business, so a player who asks or votes never reads about AI. Everything on the site serves asking for one, voting or building one. The village and the orcs are
the site's own and the same on every game's page; each game brings its box art and icons. The village and the item
icons bring the colour; everything around them is dark and quiet.

Two ways to fail, equally bad: a page so clean it could sell accounting software, and a page dressed
as a prop from the game, where the theme gets in the way of the request.

## Identity

- **Village.** The picture at the top of the home page and every game's page: an orc village in Durotar at dusk, rendered in Blender
  from the game's own models and brought to life by `lib/village.js`. Each thing in it means something:
  a house for each released addon, an orc for each player building one, and the half-built house for
  the request they work on. A name comes from the board and never from the code, so the houses that
  are always there have none. It has one low camera, one light and one ground, so a new building or orc
  is rendered in that scene and never drawn or pasted on top.
- **Nameplate.** Bold text with a black outline and no box, as over heads in the game: green for a
  player or a finished addon, yellow for the request that is being built. Each one is a link.
- **Slot.** A request has a framed icon beside its title, the way a bag shows an item. The player picks
  it from World of Warcraft's own icons in `public/icons/`, or for another game from its category icons
  on CurseForge, listed in `public/lib/games.js`.
- **Box art.** The home page shows each game's box art from CurseForge as a tile, and a game's page
  (`/<slug>`) shows it small beside the game's name, cropped to fill and never stretched. A game whose box
  art is not on CurseForge's own servers shows its square icon instead.
- **Name.** "peon.gg" in Grenze, gold with ".gg" in the text colour. The icon is its p.
- **Colour.** Named in `:root` in `tools.css`. Gold is for headings, links, the current choice and
  one main button. The others are the nameplates' green and yellow, and the red of errors, problems and Downvote.
- **Type.** Grenze for titles. Alegreya Sans for everything else, with its lining, equal-width figures.
  Text to paste into an agent is the one exception: the reader's own monospaced font, alone in a framed
  block with Copy under it, so it reads as a thing to copy.

## Look

Each line is what to do, then the generated default it replaces.

1. Put related rows in one panel with a titled head, and use thin lines inside it. Replaces a card
   for each fact.
2. Use a table for anything with columns, rows close together, numbers right aligned. Replaces stat
   tiles and bento grids.
3. Give unequal things unequal size, in the order people need them. Replaces rows of three matching
   blocks.
4. Show the form and the real requests in the first screen. Replaces a centred headline with two
   buttons.
5. Keep surfaces flat and corners square. Shade belongs to the village. Replaces glows, blur, gradient
   text and rounded boxes, whose thin light edges look jagged on an ordinary screen.
6. Set labels in sentence case. Replaces spaced capitals and a short label above a heading.
7. Show the game's own icon for anything the game gives one. Replaces icon sets and emoji.
8. Number only what happens in order.
9. Keep still. State changes are immediate, except that a dialog or a dropdown list fades in over
   about 140 ms as it opens. The village alone moves by itself. Both stand still for a player who
   asked for less motion.
10. Use native inputs, with a visible label and the browser's own behaviour.
11. Leave out parchment, scrolls, wax seals, bevels and blackletter: an old-map version of this site
    was built and rejected as too far.
12. Other pictures are captures of the site, a game's box art or an addon's own screenshots from CurseForge, and nothing is
    made by an image model. Blizzard's art appears as the village and as icons beside the things they stand for. The
    banners in the village carry our p, and the name and favicon are our own, so the site never passes
    for an official one.

## Easy to use

A player should find the next step without studying the page. These are limits, not targets to trade
against the look.

1. **Size.** Body text and form fields 17px, page links in the header 18px or more and bold, supporting
   text 15px. Only code and the second line of a nameplate go down to 14px. If something does not fit,
   shorten it or give it another line before shrinking it.
2. **Contrast.** Text the player acts on uses `--bright`, `--text` or gold. `--dim` is for facts beside it.
3. **Header.** The same links on every page, each named for what is behind it and readable alone:
   "Build an addon", not "Build one". The current page is gold and underlined.
4. **One main button** in gold per form or dialog, and one in the first screen. Every other action is
   outlined or a link.
5. **Targets** at least 44px tall on a touch screen, with the whole row or label clickable.
6. **Line length** at most 70 characters for anything read as a paragraph.
7. **Phone.** Everything a player can do on a wide window works at 390 wide, with no sideways scroll.
8. **Feedback.** Every action shows its result where it was pressed, and nothing typed is lost to an
   error or a sign-in.

## Words

The reader plays the game and wants an answer. Write what a knowledgeable guildmate would say.

1. Name the thing and the fact: "Your name comes off after 14 days without a build". An adjective of
   praise gets replaced by the fact behind it or deleted.
2. A label, heading or sentence that repeats what the screen already shows is deleted. That covers
   introductions, instructions for obvious controls and closing summaries.
3. Neighbouring descriptions each carry a different fact, so they do not share one sentence shape.
   Three items appear in a list because there are three.
4. State what is so. Contrasts with what it is not, and trailing clauses about why it matters, go.
5. Give the condition beside the claim.
6. A button is a verb and its object, "Request this addon". A link names its destination.
7. An error says what failed and what to do next. An empty result names the next action.
8. Sentence case. Commas, colons and full stops; no dashes as punctuation, arrows or exclamation
   marks. A middle dot only parts two counts on one line, "3 picks · 1,204 downloads", where a comma is lost among
   the ones in the numbers.
9. The site does not talk about what CurseForge pays. User counts, quotes and logos appear only with a
   public source.
10. The name is peon.gg, and the peon is the theme: "Tell the peons what to build". Builders are the peons. Visitors are players, never peons. The home page, the game pages, their link previews and the share image never mention AI. Agents are named where a builder or an app needs them: the build page, a request's Build it panel, the account, authorize and privacy pages, and the markdown. No "clankers", "slop" or other jokes about AI anywhere, and no orc voice lines.
11. A player's request or comment is shown exactly as written, spelling included. Never tidy, retitle or
    summarise one, and never invent one to fill the board.
12. Keep the Blizzard trademark line in every footer.
13. No slogan endings. A clause added for rhythm, "so the best one rises", says nothing a player can check:
    replace it with what they do, "pick the build that works".
14. No comma splices: two full statements, or two commands, are never joined by a comma alone. Join them with a
    word or make two sentences: "Vote for the ones you want and pick the build that works", not "Vote for the ones you want, pick
    the build that works". The clipped pair is a rhythm that generated copy falls into.

## Check before shipping

`tests/brand.test.js` holds the rules that are facts about files. The rest needs eyes:

1. Capture every changed page at 1280 and 390 wide under the CSP in `_headers`, and look at each
   capture at full size. No console error and no sideways scroll.
2. Cover the name. If the page could belong to another product, find which element came from habit
   and replace it with something from the game's own data.
3. Point at each element and say what a player loses without it. If nothing, delete it.
4. Read all changed text aloud in one sitting, against the list above.
5. Text contrast is at least 4.5:1, and control edges at least 3:1.
6. Use the page by keyboard alone, with focus always visible.

A change to the identity itself goes to the owner as drawn mockups before it is built. Add a rule
here only with the drift that caused it.
