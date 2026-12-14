// The village on the requests page: six finished houses, the hall under construction and four
// builders at work, drawn as one isometric scene. The plates that name them arrive with each call.

const WIDTH = 1600;
const HEIGHT = 470;
const ORIGIN_X = 960;
const ORIGIN_Y = 338;
const TILE_WIDTH = 66;
const TILE_HEIGHT = 33;
const TILE_RISE = 66;
const STILL_CLOCK = 1.3;
const MAX_PLATE_WIDTH = 150;
const PLATE_FONT = '700 16px "Alegreya Sans"';

// The village stands at a fixed 16:15, so its light is worked out once: the channels each surface is
// lit by, how deep into the evening the windows are, and the two ends of the sky.
const LIGHT = [0.861, 0.611, 0.504];
const NIGHT = 0.539;
const SKY_TOP = "rgb(59,60,92)";
const SKY_BOTTOM = "rgb(211,126,72)";
const WALL_COLOURS = ["#d9c39a", "#c9ab82", "#b9b3a4", "#cfb79b", "#a99c8c", "#d2bfa6"];
const ROOF_COLOURS = ["#9c4a35", "#3f6676", "#6f7d45", "#8a5a34", "#5b4a73", "#a8772f", "#7a3542"];
const LAMPS = [[1.75, 1.5], [-2.3, 1.6]];
const WALK_TO = -2.9;
const HALL = { x: 0, y: 0, height: 1.24, rise: 0.72, wall: "#d9c39a", roof: "#9c4a35", style: 3, seed: 4, lit: 0, smoke: 0, half: 0.88 };
const PACER = { x: -3.5, y: 2.2, colour: "#80639c", seed: 9, walking: true };

// The six finished houses, in plate order, each with the wall and roof of its index.
const HOUSES = [
  [-3.6, 0.6, 0.95, 0],
  [-3.1, -1.2, 1.15, 1],
  [-1.1, -3.2, 1.75, 2],
  [0.7, -3.6, 1.75, 0],
  [1.5, -5.2, 0.95, 2],
  [2.7, -3.1, 0.8, 1],
].map(([x, y, height, style], index) => ({
  x, y, height, style, rise: 0.55, lit: 0.6, smoke: index % 2, half: 0.56, seed: index * 31 + 7,
  wall: WALL_COLOURS[index], roof: index === 5 ? "#4d6a86" : ROOF_COLOURS[(index * 3 + 1) % ROOF_COLOURS.length],
}));

// The four builders, in plate order. The last one walks the road instead of working a bench.
const BUILDERS = [
  { x: -0.75, y: 1.5, colour: "#b5533c", seed: 1 },
  { x: 0.45, y: 1.42, colour: "#3f7f93", seed: 4 },
  { x: 1.55, y: 0.35, colour: "#b98a35", seed: 7 },
  PACER,
];

function lerp(from, to, amount) {
  return from + (to - from) * amount;
}

// A stable number in [0, 1) per pair, so the village looks the same on every load.
function hash(a, b = 0) {
  let value = Math.imul(a * 374761393 + b * 668265263 + 1274126177, 1103515245);
  value = Math.imul(value ^ (value >>> 13), 1274126177);
  return ((value ^ (value >>> 16)) >>> 0) / 4294967296;
}

// A hex colour under the village light; brightness sets one face against its neighbours.
function shade(hex, brightness = 1) {
  const rgb = [1, 3, 5].map((start) => parseInt(hex.slice(start, start + 2), 16));
  return "rgb(" + rgb.map((value, index) => Math.min(255, Math.max(0, value * LIGHT[index] * brightness)) | 0).join(",") + ")";
}

// Isometric projection: a tile is 66 px wide and 33 px deep, a unit of height lifts 66 px, so the
// near corner of each house sits below the one behind it.
function project(x, y, z = 0) {
  return [ORIGIN_X + (x - y) * TILE_WIDTH, ORIGIN_Y + (x + y) * TILE_HEIGHT - z * TILE_RISE];
}

function polygon(context, points, fill) {
  context.beginPath();
  points.forEach((point, index) => (index === 0 ? context.moveTo(point[0], point[1]) : context.lineTo(point[0], point[1])));
  context.closePath();
  context.fillStyle = fill;
  context.fill();
}

