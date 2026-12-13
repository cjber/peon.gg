import { loadData, formatTime, el, glyph } from "../lib/data.js";
import { createMap } from "../lib/map.js";
import { placeLabels, planRoute } from "../lib/route.js";

const SPEEDS = [7, 11.2, 14];

// Places exist in the travel data; an example is skipped when a regenerated data file lacks one.
const EXAMPLES = [
  { label: "Stormwind to Sentinel Hill", from: "taxi2", to: "taxi4", faction: "Alliance" },
  { label: "Orgrimmar to Undercity", from: "taxi23", to: "taxi11", faction: "Horde" },
  { label: "Ironforge to Theramore", from: "taxi6", to: "taxi32", faction: "Alliance" },
];

const fromInput = document.querySelector("#from");
const toInput = document.querySelector("#to");
const fromOptions = document.querySelector("#from-options");
const toOptions = document.querySelector("#to-options");
const factionInputs = document.querySelectorAll("input[name='faction']");
const speedInput = document.querySelector("#speed");
const flightsInput = document.querySelector("#flights");
const druidInput = document.querySelector("#druid");
const planButton = document.querySelector("#plan");
const swapButton = document.querySelector("#swap");
const tool = document.querySelector("#tool");
const summary = document.querySelector("#summary");
const steps = document.querySelector("#steps");
const mapSwitch = document.querySelector("#map-switch");
const canvas = document.querySelector("#route-canvas");

const state = {
  from: null,
  to: null,
  faction: "Alliance",
  speed: 7,
  flights: true,
  druid: false,
};

let maps = null;
let travel = null;
let places = [];
let placesById = new Map();
let visibleById = new Map();
let labels = new Map();
let idLabels = new Map();
let map = null;
let activeMap = null;
let ready = false;

summary.append(el("p", { text: "Loading travel data." }));

try {
  [maps, travel] = await Promise.all([loadData("maps.json"), loadData("travel.json")]);
  places = travel.places;
  placesById = new Map(places.map((place) => [place.id, place]));
  map = createMap(canvas, maps);
  ready = true;
} catch (error) {
  summary.replaceChildren(
    el("p", { class: "error", text: "The planner could not start. " + error.message + " Reload the page to try again." }),
  );
  planButton.disabled = true;
  swapButton.disabled = true;
  fromInput.disabled = true;
  toInput.disabled = true;
}

function readQuery() {
  const params = new URLSearchParams(location.search);
  state.faction = params.get("faction") === "Horde" ? "Horde" : "Alliance";
  const speed = Number(params.get("speed"));
  state.speed = SPEEDS.includes(speed) ? speed : 7;
  state.flights = params.get("flights") !== "0";
  state.druid = params.get("druid") === "1";
  state.from = params.get("from");
  state.to = params.get("to");
  if (state.from && !placesById.has(state.from)) state.from = null;
  if (state.to && !placesById.has(state.to)) state.to = null;
}

function writeQuery() {
  const url = new URL(location.href);
  const params = new URLSearchParams();
  if (state.from) params.set("from", state.from);
  if (state.to) params.set("to", state.to);
  params.set("faction", state.faction);
  params.set("speed", String(state.speed));
  params.set("flights", state.flights ? "1" : "0");
  params.set("druid", state.druid ? "1" : "0");
  url.search = params.toString();
  history.replaceState(null, "", url);
}

function syncControls() {
  for (const input of factionInputs) input.checked = input.value === state.faction;
  speedInput.value = String(state.speed);
  flightsInput.checked = state.flights;
  druidInput.checked = state.druid;
}

function buildLabels() {
  const entries = placeLabels(places, maps, { faction: state.faction, druid: state.druid });
  labels = new Map(entries.map(([label, place]) => [label.toLowerCase(), place.id]));
  idLabels = new Map(entries.map(([label, place]) => [place.id, label]));
  visibleById = new Map(entries.map(([, place]) => [place.id, place]));
  const names = entries.map(([label]) => label);
  fillOptions(fromOptions, names);
  fillOptions(toOptions, names);
}

function fillOptions(datalist, names) {
  datalist.replaceChildren(...names.map((name) => el("option", { value: name })));
}

function syncInputs() {
  fromInput.value = idLabels.get(state.from) ?? "";
  toInput.value = idLabels.get(state.to) ?? "";
}

