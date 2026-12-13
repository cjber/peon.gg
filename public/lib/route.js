// Fastest journey through the travel graph: directed rides plus walking pairs.

const BOARDING_SECONDS = 3;

// A ride without a known timetable cannot be timed, so it never becomes an edge: an unknown wait
// would otherwise look shorter than a measured one.
function rideTiming(ride) {
  if (!Number.isFinite(ride.seconds)) return null;
  if (ride.mode === "flight" || ride.mode === "portal") {
    return { seconds: ride.seconds, wait: 0, estimated: Boolean(ride.estimated) };
  }
  if (!(Number.isFinite(ride.period) && ride.period > 0)) return null;
  const wait = BOARDING_SECONDS + ride.period / 2;
  return { seconds: ride.seconds + wait, wait, estimated: Boolean(ride.estimated) };
}

function polylineLength(points) {
  let yards = 0;
  for (let i = 2; i < points.length; i += 2) {
    const dx = points[i] - points[i - 2];
    const dy = points[i + 1] - points[i - 1];
    yards += Math.hypot(dx, dy);
  }
  return yards;
}

function addEdge(edges, from, to, edge) {
  edges[from].push({ ...edge, from, to });
}

// A leg's points follow its places, so a chain of walk edges draws as one line.
function joinPoints(a, b) {
  if (!a || a.length < 2) return b ? b.slice() : [];
  if (!b || b.length < 2) return a.slice();
  if (a[a.length - 2] === b[0] && a[a.length - 1] === b[1]) return a.concat(b.slice(2));
  return a.concat(b);
}

function before(a, b) {
  return a.distance < b.distance || (a.distance === b.distance && a.node < b.node);
}

class Queue {
  constructor() {
    this.items = [];
  }

  push(item) {
    const items = this.items;
    items.push(item);
    let i = items.length - 1;
    while (i > 0) {
      const parent = (i - 1) >> 1;
      if (!before(items[i], items[parent])) break;
      [items[i], items[parent]] = [items[parent], items[i]];
      i = parent;
    }
  }

  pop() {
    const items = this.items;
    const first = items[0];
    const last = items.pop();
    if (items.length > 0) {
      items[0] = last;
      let i = 0;
      for (;;) {
        const left = i * 2 + 1;
        const right = left + 1;
        let smallest = i;
        if (left < items.length && before(items[left], items[smallest])) smallest = left;
        if (right < items.length && before(items[right], items[smallest])) smallest = right;
        if (smallest === i) break;
        [items[i], items[smallest]] = [items[smallest], items[i]];
        i = smallest;
      }
    }
    return first;
  }

  get size() {
    return this.items.length;
  }
}

/**
 * The places a traveller can pick: their own faction or neutral, and class restricted places only
 * for a druid.
 * @param {object[]} places
 * @param {{ faction?: string | null, druid?: boolean }} options
 */
export function visiblePlaces(places, options = {}) {
  const { faction = null, druid = false } = options;
  if (!Array.isArray(places)) return [];
  return places.filter(
    (place) =>
      (!place.faction || place.faction === faction) &&
      (!place.class || (druid && place.class === "DRUID")),
  );
}

// [label, place] for every place a faction can use, sorted by name. A name shared by two places gains its map's
// name, so a label always means one place.
export function placeLabels(places, maps, options) {
  const visible = visiblePlaces(places, options);
  const counts = new Map();
  for (const place of visible) counts.set(place.name, (counts.get(place.name) ?? 0) + 1);
  return visible
    .toSorted((a, b) => a.name.localeCompare(b.name, "en-GB"))
    .map((place) => [counts.get(place.name) > 1 ? `${place.name} (${maps[place.map].name})` : place.name, place]);
}

/**
 * Plan the fastest route between two places.
 * @param {object} travel the travel graph: places, directed rides and walk pairs
 * @param {{ from: string, to: string, faction: string, speed: number, druid: boolean, flights: boolean }} options
 * @returns {null | { seconds: number, wait: number, estimated: boolean, legs: object[] }}
 */