function line(context, from, to) {
  context.beginPath();
  context.moveTo(from[0], from[1]);
  context.lineTo(to[0], to[1]);
  context.stroke();
}

// Fills a face given by grid corners as [x, y, z], and a wall between two plan points.
function surface(context, fill, ...corners) {
  polygon(context, corners.map(([x, y, z = 0]) => project(x, y, z)), fill);
}

function wallFace(context, fill, from, to, bottom, top) {
  surface(context, fill, [from[0], from[1], bottom], [to[0], to[1], bottom], [to[0], to[1], top], [from[0], from[1], top]);
}

// Trees are scattered by the hash on every load, keeping clear of the houses, the roads and the
// space under the title card.
const TREES = [];
for (let i = 0; i < 260; i += 1) {
  const x = -11 + hash(i, 1) * 22;
  const y = -9 + hash(i, 2) * 18;
  const [screenX, screenY] = project(x, y);
  if (screenY < 215 || screenY > HEIGHT + 40 || Math.abs(x) + Math.abs(y) < 3.1) continue;
  if (Math.abs(y - 2.3) < 0.8 && x > -6) continue;
  if (screenX < 520 && screenY < 250) continue;
  if (HOUSES.some((house) => Math.hypot(house.x - x, house.y - y) < 1.2)) continue;
  if (HOUSES.some((house) => x > house.x && y > house.y && x - house.x < 2.4 && y - house.y < 2.4)) continue;
  TREES.push({ x, y, size: 1 + hash(i, 4) * 0.6, seed: i });
}

function drawGround({ context }) {
  const sky = context.createLinearGradient(0, 0, 0, 230);
  sky.addColorStop(0, SKY_TOP);
  sky.addColorStop(1, SKY_BOTTOM);
  context.fillStyle = sky;
  context.fillRect(0, 0, WIDTH, HEIGHT);
  for (const [layer, colour, base] of [[1, "#586a78", 150], [2, "#46584f", 185]]) {
    context.beginPath();
    context.moveTo(0, HEIGHT);
    for (let x = 0; x <= WIDTH; x += 12) context.lineTo(x, base - 30 * Math.sin(x / (170 + layer * 60) + layer * 2) - 12 * Math.sin(x / 71 + layer * 5));
    context.lineTo(WIDTH, HEIGHT);
    context.fillStyle = shade(colour, 0.92);
    context.fill();
  }
  polygon(context, [[0, 196], [WIDTH / 2, 172], [WIDTH, 196], [WIDTH, HEIGHT], [0, HEIGHT]], shade("#5f6f40"));
  for (let i = 0; i < 500; i += 1) {
    context.fillStyle = shade(hash(i, 13) < 0.5 ? "#6d7d49" : "#526238");
    context.fillRect(hash(i, 11) * WIDTH, 200 + hash(i, 12) * (HEIGHT - 200), 8 + hash(i, 14) * 12, 2.5);
  }
  polygon(context, [project(-5.2, 1.95), project(14, 1.95), project(14, 2.7), project(-5.2, 2.7)], shade("#a48a61"));
  polygon(context, [project(-1.35, -1.1), project(1.5, -1.1), project(1.5, 1.85), project(-1.35, 1.85)], shade("#97805a"));
  for (let i = 0; i < 150; i += 1) {
    const [x, y] = project(-5 + hash(i, 41) * 17, 2 + hash(i, 42) * 0.7);
    context.fillStyle = shade(hash(i, 45) < 0.5 ? "#8f774f" : "#b69c72");
    context.beginPath();
    context.ellipse(x, y, 7, 3, 0, 0, Math.PI * 2);
    context.fill();
  }
}

function drawTree({ context, clock }, tree) {
  const [x, y] = project(tree.x, tree.y);
  const sway = Math.sin(clock * 0.9 + tree.seed * 5) * 1.5;
  context.fillStyle = "rgba(0,0,0,0.25)";
  context.beginPath();
  context.ellipse(x + 8, y + 2, 22 * tree.size, 9 * tree.size, 0, 0, Math.PI * 2);
  context.fill();
  context.fillStyle = shade("#4d3624");
  context.fillRect(x - 3 * tree.size, y - 14 * tree.size, 6 * tree.size, 15 * tree.size);
  for (let tier = 0; tier < 3; tier += 1) {
    const base = y - (10 + tier * 17) * tree.size;
    const radius = (24 - tier * 6) * tree.size;
    const tip = [x + sway * tier, base - 31 * tree.size];
    polygon(context, [[x - radius, base], tip, [x, base + 5 * tree.size]], shade("#4f6b3c"));
    polygon(context, [[x + radius, base], tip, [x, base + 5 * tree.size]], shade("#3a5231", 0.95));
  }
}

