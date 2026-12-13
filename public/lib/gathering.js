// Zone and spawn-point logic for the gathering maps. Kept free of the DOM so it can be tested.

export const HERBALISM = 182;
export const MINING = 186;

// Node IDs in the committed data are numeric and far enough apart that this spread never repeats.
const GOLDEN_ANGLE = 137.508;
const LIGHTNESS = [58, 66, 74];
const indexes = new WeakMap();

export function nodeKind(node) {
  return node.skillLine === HERBALISM ? "herb" : "ore";
}

export function nodeShape(node) {
  return nodeKind(node) === "herb" ? "dot" : "diamond";
}

// The view state that shows a node opened from the where-is list.
export function revealNode(state, node) {
  const kind = nodeKind(node);
  return {
    kind: state.kind === "both" || state.kind === kind ? state.kind : "both",
    showLocked: state.showLocked || node.skill > (kind === "herb" ? state.herbSkill : state.miningSkill),
    selected: new Set([String(node.id)]),
  };
}

// One stable colour per node, unique across the committed node list.
export function nodeColours(nodes) {
  return new Map(nodes.map((node) => {
    const hue = (node.id * GOLDEN_ANGLE) % 360;
    const lightness = LIGHTNESS[Math.abs(node.id) % LIGHTNESS.length];
    return [String(node.id), `hsl(${hue.toFixed(1)}, 85%, ${lightness}%)`];
  }));
}

// The node list is looked up once per loaded data object, not once per zone.
export function nodeIndex(gathering) {
  let index = indexes.get(gathering);
  if (!index) {
    index = new Map(gathering.nodes.map((node) => [String(node.id), node]));
    indexes.set(gathering, index);
  }
  return index;
}

export function zoneChoices(maps, gathering) {
  const groups = [];
  for (const mapId of Object.keys(maps).sort((a, b) => Number(a) - Number(b))) {
    const map = maps[mapId];
    const zones = [];
    for (const zone of map.zones) {
      const count = nodesInZone(gathering, zone.id).reduce((total, entry) => total + entry.count, 0);
      if (count > 0) zones.push({ ...zone, mapId, continent: map.name, count });
    }
    if (zones.length > 0) {
      zones.sort((a, b) => a.name.localeCompare(b.name, "en"));
      groups.push({ mapId, name: map.name, zones });
    }
  }
  return groups;
}

export function findZone(maps, zoneId) {
  const wanted = String(zoneId);
  for (const mapId of Object.keys(maps)) {
    const zone = maps[mapId].zones.find((candidate) => String(candidate.id) === wanted);
    if (zone) return { ...zone, mapId, continent: maps[mapId].name };
  }
  return null;
}

export function nodesInZone(gathering, zoneId) {
  const spawns = gathering.zones[String(zoneId)];
  if (!spawns) return [];
  const nodes = nodeIndex(gathering);
  const entries = [];
  for (const [nodeId, coords] of Object.entries(spawns)) {
    const points = [];
    for (let index = 0; index + 1 < coords.length; index += 2) {
      points.push({ x: coords[index], y: coords[index + 1] });
    }
    entries.push({ node: nodes.get(nodeId), points, count: coords.length / 2 });
  }
  entries.sort((a, b) => a.node.name.localeCompare(b.node.name, "en"));
  return entries;
}

export function filterBySkill(entries, { kind = "both", herbSkill = 0, miningSkill = 0, showLocked = false } = {}) {
  return entries.filter(({ node }) => {
    const line = nodeKind(node);
    if (kind !== "both" && kind !== line) return false;
    return showLocked || node.skill <= (line === "herb" ? herbSkill : miningSkill);
  });
}

export function zonesForNode(gathering, maps, nodeId) {
  const wanted = String(nodeId);
  const rows = [];
  for (const [zoneId, spawns] of Object.entries(gathering.zones)) {
    const coords = spawns[wanted];
    if (!coords) continue;
    rows.push({ ...findZone(maps, zoneId), count: coords.length / 2 });
  }
  rows.sort((a, b) => b.count - a.count || a.continent.localeCompare(b.continent, "en") || a.name.localeCompare(b.name, "en"));
  return rows;
}
