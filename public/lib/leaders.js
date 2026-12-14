// What the leaderboard and the home page share about points.

/** "December", the month points are counted in. It turns over at midnight UTC. */
export const month = () => new Date().toLocaleDateString("en-GB", { month: "long", timeZone: "UTC" });

/** Each leader with their place. People with the same score share one. */
export const placed = (leaders) => leaders.map((leader) => ({ ...leader, place: 1 + leaders.findIndex(({ score }) => score === leader.score) }));
