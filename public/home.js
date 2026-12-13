// The home page's route form, over a map of one real journey planned by the same code as the route planner.

import { el, formatTime, loadData } from "./lib/data.js";
import { createMap } from "./lib/map.js";
import { placeLabels, planRoute } from "./lib/route.js";

const JOURNEY = { from: "taxi22", to: "taxi23", faction: "Horde", speed: 7 };
const KALIMDOR = 1;
// World bounds around the journey, with room for its two labels.
const BOUNDS = { minX: -1750, maxX: 2150, minY: -5100, maxY: 800 };

const form = document.getElementById("planner");
const from = document.getElementById("from");
const to = document.getElementById("to");
const error = document.getElementById("planner-error");

let maps;
let travel;
let labels = [];

try {
  [maps, travel] = await Promise.all([loadData("maps.json"), loadData("travel.json")]);
  fillPlaces();
  from.value = labelOf(JOURNEY.from);
  to.value = labelOf(JOURNEY.to);
  form.addEventListener("submit", openRoute);
  form.addEventListener("change", (event) => {
    if (event.target.name !== "faction") return;
    fillPlaces();
    // An end the other side cannot use would only fail on submit.
    for (const input of [from, to]) if (!placeOf(input)) input.value = "";
  });
  document.getElementById("find").disabled = false;
  drawJourney();
} catch {
  error.textContent = "The map could not be loaded. Reload the page to try again.";
  error.hidden = false;
}

function fillPlaces() {
  labels = placeLabels(travel.places, maps, { faction: form.elements.faction.value, druid: false });
  document.getElementById("places").replaceChildren(...labels.map(([label]) => el("option", { value: label })));
}

function labelOf(id) {
  return labels.find(([, place]) => place.id === id)?.[0] ?? "";
}

function placeOf(input) {
  const typed = input.value.trim().toLowerCase();
  return labels.find(([label]) => label.toLowerCase() === typed)?.[1];
}

function openRoute(event) {
  event.preventDefault();
  const unknown = [from, to].find((input) => !placeOf(input));
  error.hidden = !unknown;
  if (unknown) {
    error.textContent = `"${unknown.value.trim()}" is not on the list of places for ${form.elements.faction.value}. Pick one from the list.`;
    unknown.focus();
    return;
  }
  const params = new URLSearchParams({
    from: placeOf(from).id,
    to: placeOf(to).id,
    faction: form.elements.faction.value,
    speed: form.elements.speed.value,
  });
  location.href = "route/?" + params;
}

// On a wide page the form covers the left of the map, so the view widens to keep the journey beside it.
function boundsBeside(canvas) {
  const { minX, maxX, minY, maxY } = BOUNDS;
  const wide = form.offsetWidth < canvas.clientWidth;
  const covered = wide ? (form.offsetLeft + form.offsetWidth) / canvas.clientWidth : 0;
  const span = Math.max((maxY - minY) / (1 - covered), ((maxX - minX) * canvas.clientWidth) / canvas.clientHeight);
  const centre = (minY + maxY) / 2 + (span * covered) / 2;
  return { minX, maxX, minY: centre - span / 2, maxY: centre + span / 2 };
}

function drawJourney() {
  const canvas = document.getElementById("home-map");
  const map = createMap(canvas, maps);
  map.show(KALIMDOR);
  map.fit(boundsBeside(canvas));
  const result = planRoute(travel, { ...JOURNEY, flights: true, druid: false });
  const ends = [JOURNEY.from, JOURNEY.to].map((id) => travel.places.find((place) => place.id === id));
  const names = ends.map((place) => place.name.split(",")[0]);
  map.setPaths(result.legs.map((leg) => ({ map: KALIMDOR, points: leg.points, mode: leg.mode })));
  map.setMarkers(ends.map((place, index) => ({ ...place, shape: "pin", text: index === 0 ? "1" : "", name: names[index] })));
  document
    .getElementById("home-caption")
    .append(el("a", { href: "route/?" + new URLSearchParams(JOURNEY), text: names.join(" to ") }), `, ${formatTime(result.seconds)}`);
}