function drawWindows(frame, from, to, z, seed, lit, face) {
  const { context } = frame;
  const half = (0.11 / Math.hypot(to[0] - from[0], to[1] - from[1])) * 1.2;
  const along = (amount) => [lerp(from[0], to[0], amount), lerp(from[1], to[1], amount)];
  const dark = shade("#33404c", face ? 0.8 : 1);
  for (let i = 0; i < 2; i += 1) {
    const centre = (i + 0.5) / 2;
    const [left, right] = [along(centre - half), along(centre + half)];
    const [outerLeft, outerRight] = [along(centre - half * 1.35), along(centre + half * 1.35)];
    wallFace(context, shade("#4a3524", face ? 0.8 : 1), outerLeft, outerRight, z - 0.05, z + 0.31);
    const open = lit > hash(seed, i * 7 + face);
    wallFace(context, open ? "#ffd27a" : dark, left, right, z, z + 0.26);
    if (!open) continue;
    const [glowX, glowY] = project(...along(centre), z + 0.16);
    frame.glows.push({ x: glowX, y: glowY, radius: 34, colour: "255,180,80", alpha: 0.3 * NIGHT });
  }
}

function drawBuilding(frame, building) {
  const { context, clock } = frame;
  const { x, y, height, rise, wall, roof, style, seed, lit, smoke, half } = building;
  const [x0, x1, y0, y1] = [x - half, x + half, y - half, y + half];
  context.globalAlpha = 0.26;
  polygon(context, [project(x0, y1), project(x1, y1), project(x1 + 0.9, y1 - 0.15), project(x1 + 0.9, y0 - 0.15), project(x1, y0)], "#000");
  context.globalAlpha = 1;
  const floors = Math.max(1, Math.round(height / 0.62));
  wallFace(context, shade(wall, 0.98), [x0, y1], [x1, y1], 0, height);
  wallFace(context, shade(wall, 0.7), [x1, y1], [x1, y0], 0, height);
  wallFace(context, shade("#7d7468", 0.98), [x0, y1], [x1, y1], 0, 0.2);
  wallFace(context, shade("#7d7468", 0.68), [x1, y1], [x1, y0], 0, 0.2);
  for (let floor = 1; floor <= floors; floor += 1) {
    const z = Math.min(height, floor * 0.62);
    wallFace(context, shade("#5c3f28"), [x0, y1], [x1, y1], z - 0.07, z);
    wallFace(context, shade("#5c3f28", 0.7), [x1, y1], [x1, y0], z - 0.07, z);
  }
  for (const face of [0, 1]) {
    for (const amount of [0.015, 0.5, 0.985]) {
      if (amount === 0.5 && style === 1) continue;
      const post = face ? [x1, lerp(y1, y0, amount)] : [lerp(x0, x1, amount), y1];
      const offset = face ? post[1] : post[0];
      const from = face ? [x1, offset + 0.045] : [offset - 0.045, y1];
      const to = face ? [x1, offset - 0.045] : [offset + 0.045, y1];
      wallFace(context, shade("#5c3f28", face ? 0.7 : 1), from, to, 0.2, height);
    }
  }
  for (let floor = 0; floor < floors; floor += 1) {
    const z = floor * 0.62 + 0.2;
    if (z + 0.34 > height) continue;
    drawWindows(frame, [x0, y1], [x1, y1], z, seed + floor * 13, lit, 0);
    drawWindows(frame, [x1, y1], [x1, y0], z, seed + floor * 13 + 5, lit, 1);
  }
  const door = [project(x - 0.16, y1), project(x + 0.16, y1), project(x + 0.16, y1, 0.42), project(x, y1, 0.5), project(x - 0.16, y1, 0.42)];
  polygon(context, door, shade("#3a2618"));
  const [outerX0, outerX1, outerY0, outerY1] = [x0 - 0.16, x1 + 0.16, y0 - 0.16, y1 + 0.16];
  const ridge = height + rise;
  if (style === 3) {
    surface(context, shade("#3a2a1c"), [x0, y0, height], [x1, y0, height], [x1, y1, height], [x0, y1, height]);
    context.strokeStyle = shade("#b98a4e", 1.05);
    context.lineWidth = 5;
    for (let i = 0; i < 5; i += 1) {
      const beamX = lerp(x0, x1, i / 4);
      line(context, project(beamX, y0, height), project(beamX, y, ridge));
      line(context, project(beamX, y1, height), project(beamX, y, ridge));
    }
    context.lineWidth = 6;
    line(context, project(x0, y, ridge), project(x1, y, ridge));
    for (const amount of [0.25, 0.5]) {
      const [low, high] = [lerp(height, ridge, amount - 0.25), lerp(height, ridge, amount)];
      const [near, far] = [lerp(y1 + 0.1, y, amount - 0.25), lerp(y1 + 0.1, y, amount)];
      const inset = lerp(x0, x1, 0.62);
      surface(context, shade(roof, amount === 0.25 ? 1 : 0.92), [x0 - 0.08, near, low], [inset, near, low], [inset, far, high], [x0 - 0.08, far, high]);
    }
  } else if (style === 0) {
    polygon(context, [project(x1, y1, height), project(x1, y0, height), project(x1, y, ridge - 0.05)], shade(wall, 0.66));
    surface(context, shade(roof, 0.62), [outerX0, outerY0, height - 0.08], [outerX1, outerY0, height - 0.08], [outerX1, y, ridge], [outerX0, y, ridge]);
    surface(context, shade(roof), [outerX0, outerY1, height - 0.08], [outerX1, outerY1, height - 0.08], [outerX1, y, ridge], [outerX0, y, ridge]);
    context.strokeStyle = shade(roof, 0.78);
    context.lineWidth = 1.4;
    for (let i = 1; i < 6; i += 1) {
      const amount = i / 6;
      const z = lerp(height - 0.08, ridge, amount);
      line(context, project(outerX0, lerp(outerY1, y, amount), z), project(outerX1, lerp(outerY1, y, amount), z));
    }
    surface(context, shade("#5c3f28", 0.85), [outerX1, outerY1, height - 0.08], [outerX1, y, ridge], [outerX1, y, ridge - 0.13], [outerX1, outerY1, height - 0.21]);
    surface(context, shade("#5c3f28", 0.7), [outerX1, outerY0, height - 0.08], [outerX1, y, ridge], [outerX1, y, ridge - 0.13], [outerX1, outerY0, height - 0.21]);
  } else if (style === 1) {
    const peak = project(x, y, height + rise * 1.7);
    polygon(context, [project(outerX0, outerY1, height - 0.06), project(outerX1, outerY1, height - 0.06), peak], shade(roof));
    polygon(context, [project(outerX1, outerY1, height - 0.06), project(outerX1, outerY0, height - 0.06), peak], shade(roof, 0.68));
    context.strokeStyle = shade("#c9a250");
    context.lineWidth = 2.5;
    line(context, peak, [peak[0], peak[1] - 26]);
    const wave = Math.sin(clock * 3 + seed) * 4;
    polygon(context, [[peak[0], peak[1] - 26], [peak[0] + 24, peak[1] - 21 + wave], [peak[0], peak[1] - 13]], shade(roof, 1.35));
  } else {
    const [innerX0, innerX1] = [x - half * 0.45, x + half * 0.45];
    polygon(context, [project(outerX0, outerY1, height - 0.08), project(outerX1, outerY1, height - 0.08), project(innerX1, y, ridge), project(innerX0, y, ridge)], shade(roof));
    polygon(context, [project(outerX1, outerY1, height - 0.08), project(outerX1, outerY0, height - 0.08), project(innerX1, y, ridge)], shade(roof, 0.68));
    context.strokeStyle = shade(roof, 0.8);
    context.lineWidth = 1.4;
    for (let i = 1; i < 6; i += 1) {
      const amount = i / 6;
      const z = lerp(height - 0.08, ridge, amount);
      line(context, project(lerp(outerX0, innerX0, amount), lerp(outerY1, y, amount), z), project(lerp(outerX1, innerX1, amount), lerp(outerY1, y, amount), z));
    }
  }
  if (style === 1 || style === 3) return;
  const [chimneyX, chimneyY] = [x - 0.36, y - 0.22];
  const [base, top] = [height + rise * 0.5, height + rise + 0.45];
  wallFace(context, shade("#8b7a6a"), [chimneyX - 0.13, chimneyY + 0.13], [chimneyX + 0.13, chimneyY + 0.13], base, top);
  wallFace(context, shade("#8b7a6a", 0.65), [chimneyX + 0.13, chimneyY + 0.13], [chimneyX + 0.13, chimneyY - 0.13], base, top);
  for (let i = 0; smoke > 0 && i < 6; i += 1) {
    const amount = (clock * 0.35 + i / 6 + seed * 0.1) % 1;
    const [smokeX, smokeY] = project(chimneyX, chimneyY, height + rise + 0.5 + amount * 1.5);
    context.globalAlpha = 0.3 * smoke * (1 - amount) * Math.min(1, amount * 5);
    context.fillStyle = shade("#d9d3cc");
    context.beginPath();
    context.arc(smokeX + Math.sin(amount * 5 + i) * 8 + amount * 20, smokeY, 5 + amount * 14, 0, Math.PI * 2);
    context.fill();
  }
  context.globalAlpha = 1;
}

