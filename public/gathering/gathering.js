import { el, loadData, slot } from "../lib/data.js";
import { createMap } from "../lib/map.js";
import {
  filterBySkill,
  findZone,
  nodeColours,
  nodeIndex,
  nodeKind,
  nodeShape,
  nodesInZone,
  revealNode,
  zoneChoices,
  zonesForNode,
} from "../lib/gathering.js";

const query = new URLSearchParams(location.search);
const COUNT = new Intl.NumberFormat("en-GB");

const elements = {
  app: document.getElementById("app"),
  results: document.getElementById("results"),
  loading: document.getElementById("loading"),
  title: document.getElementById("title"),
  levels: document.getElementById("levels"),
  mapName: document.getElementById("map-name"),
  error: document.getElementById("load-error"),
  zone: document.getElementById("zone"),
  herbSkill: document.getElementById("herb-skill"),
  miningSkill: document.getElementById("mining-skill"),
  showLocked: document.getElementById("show-locked"),
  legend: document.getElementById("legend"),
  summary: document.getElementById("summary"),
  map: document.getElementById("map"),
  mapLive: document.getElementById("map-live"),
  where: document.getElementById("where-node"),
  whereResult: document.getElementById("where-result"),
  missing: document.getElementById("missing-note"),
  tickAll: document.getElementById("tick-all"),
  tickNone: document.getElementById("tick-none"),
};

const formatCount = (value) => COUNT.format(value);

function skillParam(name) {
  const value = Number.parseInt(query.get(name) ?? "", 10);
  if (!Number.isFinite(value)) return 300;
  return Math.min(300, Math.max(1, value));
}

const state = {
  zone: query.get("z") || null,
  kind: query.get("k") === "herb" || query.get("k") === "ore" ? query.get("k") : "both",
  herbSkill: skillParam("h"),
  miningSkill: skillParam("m"),
  showLocked: query.get("all") === "1",
  selected: query.has("nodes") ? new Set(query.get("nodes").split(",").filter(Boolean)) : null,
  where: query.get("w") || null,
};

let maps = null;
let gathering = null;
let icons = null;
let mapView = null;
let shownZone = null;
let nodesById = null;

// The committed data gives every zone a level range or none at all, never one end.
// Only the capital cities have no level range.
function levelText(low, high) {
  return low === null ? "city" : `level ${low} to ${high}`;
}

function isTicked(nodeId) {
  return state.selected === null || state.selected.has(String(nodeId));
}

function playerSkill(kind) {
  return kind === "herb" ? state.herbSkill : state.miningSkill;
}

function syncUrl() {
  const params = new URLSearchParams();
  params.set("z", state.zone);
  if (state.kind !== "both") params.set("k", state.kind);
  if (state.herbSkill !== 300) params.set("h", String(state.herbSkill));
  if (state.miningSkill !== 300) params.set("m", String(state.miningSkill));
  if (state.showLocked) params.set("all", "1");
  if (state.selected !== null) params.set("nodes", [...state.selected].join(","));
  if (state.where) params.set("w", state.where);
  history.replaceState(null, "", `${location.pathname}?${params.toString()}`);
}

function renderSummary(ticked, hidden) {
  const points = ticked.reduce((total, entry) => total + entry.count, 0);
  const shown = `${formatCount(points)} possible spawn ${points === 1 ? "point" : "points"} on the map.`;
  const locked = hidden > 0 ? ` ${formatCount(hidden)} ${hidden === 1 ? "node needs" : "nodes need"} more skill.` : "";
  elements.summary.textContent = shown + locked;
}

function renderLegend(entries, colours) {
  elements.legend.replaceChildren();
  if (entries.length === 0) {
    elements.legend.append(el("li", { text: "No nodes in this zone match. Raise your skill or show both herbs and ore." }));
    return;
  }
  for (const entry of entries) {
    const id = String(entry.node.id);
    const kind = nodeKind(entry.node);
    const checkbox = el("input", { type: "checkbox", value: id, change: () => setTicked(id, checkbox.checked) });
    checkbox.checked = isTicked(id);

    const swatch = el("span", { class: "swatch", "aria-hidden": "true" });
    swatch.style.setProperty("--swatch", colours.get(id));
    if (nodeShape(entry.node) === "diamond") swatch.classList.add("is-diamond");

    const locked = entry.node.skill > playerSkill(kind);
    const label = el(
      "label",
      { class: "node-row", dataset: { nodeRow: id } },
      checkbox,
      swatch,
      slot(icons.nodes[id], "small"),
      el("span", { class: "node-name", text: entry.node.name }),
      el("span", { class: "node-number" }, el("span", { class: "visually-hidden", text: locked ? "needs skill " : "skill " }), el("span", { class: locked ? "error" : null, text: entry.node.skill })),
      el("span", { class: "node-number" }, formatCount(entry.count), el("span", { class: "visually-hidden", text: entry.count === 1 ? " place" : " places" })),
    );
    elements.legend.append(el("li", null, label));
  }
}

