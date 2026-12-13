// Which drawn icon an item gets, from the item class and subclass in the client's own Item table.

const TRADE_GOODS = { 1: "gear", 5: "spool", 6: "hide", 7: "ingot", 8: "pot", 9: "leaf", 10: "drop", 12: "star" };
const CONSUMABLES = { 1: "bottle", 2: "bottle", 3: "bottle", 5: "pot", 7: "cross", 8: "bottle" };

export const PROFESSION_GLYPHS = {
  "first-aid": "cross",
  blacksmithing: "anvil",
  leatherworking: "hide",
  alchemy: "bottle",
  cooking: "pot",
  mining: "pick",
  tailoring: "spool",
  engineering: "gear",
  enchanting: "star",
};

// itemClass is [class, subclass], or null for an item the client table does not have.
export function itemGlyph(itemClass) {
  const [kind, subclass] = itemClass ?? [];
  if (kind === 7) return TRADE_GOODS[subclass] ?? "box";
  if (kind === 0) return CONSUMABLES[subclass] ?? "gear";
  if (kind === 2) return "sword";
  if (kind === 4) return "shield";
  if (kind === 1 || kind === 11) return "bag";
  if (kind === 6) return "gear";
  return "box";
}