// The scaffold stands a little outside the hall's walls while its roof goes on.
function drawScaffold({ context }) {
  const half = 0.9;
  context.strokeStyle = shade("#c79a58", 1.1);
  context.lineWidth = 3;
  for (const amount of [0, 0.33, 0.67, 1]) {
    line(context, project(-half + 2 * half * amount, half), project(-half + 2 * half * amount, half, 1.5));
    line(context, project(half, half - 2 * half * amount), project(half, half - 2 * half * amount, 1.5));
  }
  for (let z = 0.6; z < 1.45; z += 0.7) {
    line(context, project(-half, half, z), project(half, half, z));
    line(context, project(half, half, z), project(half, -half, z));
  }
}

function drawLamp(frame, x, y) {
  const { context } = frame;
  const [screenX, screenY] = project(x, y);
  context.strokeStyle = shade("#3b2f26");
  context.lineWidth = 5;
  line(context, [screenX, screenY], [screenX, screenY - 62]);
  context.fillStyle = "#ffd27a";
  context.fillRect(screenX - 7, screenY - 76, 14, 16);
  frame.glows.push({ x: screenX, y: screenY - 68, radius: 120, colour: "255,190,100", alpha: 0.34 });
}

function drawTimber({ context }) {
  for (const [across, z] of [[0, 0], [0.16, 0], [0.32, 0], [0.08, 0.13], [0.24, 0.13], [0.16, 0.26]]) {
    context.strokeStyle = shade("#8a6238");
    context.lineWidth = 11;
    context.lineCap = "round";
    const end = project(-1.75 + across, 1.65, z);
    line(context, project(-1.75 + across, 0.75, z), end);
    context.fillStyle = shade("#d0a66c");
    context.beginPath();
    context.arc(end[0], end[1], 5, 0, Math.PI * 2);
    context.fill();
  }
  context.lineCap = "butt";
}