function readControls() {
  state.faction = document.querySelector("input[name='faction']:checked")?.value ?? "Alliance";
  state.speed = Number(speedInput.value);
  state.flights = flightsInput.checked;
  state.druid = druidInput.checked;
}

function placeFromInput(input) {
  return labels.get(input.value.trim().toLowerCase()) ?? null;
}

function commitInputs() {
  state.from = placeFromInput(fromInput);
  state.to = placeFromInput(toInput);
}

function removeHiddenEnds() {
  if (state.from && !visibleById.has(state.from)) state.from = null;
  if (state.to && !visibleById.has(state.to)) state.to = null;
}

function stepTitle(leg) {
  const name = placesById.get(leg.to)?.name ?? leg.to;
  switch (leg.mode) {
    case "walk":
      return `Walk to ${name}`;
    case "flight":
      return `Fly to ${name}`;
    case "portal":
      return `Take the portal to ${name}`;
    case "boat":
    case "zeppelin":
    case "tram":
    case "lift":
      return `Take the ${leg.mode} to ${name}`;
    default:
      return `Travel to ${name}`;
  }
}

// What the leg involves beyond its time, which has its own column.
function stepMeta(leg) {
  const notes = [];
  if (leg.mode === "walk" || (leg.mode === "flight" && Number.isFinite(leg.yards))) {
    notes.push(`${Math.round(leg.yards).toLocaleString("en-GB")} yards`);
  } else if (leg.period) {
    notes.push(`${formatTime(leg.wait)} waiting, as it leaves every ${formatTime(leg.period)}`);
  }
  if (leg.estimated) notes.push("time estimated");
  return notes.join(", ");
}

function renderSteps(result) {
  if (result.legs.length === 0) return;
  const list = el("ol", { class: "steps" });
  result.legs.forEach((leg, index) => {
    const meta = stepMeta(leg);
    list.append(
      el(
        "li",
        null,
        el("span", { class: "step-number", "aria-hidden": "true", text: String(index + 1) }),
        el("span", { class: "step-glyph" }, glyph(leg.mode)),
        el(
          "span",
          null,
          el("span", { class: "step-title", text: stepTitle(leg) }),
          meta ? el("span", { class: "step-note", text: meta }) : null,
        ),
        el("span", { class: "step-time", text: formatTime(leg.seconds) }),
      ),
    );
  });
  steps.append(list);
}

function exampleIsUsable(example) {
  return [example.from, example.to].every((id) => {
    const place = placesById.get(id);
    return place && (!place.faction || place.faction === example.faction) && !place.class;
  });
}

function renderExamples() {
  const usable = EXAMPLES.filter(exampleIsUsable);
  if (usable.length === 0) return;
  summary.append(
    el("p", { text: "Or start from one of these:" }),
    el(
      "div",
      { class: "entry-links" },
      ...usable.map((example) =>
        el("button", {
          type: "button",
          class: "button-quiet",
          text: example.label,
          click: () => useExample(example),
        }),
      ),
    ),
  );
}

function useExample(example) {
  state.faction = example.faction;
  state.from = example.from;
  state.to = example.to;
  state.flights = true;
  state.druid = false;
  syncControls();
  buildLabels();
  syncInputs();
  showPlan();
}

function boundsOf(points) {
  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  for (let i = 0; i < points.length; i += 2) {
    minX = Math.min(minX, points[i]);
    maxX = Math.max(maxX, points[i]);
    minY = Math.min(minY, points[i + 1]);
    maxY = Math.max(maxY, points[i + 1]);
  }
  if (!Number.isFinite(minX)) return null;
  const padX = Math.max(300, (maxX - minX) * 0.12);
  const padY = Math.max(300, (maxY - minY) * 0.12);
  return { minX: minX - padX, minY: minY - padY, maxX: maxX + padX, maxY: maxY + padY };
}

// The map shows the zone already, so a place there goes by its own name.
function mapName(place) {
  return place.name.split(",")[0];
}

