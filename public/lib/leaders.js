// What the pages share about points.

import { el } from "./data.js";
import { plural } from "./requests.js";

// The game's own standings, with the points each one starts at.
const STANDINGS = [
  [0, "Neutral"],
  [10, "Friendly"],
  [50, "Honored"],
  [250, "Revered"],
  [1000, "Exalted"],
];

/** "December", the month points are counted in. It turns over at midnight UTC. */
export const month = () => new Date().toLocaleDateString("en-GB", { month: "long", timeZone: "UTC" });

/** Each leader with their place. People with the same score share one. */
export const placed = (leaders) => leaders.map((leader) => ({ ...leader, place: 1 + leaders.findIndex(({ score }) => score === leader.score) }));

/** All of somebody's points as a reputation bar, filled as far as they are through their standing. */
export function standingBar(points) {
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