function drawHammer({ context, clock }, x, y, seed) {
  const swing = (Math.sin(clock * 8 + seed * 9) + 1) / 2;
  const [handleX, handleY] = [x + 7, y - 19];
  context.save();
  context.translate(handleX, handleY);
  context.rotate(-1.9 + swing * 1.7);
  context.strokeStyle = shade("#8a6238");
  context.lineWidth = 3;
  line(context, [0, 0], [17, 0]);
  context.fillStyle = shade("#b9c0c6");
  context.fillRect(13, -6, 6, 12);
  context.restore();
  if (swing <= 0.93) return;
  const moment = Math.floor(clock * 9);
  context.fillStyle = "#ffd27a";
  for (let spark = 0; spark < 3; spark += 1) {
    context.fillRect(handleX + 15 + hash(spark, moment) * 12, handleY + 6 + hash(spark + 4, moment) * 9, 2.5, 2.5);
  }
}

function drawWorker(frame, x, y, builder) {
  const { context, clock } = frame;
  const { colour, seed, walking } = builder;
  const [anchorX, anchorY] = project(x, y);
  const footY = anchorY - (walking ? Math.abs(Math.sin(clock * 9 + seed)) * 3 : 0);
  context.save();
  context.translate(anchorX, anchorY);
  context.scale(1.95, 1.95);
  context.translate(-anchorX, -anchorY);
  context.fillStyle = "rgba(0,0,0,0.35)";
  context.beginPath();
  context.ellipse(anchorX, anchorY + 1, 10, 4.5, 0, 0, Math.PI * 2);
  context.fill();
  context.strokeStyle = shade("#3b2b20");
  context.lineWidth = 4;
  for (const side of [-1, 1]) {
    const step = walking ? Math.sin(clock * 9 + seed) * 3 * side : 0;
    line(context, [anchorX + side * 3, footY - 9], [anchorX + side * 3 + step, anchorY]);
  }
  polygon(context, [[anchorX - 8, footY - 7], [anchorX + 8, footY - 7], [anchorX + 5.5, footY - 23], [anchorX - 5.5, footY - 23]], shade(colour, 1.15));
  polygon(context, [[anchorX + 1, footY - 7], [anchorX + 8, footY - 7], [anchorX + 5.5, footY - 23], [anchorX + 1, footY - 23]], shade(colour, 0.85));
  context.fillStyle = shade("#86b356", 1.15);
  context.beginPath();
  context.arc(anchorX, footY - 28, 6.4, 0, Math.PI * 2);
  context.fill();
  polygon(context, [[anchorX - 6, footY - 30], [anchorX - 11, footY - 32], [anchorX - 6, footY - 26]], shade("#86b356"));
  polygon(context, [[anchorX + 6, footY - 30], [anchorX + 11, footY - 32], [anchorX + 6, footY - 26]], shade("#86b356"));
  context.fillStyle = "#1d1a12";
  context.fillRect(anchorX - 3.2, footY - 28.5, 1.7, 1.9);
  context.fillRect(anchorX + 1.6, footY - 28.5, 1.7, 1.9);
  polygon(context, [[anchorX - 3.6, footY - 23.5], [anchorX - 2, footY - 23.5], [anchorX - 2.8, footY - 26.3]], "#f3ead2");
  polygon(context, [[anchorX + 2, footY - 23.5], [anchorX + 3.6, footY - 23.5], [anchorX + 2.8, footY - 26.3]], "#f3ead2");
  context.fillStyle = shade(colour, 0.8);
  context.beginPath();
  context.arc(anchorX, footY - 29.5, 6.6, Math.PI, 0);
  context.closePath();
  context.fill();
  if (!walking) drawHammer(frame, anchorX, footY, seed);
  frame.glows.push({ x: anchorX, y: footY - 14, radius: 44, colour: "255,190,110", alpha: 0.16 * NIGHT });
  context.restore();
}

