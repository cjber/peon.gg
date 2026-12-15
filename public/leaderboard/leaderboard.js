// Whose requests and builds have the most points, this month or of all time.

import { el } from "../lib/data.js";
import { placed, standingBar } from "../lib/leaders.js";
import { api, showError, showNews } from "../lib/requests.js";

const byId = (id) => document.getElementById(id);
const period = byId("period");

try {
  const leaders = await api("GET", "/api/leaders");
  byId("lead-wait").remove();
  showNews(leaders.me);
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
  byId("lead-wait")?.remove();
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