// Without a route the map still shows the chosen place, or the first continent.
function showPlaceMap(shown) {
  map.setPaths([]);
  map.setMarkers(
    shown.map((place) => ({
      id: place.id,
      map: place.map,
      x: place.x,
      y: place.y,
      shape: "pin",
      name: mapName(place),
    })),
  );
  const first = shown.find((place) => maps[place.map]);
  const mapId = first?.map ?? Object.keys(maps)[0];
  if (mapId === undefined || !maps[mapId]) return;
  activeMap = mapId;
  map.show(mapId);
  const onMap = shown.filter((place) => String(place.map) === String(mapId));
  const bounds = boundsOf(onMap.flatMap((place) => [place.x, place.y]));
  if (bounds) map.fit(bounds);
}

function renderMap(result, fromPlace, toPlace) {
  const views = new Map();
  const viewFor = (mapId) => {
    if (!views.has(mapId)) views.set(mapId, { paths: [], markers: new Map(), points: [] });
    return views.get(mapId);
  };
  const mark = (place, text) => {
    const view = viewFor(place.map);
    view.markers.set(place.id, {
      id: place.id,
      map: place.map,
      x: place.x,
      y: place.y,
      shape: "pin",
      text,
      name: mapName(place),
    });
    view.points.push(place.x, place.y);
  };
  const markStop = (place, text) => {
    const view = viewFor(place.map);
    if (view.markers.has(place.id)) return;
    view.markers.set(place.id, {
      id: place.id,
      map: place.map,
      x: place.x,
      y: place.y,
      shape: "pin",
      text,
      label: place.name,
    });
    view.points.push(place.x, place.y);
  };

  mark(fromPlace, "1");
  mark(toPlace);

  // Each pin carries the number of the step that starts there.
  for (const [index, leg] of result.legs.entries()) {
    const a = placesById.get(leg.from);
    const b = placesById.get(leg.to);
    if (!a || !b) continue;
    if (a.map === b.map && Array.isArray(leg.points) && leg.points.length >= 4) {
      const view = viewFor(a.map);
      view.paths.push({ map: a.map, points: leg.points, mode: leg.mode });
      view.points.push(...leg.points);
    }
    markStop(a, String(index + 1));
  }

  map.setPaths([...views.values()].flatMap((view) => view.paths));
  map.setMarkers([...views.values()].flatMap((view) => [...view.markers.values()]));

  const order = [fromPlace.map];
  for (const leg of result.legs) {
    const place = placesById.get(leg.to);
    if (place && !order.includes(place.map)) order.push(place.map);
  }
  const usable = order.filter((mapId) => maps[mapId]);
  if (usable.length === 0) {
    summary.append(
      el("p", {
        text: "This route is on a map that is not drawn here. The steps list the way.",
      }),
    );
    return;
  }
  if (usable.length < order.length) {
    summary.append(
      el("p", {
        text: "Part of this route is on a map that is not drawn here, so the map shows the rest and the steps list every leg.",
      }),
    );
  }

  if (!usable.includes(activeMap)) activeMap = usable[0];

  const show = (mapId) => {
    activeMap = mapId;
    map.show(mapId);
    const bounds = boundsOf(views.get(mapId)?.points ?? []);
    if (bounds) map.fit(bounds);
    for (const button of mapSwitch.querySelectorAll("button")) {
      button.setAttribute("aria-pressed", String(button.dataset.map === String(mapId)));
    }
  };

  if (usable.length === 1) {
    mapSwitch.append(el("span", { class: "map-name", text: maps[usable[0]].name }));
  } else {
    mapSwitch.classList.add("seg");
    for (const mapId of usable) {
      mapSwitch.append(
        el("button", {
          type: "button",
          text: maps[mapId].name,
          "aria-pressed": String(mapId === activeMap),
          dataset: { map: String(mapId) },
          click: () => show(mapId),
        }),
      );
    }
  }

  show(activeMap);
}

// Shows the plan the player asked for. A phone then puts the answer in place of the form, which otherwise
// stays open while its controls are being changed.
function showPlan() {
  render();
  tool.classList.toggle("is-planned", document.getElementById("change") !== null);
}

function submitPlan() {
  commitInputs();
  showPlan();
  const change = document.getElementById("change");
  // The control just used is hidden with the form on a phone.
  if (change?.offsetParent) change.focus();
  summary.scrollIntoView({ block: "nearest" });
}