function drawGlows({ context, glows }) {
  context.globalCompositeOperation = "lighter";
  for (const { x, y, radius, colour, alpha } of glows) {
    const gradient = context.createRadialGradient(x, y, 0, x, y, radius);
    gradient.addColorStop(0, "rgba(" + colour + "," + alpha + ")");
    gradient.addColorStop(1, "rgba(" + colour + ",0)");
    context.fillStyle = gradient;
    context.fillRect(x - radius, y - radius, radius * 2, radius * 2);
  }
  context.globalCompositeOperation = "source-over";
}

// A plate stays under 150 px, so a name too long for one is cut with an ellipsis.
function drawPlate(frame, x, y, name, size, colour) {
  const { context } = frame;
  context.font = "700 " + size + 'px "Alegreya Sans"';
  const room = MAX_PLATE_WIDTH - 18;
  let label = name;
  if (context.measureText(label).width > room) {
    while (label.length > 0 && context.measureText(label + "...").width > room) label = label.slice(0, -1);
    label += "...";
  }
  const width = context.measureText(label).width + 18;
  const height = size + 9;
  context.fillStyle = "rgba(11,13,16,0.88)";
  context.beginPath();
  context.roundRect(x - width / 2, y, width, height, 4);
  context.fill();
  context.fillStyle = colour;
  context.textAlign = "center";
  context.textBaseline = "middle";
  context.fillText(label, x, y + height / 2 + 1);
}