export function planRoute(travel, options) {
  if (!travel || !Array.isArray(travel.places)) return null;
  const places = travel.places;
  const { from, to, faction, druid = false, flights = true } = options ?? {};
  const walkSpeed = options?.speed ?? 7;
  if (!(walkSpeed > 0)) return null;

  const indexById = new Map(places.map((place, index) => [place.id, index]));
  const start = indexById.get(from);
  const end = indexById.get(to);
  if (start === undefined || end === undefined) return null;
  if (start === end) return { seconds: 0, wait: 0, estimated: false, legs: [] };

  const edges = places.map(() => []);

  for (const walk of travel.walks ?? []) {
    if (!Array.isArray(walk) || walk.length < 4) continue;
    const [fromIndex, toIndex, forward, back] = walk;
    const a = places[fromIndex];
    const b = places[toIndex];
    if (!a || !b) continue;
    if (Number.isFinite(forward) && forward >= 0) {
      addEdge(edges, fromIndex, toIndex, {
        mode: "walk",
        seconds: forward / walkSpeed,
        wait: 0,
        yards: forward,
        estimated: Boolean(walk[4]),
        period: null,
        points: [a.x, a.y, b.x, b.y],
      });
    }
    if (Number.isFinite(back) && back >= 0) {
      addEdge(edges, toIndex, fromIndex, {
        mode: "walk",
        seconds: back / walkSpeed,
        wait: 0,
        yards: back,
        estimated: Boolean(walk[4]),
        period: null,
        points: [b.x, b.y, a.x, a.y],
      });
    }
  }

  for (const ride of travel.rides ?? []) {
    const fromIndex = indexById.get(ride.from);
    const toIndex = indexById.get(ride.to);
    if (fromIndex === undefined || toIndex === undefined || fromIndex === toIndex) continue;
    if (ride.faction && ride.faction !== faction) continue;
    if (ride.class && (ride.class !== "DRUID" || !druid)) continue;
    const a = places[fromIndex];
    const b = places[toIndex];
    // A flight master is a stop for flights only; other rides dock elsewhere.
    if (ride.mode === "flight" && (!flights || a.kind !== "flight" || b.kind !== "flight")) continue;
    const timing = rideTiming(ride);
    if (!timing) continue;
    const points =
      Array.isArray(ride.points) && ride.points.length >= 4 ? ride.points.map(Number) : null;
    addEdge(edges, fromIndex, toIndex, {
      ...timing,
      mode: ride.mode,
      yards: points ? polylineLength(points) : null,
      period: Number.isFinite(ride.period) ? ride.period : null,
      points,
    });
  }

  // A flight costs 3 s of boarding unless it continues the flight run you arrived on, so a search
  // state is the place plus whether the last leg was a flight.
  const distances = new Array(places.length * 2).fill(Infinity);
  const previous = new Array(places.length * 2).fill(null);
  const startState = start * 2;
  const queue = new Queue();
  let endState = -1;
  distances[startState] = 0;
  queue.push({ node: startState, distance: 0 });

  while (queue.size > 0) {
    const { node: state, distance } = queue.pop();
    if (distance > distances[state]) continue;
    if ((state >> 1) === end) {
      endState = state;
      break;
    }
    const arrivedByFlight = state & 1;
    for (const edge of edges[state >> 1]) {
      const boarding = edge.mode === "flight" && !arrivedByFlight ? BOARDING_SECONDS : 0;
      const nextState = edge.to * 2 + (edge.mode === "flight" ? 1 : 0);
      const next = distance + edge.seconds + boarding;
      if (next < distances[nextState]) {
        distances[nextState] = next;
        previous[nextState] = { from: state, edge, boarding };
        queue.push({ node: nextState, distance: next });
      }
    }
  }

  if (endState < 0) return null;

  const route = [];
  for (let state = endState; state !== startState; state = previous[state].from) {
    const { edge, boarding } = previous[state];
    route.push({
      mode: edge.mode,
      from: places[edge.from].id,
      to: places[edge.to].id,
      seconds: edge.seconds + boarding,
      wait: edge.wait + boarding,
      yards: edge.yards,
      estimated: edge.estimated,
      period: edge.period,
      points: edge.points ? edge.points.slice() : null,
    });
  }
  route.reverse();

  // Merge consecutive walking edges so the steps read as one walk.
  const legs = [];
  for (const edge of route) {
    const last = legs[legs.length - 1];
    if (edge.mode === "walk" && last?.mode === "walk" && last.to === edge.from) {
      last.to = edge.to;
      last.seconds += edge.seconds;
      last.yards += edge.yards;
      last.points = joinPoints(last.points, edge.points);
      last.estimated = last.estimated || edge.estimated;
      continue;
    }
    legs.push(edge);
  }

  let seconds = 0;
  let wait = 0;
  for (const leg of legs) {
    seconds += leg.seconds;
    wait += leg.wait;
  }

  return {
    seconds,
    wait,
    estimated: legs.some((leg) => leg.estimated),
    legs,
  };
}
