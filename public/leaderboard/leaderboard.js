// Whose requests and builds have the most points, this month or of all time.

import { el } from "../lib/data.js";
import { month, placed } from "../lib/leaders.js";
import { api, plural, showError } from "../lib/requests.js";

// The game's own standings, with the points each one starts at.
const STANDINGS = [
  [0, "Neutral"],
  [10, "Friendly"],
  [50, "Honored"],
  [250, "Revered"],
  [1000, "Exalted"],
];

const byId = (id) => document.getElementById(id);
const period = byId("period");

byId("month").textContent = month();
try {
  const leaders = await api("GET", "/api/leaders");
  const render = () => {
    for (const [board, list] of Object.entries(leaders[period.elements.period.value])) {
      byId(board).replaceChildren(...placed(list).map(leaderRow));
      byId(board).parentElement.hidden = list.length === 0;
      byId(`no-${board}`).hidden = list.length > 0;
    }
  };
  period.addEventListener("change", render);
  render();
  byId("lead").hidden = false;
} catch (failure) {
  showError(byId("lead-error"), failure.message);
}

function leaderRow({ place, name, request, title, standing, score }) {
  return el(
    "tr",
    {},
    el("td", { class: "place", text: place }),
    el("td", {}, el("b", { class: "who line", title: name, text: name }), el("a", { class: "line", href: `/requests/${request}`, title, text: title })),
    el("td", { class: "stand" }, standingBar(standing)),
    el("td", { class: "pts" }, el("b", { text: score.toLocaleString("en-GB") })),
  );
}

// All of somebody's points as a reputation bar, filled as far as they are through their standing.
function standingBar(points) {
  const index = STANDINGS.findLastIndex(([start]) => points >= start);
  const [start, name] = STANDINGS[index];
  const [end] = STANDINGS[index + 1] ?? [points];
  const title = STANDINGS[index + 1] ? `${plural(points, "point")} of ${end.toLocaleString("en-GB")}` : plural(points, "point");
  return el(
    "span",
    { class: "rep", title },
    el("progress", { max: end - start || 1, value: points - start || Number(points === end), "aria-hidden": "true" }),
    el("b", {}, name, el("span", { class: "visually-hidden", text: `, ${title}` })),
  );
}