function walkingX(clock) {
  const phase = (Math.sin(clock * 0.7 - 0.6) + 1) / 2;
  return lerp(PACER.x, WALK_TO, phase);
}

function drawNames(frame, names) {
  names.houses.forEach((name, index) => {
    if (!name) return;
    const [x, y] = project(HOUSES[index].x + 0.56, HOUSES[index].y + 0.56);
    drawPlate(frame, x, y - 12, name, 15, "#c9c2b2");
  });
  names.builders.forEach((name, index) => {
    if (!name) return;
    const builder = BUILDERS[index];
    const [x, y] = project(builder.walking ? walkingX(frame.clock) : builder.x, builder.y);
    drawPlate(frame, x, y + 7, name, 17, "#f5c451");
  });
}

const SCENE = [
  ...TREES.map((tree) => ({ depth: tree.x + tree.y, draw: (frame) => drawTree(frame, tree) })),
  ...HOUSES.map((house, index) => ({ depth: house.x + house.y, draw: (frame) => drawBuilding(frame, house) })),
  { depth: 0, draw: (frame) => drawBuilding(frame, HALL) },
  { depth: 0, draw: drawScaffold },
  { depth: 1.1, draw: drawTimber },
  ...LAMPS.map(([x, y]) => ({ depth: x + y, draw: (frame) => drawLamp(frame, x, y) })),
  ...BUILDERS.slice(0, 3).map((builder) => ({ depth: builder.x + builder.y, draw: (frame) => drawWorker(frame, builder.x, builder.y, builder) })),
];

// Back to front: the pacer's depth changes as she walks, so the order is rebuilt each frame.
function drawPacer(frame) {
  drawWorker(frame, walkingX(frame.clock), PACER.y, PACER);
}

function drawFrame(context, clock, names) {
  const frame = { context, clock, glows: [] };
  drawGround(frame);
  const pacer = { depth: walkingX(clock) + PACER.y, draw: drawPacer };
  for (const item of [...SCENE, pacer].sort((a, b) => a.depth - b.depth)) item.draw(frame);
  drawGlows(frame);
  drawNames(frame, names);
}

function plateName(name) {
  return name === null || name === undefined ? "" : String(name).trim();
}

const villages = new WeakMap();

function createVillage(canvas) {
  const context = canvas.getContext("2d");
  const ratio = Math.min(window.devicePixelRatio, 2);
  canvas.width = Math.round(WIDTH * ratio);
  canvas.height = Math.round(HEIGHT * ratio);
  const names = { builders: [], houses: [] };
  const reduced = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  let ready = false;
  let onScreen = true;
  let frame = 0;
  let previous = 0;
  let clock = 0;

  function paint(at) {
    context.setTransform(ratio, 0, 0, ratio, 0, 0);
    drawFrame(context, at, names);
  }

  function step(now) {
    frame = 0;
    if (previous) clock += (now - previous) / 1000;
    previous = now;
    paint(clock);
    if (!reduced && onScreen && !document.hidden) frame = requestAnimationFrame(step);
  }

  function stop() {
    if (!frame) return;
    cancelAnimationFrame(frame);
    frame = 0;
    previous = 0;
  }

  function update() {
    if (!ready) return;
    if (reduced) {
      paint(STILL_CLOCK);
    } else if (onScreen && !document.hidden) {
      if (!frame) frame = requestAnimationFrame(step);
    } else {
      stop();
    }
  }

  function setNames(builders, houses) {
    names.builders = builders.slice(0, BUILDERS.length).map(plateName);
    names.houses = houses.slice(0, HOUSES.length).map(plateName);
    update();
  }

  function fontLoaded() {
    ready = true;
    update();
  }

  document.fonts.load(PLATE_FONT).then(fontLoaded, fontLoaded);
  new IntersectionObserver((entries) => {
    onScreen = entries[entries.length - 1].isIntersecting;
    update();
  }).observe(canvas);
  document.addEventListener("visibilitychange", update);

  return { setNames };
}

export function drawVillage(canvas, { builders = [], houses = [] } = {}) {
  let village = villages.get(canvas);
  if (!village) {
    village = createVillage(canvas);
    villages.set(canvas, village);
  }
  village.setNames(builders, houses);
}