function drawMap(zone, ticked, colours) {
  const markers = [];
  for (const entry of ticked) {
    const id = String(entry.node.id);
    for (const point of entry.points) {
      markers.push({
        x: point.x,
        y: point.y,
        map: zone.mapId,
        color: colours.get(id),
        shape: nodeShape(entry.node),
        label: entry.node.name,
        id,
      });
    }
  }
  const zoneKey = String(zone.id);
  if (shownZone !== zoneKey) {
    mapView.show(zone.mapId);
    mapView.fit({ minX: zone.minX, minY: zone.minY, maxX: zone.maxX, maxY: zone.maxY });
    shownZone = zoneKey;
  }
  mapView.setMarkers(markers);
  const levels = levelText(zone.low, zone.high);
  elements.title.textContent = zone.name;
  elements.levels.textContent = levels[0].toUpperCase() + levels.slice(1);
  elements.mapName.textContent = maps[zone.mapId].name;
  elements.map.setAttribute(
    "aria-label",
    `${zone.name}: ${formatCount(markers.length)} possible spawn ${markers.length === 1 ? "point" : "points"}. Arrow keys pan, plus and minus zoom.`,
  );
}

function render() {
  const zone = findZone(maps, state.zone);
  const all = nodesInZone(gathering, state.zone);
  const visible = filterBySkill(all, {
    kind: state.kind,
    herbSkill: state.herbSkill,
    miningSkill: state.miningSkill,
    showLocked: state.showLocked,
  });
  const colours = nodeColours(visible.map((entry) => entry.node));
  const ticked = visible.filter((entry) => isTicked(entry.node.id));
  const hidden = state.showLocked ? 0 : all.filter((entry) => {
    const kind = nodeKind(entry.node);
    return (state.kind === "both" || state.kind === kind) && entry.node.skill > playerSkill(kind);
  }).length;

  renderSummary(ticked, hidden);
  renderLegend(visible.toSorted((a, b) => b.count - a.count), colours);
  drawMap(zone, ticked, colours);
  syncUrl();
}

function renderWhere() {
  const node = nodesById.get(String(state.where));
  const rows = zonesForNode(gathering, maps, node.id);
  const points = rows.reduce((total, row) => total + row.count, 0);
  elements.whereResult.replaceChildren(el("p", {
    text: `${node.name}: ${formatCount(rows.length)} ${rows.length === 1 ? "zone" : "zones"}, ${formatCount(points)} possible spawn ${points === 1 ? "point" : "points"}.`,
  }));

  const list = el("ul", { class: "where-list" });
  for (const row of rows) {
    list.append(
      el(
        "li",
        null,
        el("button", { class: "link-button", type: "button", text: row.name, click: () => openZone(row.id, node.id) }),
        `${levelText(row.low, row.high)}, ${formatCount(row.count)} ${row.count === 1 ? "place" : "places"}`,
      ),
    );
  }
  elements.whereResult.append(list);
}

function syncControls() {
  document.querySelector(`input[name="kind"][value="${state.kind}"]`).checked = true;
  elements.herbSkill.value = String(state.herbSkill);
  elements.miningSkill.value = String(state.miningSkill);
  elements.showLocked.checked = state.showLocked;
  elements.zone.value = state.zone;
  elements.where.value = state.where;
}

function openZone(zoneId, nodeId) {
  const next = revealNode(state, nodesById.get(String(nodeId)));
  state.zone = String(zoneId);
  state.kind = next.kind;
  state.showLocked = next.showLocked;
  state.selected = next.selected;
  state.where = String(nodeId);
  syncControls();
  render();
  elements.map.scrollIntoView({ block: "nearest" });
  elements.map.focus({ preventScroll: true });
}