function render() {
  writeQuery();
  summary.replaceChildren();
  steps.replaceChildren();
  mapSwitch.replaceChildren();
  mapSwitch.className = "map-bar";

  if (!state.from || !state.to) {
    showPlaceMap([state.from, state.to].filter(Boolean).map((id) => placesById.get(id)));
    const unknown = [fromInput, toInput].map((input) => input.value.trim()).find((text) => text && !labels.has(text.toLowerCase()));
    summary.append(
      unknown
        ? el("p", { class: "error", text: `No place matches "${unknown}". Type part of a name and choose it from the list.` })
        : el("p", { text: "Choose a start and a destination." }),
    );
    renderExamples();
    return;
  }

  const fromPlace = placesById.get(state.from);
  const toPlace = placesById.get(state.to);
  const result = planRoute(travel, {
    from: state.from,
    to: state.to,
    faction: state.faction,
    speed: state.speed,
    druid: state.druid,
    flights: state.flights,
  });

  if (!result) {
    showPlaceMap([fromPlace, toPlace]);
    summary.append(
      el("p", {
        class: "error",
        text: "No route found with these settings. Try allowing flight paths, or choose another place.",
      }),
    );
    return;
  }

  if (result.legs.length === 0) {
    summary.append(el("p", { text: "You are already there." }));
  } else {
    const walked = result.legs
      .filter((leg) => leg.mode === "walk")
      .reduce((total, leg) => total + leg.yards, 0);
    const parts = [];
    if (walked > 0) parts.push(`${Math.round(walked).toLocaleString("en-GB")} yards on the ground`);
    if (result.wait > 0) parts.push(`about ${formatTime(result.wait)} of waiting`);
    const notes = [];
    if (parts.length > 0) notes.push(`Includes ${parts.join(" and ")}.`);
    if (result.estimated) notes.push("At least one leg's time is estimated.");
    summary.append(
      el(
        "div",
        { class: "result-head" },
        el("h2", { text: `${fromPlace.name} to ${toPlace.name}` }),
        el("button", {
          type: "button",
          id: "change",
          class: "link-button",
          text: "Change",
          click: () => {
            tool.classList.remove("is-planned");
            fromInput.focus();
          },
        }),
      ),
      el(
        "p",
        { class: "answer" },
        formatTime(result.seconds),
        el("small", { text: result.legs.length === 1 ? " 1 step" : ` ${result.legs.length} steps` }),
      ),
    );
    if (notes.length > 0) summary.append(el("p", { class: "dim", text: notes.join(" ") }));
  }

  renderSteps(result);
  renderMap(result, fromPlace, toPlace);
}

planButton.addEventListener("click", () => {
  if (!ready) return;
  submitPlan();
});

swapButton.addEventListener("click", () => {
  if (!ready) return;
  commitInputs();
  [state.from, state.to] = [state.to, state.from];
  syncInputs();
  render();
});

for (const input of factionInputs) {
  input.addEventListener("change", () => {
    if (!ready) return;
    readControls();
    buildLabels();
    removeHiddenEnds();
    syncInputs();
    render();
  });
}

speedInput.addEventListener("change", () => {
  if (!ready) return;
  readControls();
  render();
});

flightsInput.addEventListener("change", () => {
  if (!ready) return;
  readControls();
  render();
});

// Turning the druid option off hides class restricted places, including a selected one.
druidInput.addEventListener("change", () => {
  if (!ready) return;
  readControls();
  buildLabels();
  removeHiddenEnds();
  syncInputs();
  render();
});

fromInput.addEventListener("change", () => {
  // Enter has already planned a place that is committed again as the field loses focus.
  if (!ready || (state.from && state.from === placeFromInput(fromInput))) return;
  state.from = placeFromInput(fromInput);
  render();
});

toInput.addEventListener("change", () => {
  // Enter has already planned a place that is committed again as the field loses focus.
  if (!ready || (state.to && state.to === placeFromInput(toInput))) return;
  state.to = placeFromInput(toInput);
  render();
});

for (const input of [fromInput, toInput]) {
  input.addEventListener("keydown", (event) => {
    if (!ready || event.key !== "Enter") return;
    event.preventDefault();
    submitPlan();
  });
}

if (ready) {
  readQuery();
  syncControls();
  buildLabels();
  removeHiddenEnds();
  syncInputs();
  showPlan();
}