function setTicked(id, checked) {
  if (state.selected === null) {
    state.selected = new Set(nodesInZone(gathering, state.zone).map((entry) => String(entry.node.id)));
  }
  if (checked) state.selected.add(id);
  else state.selected.delete(id);
  render();
  // The legend is rebuilt, so put focus back on the checkbox the keyboard user just changed.
  elements.legend.querySelector(`[data-node-row="${id}"] input`)?.focus();
}

function highlightNode(id) {
  const active = elements.legend.querySelector(`[data-node-row="${id}"]`);
  if (!active) return;
  elements.legend.querySelector(".is-active")?.classList.remove("is-active");
  active.classList.add("is-active");
  const entry = nodesInZone(gathering, state.zone).find((candidate) => String(candidate.node.id) === String(id));
  if (entry) {
    elements.mapLive.textContent = `${entry.node.name}: ${formatCount(entry.count)} possible ${entry.count === 1 ? "spawn point" : "spawn points"} in this zone.`;
  }
}

function clampSkill(input, current) {
  const value = Number.parseInt(input.value, 10);
  if (!Number.isFinite(value)) {
    input.value = String(current);
    return current;
  }
  const clamped = Math.min(300, Math.max(1, value));
  input.value = String(clamped);
  return clamped;
}

function bindControls() {
  elements.zone.addEventListener("change", () => {
    state.zone = elements.zone.value;
    state.selected = null;
    render();
  });

  document.querySelectorAll('input[name="kind"]').forEach((radio) => {
    radio.addEventListener("change", () => {
      if (!radio.checked) return;
      state.kind = radio.value;
      render();
    });
  });

  elements.herbSkill.addEventListener("change", () => {
    state.herbSkill = clampSkill(elements.herbSkill, state.herbSkill);
    render();
  });
  elements.miningSkill.addEventListener("change", () => {
    state.miningSkill = clampSkill(elements.miningSkill, state.miningSkill);
    render();
  });

  elements.showLocked.addEventListener("change", () => {
    state.showLocked = elements.showLocked.checked;
    render();
  });

  elements.tickAll.addEventListener("click", () => {
    state.selected = null;
    render();
  });
  elements.tickNone.addEventListener("click", () => {
    state.selected = new Set();
    render();
  });

  elements.where.addEventListener("change", () => {
    state.where = elements.where.value;
    renderWhere();
    syncUrl();
  });
}

async function start() {
  try {
    [maps, gathering, icons] = await Promise.all([loadData("maps.json"), loadData("gathering.json"), loadData("icons.json")]);
  } catch (error) {
    elements.loading.hidden = true;
    elements.error.hidden = false;
    elements.error.textContent = `Could not load the gathering data. ${error.message} Reload the page to try again.`;
    return;
  }

  nodesById = nodeIndex(gathering);
  const missing = gathering.missing;
  if (missing.length > 0) {
    elements.missing.hidden = false;
    elements.missing.textContent = `No known positions yet: ${missing.join(", ")}. ${missing.length === 1 ? "It is" : "They are"} not on the maps.`;
  }

  const groups = zoneChoices(maps, gathering);
  const zones = groups.flatMap((group) => group.zones);
  for (const group of groups) {
    const optgroup = el("optgroup", { label: group.name });
    for (const zone of group.zones) {
      optgroup.append(el("option", { value: String(zone.id), text: `${zone.name}, ${levelText(zone.low, zone.high)}` }));
    }
    elements.zone.append(optgroup);
  }

  const sortedNodes = [...gathering.nodes].sort((a, b) => a.name.localeCompare(b.name, "en"));
  for (const node of sortedNodes) {
    elements.where.append(el("option", { value: String(node.id), text: `${node.name} (${nodeKind(node)})` }));
  }
  if (!nodesById.has(String(state.where))) state.where = String(sortedNodes[0].id);

  elements.loading.hidden = true;
  elements.app.hidden = false;
  elements.results.hidden = false;

  if (!zones.some((zone) => String(zone.id) === state.zone)) {
    const elwynn = zones.find((zone) => zone.name === "Elwynn Forest");
    state.zone = String((elwynn ?? zones[0]).id);
  }
  syncControls();

  mapView = createMap(elements.map, maps, { onSelect: highlightNode });
  bindControls();
  render();
  renderWhere();
}

start();
