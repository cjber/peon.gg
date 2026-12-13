// Canvas world map: north is up, x grows north and y grows west. The world-to-image maths is exported
// free of the DOM so it can be tested in Node.

const MAX_PIXEL_RATIO = 3;
const WHEEL_RATE = 0.0015;
const KEY_PAN = 60;
const HIT_RADIUS = 12;
const MARKER_RADIUS = 4.5;
const PIN_RADIUS = 13;
const TITLE_FONT = 'Grenze, Georgia, serif';
const TEXT_FONT = '"Alegreya Sans", system-ui, sans-serif';
// The open sea of the map images, so the canvas around an image reads as more of the same water.
const GROUND = "#0f1b26";
const CASING = "#0b0d10";
const GOLD = "#f5c451";
const PLACE = "#fff3d2";
const LEVEL = "#ddd3bb";
const SEA = "#7fd0f5";
const TRACK = "#ffb27a";

const PATH_STYLES = {
  walk: { color: "#ffffff", width: 4, dash: [0.1, 8] },
  flight: { color: GOLD, width: 4, dash: null },
  boat: { color: SEA, width: 4, dash: [12, 8] },
  zeppelin: { color: SEA, width: 4, dash: [12, 8] },
  portal: { color: "#c79bff", width: 4, dash: null },
  tram: { color: TRACK, width: 4, dash: [12, 8] },
  lift: { color: TRACK, width: 4, dash: [12, 8] },
};

function clamp(value, min, max) {
  return Math.min(Math.max(value, min), max);
}

function mapBounds(map) {
  return {
    minX: map.xMax - map.height * map.res,
    maxX: map.xMax,
    minY: map.yMax - map.width * map.res,
    maxY: map.yMax,
  };
}

export function project(view, x, y, width, height) {
  return {
    x: width / 2 - (y - view.centerY) * view.scale,
    y: height / 2 - (x - view.centerX) * view.scale,
  };
}

export function unproject(view, px, py, width, height) {
  return {
    x: view.centerX + (height / 2 - py) / view.scale,
    y: view.centerY + (width / 2 - px) / view.scale,
  };
}

function clampView(view, map, width, height) {
  const rect = mapBounds(map);
  const halfX = height / 2 / view.scale;
  const halfY = width / 2 / view.scale;
  return {
    centerX: rect.maxX - rect.minX <= halfX * 2
      ? (rect.minX + rect.maxX) / 2
      : clamp(view.centerX, rect.minX + halfX, rect.maxX - halfX),
    centerY: rect.maxY - rect.minY <= halfY * 2
      ? (rect.minY + rect.maxY) / 2
      : clamp(view.centerY, rect.minY + halfY, rect.maxY - halfY),
    scale: view.scale,
  };
}

function maxScaleFor(map, minScale) {
  return Math.max(minScale * 2, Math.min(8 / map.res, minScale * 12));
}

export function fitView(map, bounds, width, height, padding = 24) {
  const rect = mapBounds(map);
  const canvasWidth = width || 1;
  const canvasHeight = height || 1;
  const pad = Math.min(padding, canvasWidth / 4, canvasHeight / 4);
  const usableWidth = Math.max(canvasWidth - pad * 2, 8);
  const usableHeight = Math.max(canvasHeight - pad * 2, 8);
  const mapSpanY = rect.maxY - rect.minY;
  const mapSpanX = rect.maxX - rect.minX;
  const minScale = Math.min(usableWidth / mapSpanY, usableHeight / mapSpanX);
  const maxScale = maxScaleFor(map, minScale);
  const target = bounds || rect;
  const minX = Math.min(target.minX, target.maxX);
  const minY = Math.min(target.minY, target.maxY);
  const maxX = Math.max(target.minX, target.maxX);
  const maxY = Math.max(target.minY, target.maxY);
  const rawSpanY = maxY - minY;
  const rawSpanX = maxX - minX;
  // A zero span would divide by zero, so fit the smallest useful box around the centre instead.
  const spanY = rawSpanY > 1e-6 ? rawSpanY : Math.min(mapSpanY, 200);
  const spanX = rawSpanX > 1e-6 ? rawSpanX : Math.min(mapSpanX, 200);
  const scale = clamp(Math.min(usableWidth / spanY, usableHeight / spanX), minScale, maxScale);
  return clampView({
    centerX: (minX + maxX) / 2,
    centerY: (minY + maxY) / 2,
    scale,
  }, map, canvasWidth, canvasHeight);
}

function overlaps(a, b) {
  return a.x < b.x + b.width && b.x < a.x + a.width
    && a.y < b.y + b.height && b.y < a.y + a.height;
}

function tracePath(context, points) {
  context.beginPath();
  context.moveTo(points[0].x, points[0].y);
  for (let i = 1; i < points.length; i += 1) context.lineTo(points[i].x, points[i].y);
}

export function createMap(canvas, maps, { onSelect } = {}) {
  const context = canvas.getContext("2d");
  const imageCache = new Map();
  const pointers = new Map();

  let currentId = null;
  let view = null;
  let pendingFit;
  let markers = [];
  let paths = [];
  let hover = null;
  let drag = null;
  let pinch = null;
  let suppressClick = false;
  let width = 0;
  let height = 0;
  let dpr = 1;
  let frame = 0;

  canvas.tabIndex = 0;
  canvas.style.display = "block";
  // One finger scrolls the page past the map; two move and zoom it.
  canvas.style.touchAction = "pan-y";
  canvas.style.cursor = "grab";
  canvas.setAttribute("role", "application");
  canvas.setAttribute("aria-label", "Map. Choose a map to begin.");

  function imageFor(id) {
    let entry = imageCache.get(id);
    if (entry) return entry;
    entry = { img: null, ready: false, failed: false };
    imageCache.set(id, entry);
    const image = new Image();
    image.decoding = "async";
    entry.img = image;
    image.onload = () => {
      entry.ready = true;
      invalidate();
    };
    image.onerror = () => {
      entry.failed = true;
      invalidate();
    };
    image.src = new URL(`../data/${maps[id].image}`, import.meta.url).href;
    return entry;
  }

  function measure() {
    const rect = canvas.getBoundingClientRect();
    width = rect.width;
    height = rect.height;
    dpr = Math.min(window.devicePixelRatio, MAX_PIXEL_RATIO);
    const pixelWidth = Math.max(1, Math.round(width * dpr));
    const pixelHeight = Math.max(1, Math.round(height * dpr));
    if (canvas.width !== pixelWidth) canvas.width = pixelWidth;
    if (canvas.height !== pixelHeight) canvas.height = pixelHeight;
  }

  function invalidate() {
    if (frame) return;
    frame = requestAnimationFrame(() => {
      frame = 0;
      draw();
    });
  }

  function scaleLimits(map) {
    const whole = fitView(map, null, width, height);
    return { min: whole.scale, max: maxScaleFor(map, whole.scale) };
  }

  function ensureView(map) {
    if (pendingFit !== undefined) {
      view = fitView(map, pendingFit, width, height);
      pendingFit = undefined;
    } else if (!view) {
      view = fitView(map, null, width, height);
    } else {
      const limits = scaleLimits(map);
      view = clampView({
        centerX: view.centerX,
        centerY: view.centerY,
        scale: clamp(view.scale, limits.min, limits.max),
      }, map, width, height);
    }
  }

  function drawMessage(message) {
    context.fillStyle = LEVEL;
    context.font = `500 18px ${TEXT_FONT}`;
    context.textAlign = "center";
    context.textBaseline = "middle";
    context.fillText(message, width / 2, height / 2);
  }

  function drawImageSlice(map, image) {
    const rect = mapBounds(map);
    const halfHeight = height / 2 / view.scale;
    const halfWidth = width / 2 / view.scale;
    const north = Math.min(rect.maxX, view.centerX + halfHeight);
    const south = Math.max(rect.minX, view.centerX - halfHeight);
    const west = Math.min(rect.maxY, view.centerY + halfWidth);
    const east = Math.max(rect.minY, view.centerY - halfWidth);
    if (north <= south || west <= east) return;
    const sourceX = (rect.maxY - west) / map.res;
    const sourceY = (rect.maxX - north) / map.res;
    const sourceWidth = (west - east) / map.res;
    const sourceHeight = (north - south) / map.res;
    const topLeft = project(view, north, west, width, height);
    context.imageSmoothingEnabled = true;
    context.drawImage(
      image,
      sourceX,
      sourceY,
      sourceWidth,
      sourceHeight,
      topLeft.x,
      topLeft.y,
      sourceWidth * map.res * view.scale,
      sourceHeight * map.res * view.scale,
    );
  }

  function drawText(text, x, y, colour) {
    context.lineJoin = "round";
    context.lineWidth = 4;
    context.strokeStyle = CASING;
    context.strokeText(text, x, y);
    context.fillStyle = colour;
    context.fillText(text, x, y);
  }

  function drawLabels(map) {
    const placed = [];
    const place = (name, x, y, levels) => {
      context.font = `600 21px ${TITLE_FONT}`;
      const labelWidth = context.measureText(name).width;
      const box = { x: x - labelWidth / 2 - 4, y: y - 12, width: labelWidth + 8, height: levels ? 42 : 24 };
      if (box.x < 2 || box.x + box.width > width - 2 || box.y < 2 || box.y + box.height > height - 2) return;
      if (placed.some((other) => overlaps(other, box))) return;
      placed.push(box);
      drawText(name, x, y, PLACE);
      if (!levels) return;
      context.font = `500 14px ${TEXT_FONT}`;
      drawText(levels, x, y + 20, LEVEL);
    };
    context.textAlign = "center";
    context.textBaseline = "middle";
    context.font = `600 21px ${TITLE_FONT}`;

    // A journey's ends are named first, so a zone's name gives way to them.
    for (const marker of markers) {
      if (marker.shape !== "pin" || String(marker.map) !== currentId) continue;
      const point = project(view, marker.x, marker.y, width, height);
      placed.push({ x: point.x - 15, y: point.y - 15, width: 30, height: 30 });
    }
    for (const marker of markers) {
      if (!marker.name || String(marker.map) !== currentId) continue;
      const point = project(view, marker.x, marker.y, width, height);
      const half = context.measureText(marker.name).width / 2 + 8;
      place(marker.name, clamp(point.x, half, Math.max(half, width - half)), point.y + 30);
    }

    const zones = map.zones
      .map((zone) => ({
        name: zone.name,
        levels: zone.low ? `${zone.low} to ${zone.high}` : "",
        point: project(view, (zone.minX + zone.maxX) / 2, (zone.minY + zone.maxY) / 2, width, height),
        zoneWidth: (zone.maxY - zone.minY) * view.scale,
        zoneHeight: (zone.maxX - zone.minX) * view.scale,
      }))
      .filter((zone) => zone.zoneWidth >= 28 && zone.zoneHeight >= 14)
      .sort((a, b) => b.zoneWidth * b.zoneHeight - a.zoneWidth * a.zoneHeight);
    for (const { name, levels, point, zoneWidth } of zones) {
      context.font = `600 21px ${TITLE_FONT}`;
      if (context.measureText(name).width <= zoneWidth * 0.9) place(name, point.x, point.y, levels);
    }
  }

  function drawPaths() {
    context.save();
    context.lineJoin = "round";
    context.lineCap = "round";
    for (const path of paths) {
      if (String(path.map) !== currentId) continue;
      const source = path.points;
      if (source.length < 4) continue;
      const points = [];
      for (let i = 0; i + 1 < source.length; i += 2) {
        points.push(project(view, source[i], source[i + 1], width, height));
      }
      if (points.length < 2) continue;
      let minX = Infinity;
      let minY = Infinity;
      let maxX = -Infinity;
      let maxY = -Infinity;
      for (const point of points) {
        if (point.x < minX) minX = point.x;
        if (point.x > maxX) maxX = point.x;
        if (point.y < minY) minY = point.y;
        if (point.y > maxY) maxY = point.y;
      }
      if (maxX < -64 || minX > width + 64 || maxY < -64 || minY > height + 64) continue;

      const style = PATH_STYLES[path.mode];
      context.setLineDash([]);
      context.lineWidth = style.width + 4;
      context.strokeStyle = CASING;
      tracePath(context, points);
      context.stroke();
      context.setLineDash(style.dash || []);
      context.lineWidth = style.width;
      context.strokeStyle = style.color;
      tracePath(context, points);
      context.stroke();
    }
    context.setLineDash([]);
    context.restore();
  }

  // Numbered stops. The first of two that would touch is kept, so a route's ends come first in the list.
  function drawPins() {
    const drawn = [];
    for (const marker of markers) {
      if (marker.shape !== "pin" || String(marker.map) !== currentId) continue;
      const point = project(view, marker.x, marker.y, width, height);
      if (drawn.some((other) => Math.hypot(other.x - point.x, other.y - point.y) < PIN_RADIUS * 1.6)) continue;
      drawn.push(point);
      context.beginPath();
      context.arc(point.x, point.y, PIN_RADIUS - 1, 0, Math.PI * 2);
      context.lineWidth = 5;
      context.strokeStyle = CASING;
      context.stroke();
      context.fillStyle = marker.text ? "#12151a" : GOLD;
      context.fill();
      context.lineWidth = 2;
      context.strokeStyle = GOLD;
      context.stroke();
      if (marker.text) {
        context.font = `700 15px ${TEXT_FONT}`;
        context.textAlign = "center";
        context.textBaseline = "middle";
        context.fillStyle = GOLD;
        context.fillText(marker.text, point.x, point.y + 1);
      } else {
        context.beginPath();
        context.arc(point.x, point.y, 4, 0, Math.PI * 2);
        context.fillStyle = CASING;
        context.fill();
      }
    }
  }

  function drawMarkerGroup(group) {
    context.beginPath();
    for (const point of group.points) {
      if (group.shape === "diamond") {
        context.moveTo(point.x, point.y - 5.5);
        context.lineTo(point.x + 5.5, point.y);
        context.lineTo(point.x, point.y + 5.5);
        context.lineTo(point.x - 5.5, point.y);
        context.closePath();
      } else {
        context.moveTo(point.x + MARKER_RADIUS, point.y);
        context.arc(point.x, point.y, MARKER_RADIUS, 0, Math.PI * 2);
      }
    }
    // Halo before fill, so crowded markers merge into one halo instead of hiding each other.
    context.lineWidth = 3;
    context.strokeStyle = CASING;
    context.stroke();
    context.fillStyle = group.color;
    context.fill();
  }

  function drawMarkers() {
    const groups = new Map();
    for (const marker of markers) {
      if (marker.shape === "pin" || String(marker.map) !== currentId) continue;
      const point = project(view, marker.x, marker.y, width, height);
      if (point.x < -16 || point.x > width + 16 || point.y < -16 || point.y > height + 16) continue;
      const key = `${marker.shape} ${marker.color}`;
      let group = groups.get(key);
      if (!group) {
        group = { shape: marker.shape, color: marker.color, points: [] };
        groups.set(key, group);
      }
      group.points.push(point);
    }
    for (const group of groups.values()) drawMarkerGroup(group);
  }

  function drawHover() {
    if (!hover) return;
    const point = project(view, hover.x, hover.y, width, height);
    if (point.x < -20 || point.x > width + 20 || point.y < -20 || point.y > height + 20) return;
    context.beginPath();
    context.arc(point.x, point.y, MARKER_RADIUS + 4.5, 0, Math.PI * 2);
    context.lineWidth = 5;
    context.strokeStyle = CASING;
    context.stroke();
    context.lineWidth = 2.5;
    context.strokeStyle = "#ffffff";
    context.stroke();
    if (!hover.label) return;

    context.font = `500 16px ${TEXT_FONT}`;
    context.textAlign = "left";
    context.textBaseline = "middle";
    const padding = 9;
    const boxHeight = 30;
    const maxBoxWidth = Math.max(width - 8, 40);
    const fullWidth = context.measureText(hover.label).width + padding * 2;
    const boxWidth = Math.min(fullWidth, maxBoxWidth);
    const boxX = clamp(point.x + 12, 4, Math.max(4, width - boxWidth - 4));
    const boxY = clamp(point.y - 18 - boxHeight, 4, Math.max(4, height - boxHeight - 4));
    let text = hover.label;
    if (fullWidth > maxBoxWidth) {
      while (text.length > 1 && context.measureText(`${text}...`).width > boxWidth - padding * 2) {
        text = text.slice(0, -1);
      }
      text = `${text}...`;
    }

    context.fillStyle = CASING;
    context.fillRect(boxX, boxY, boxWidth, boxHeight);
    context.lineWidth = 1;
    context.strokeStyle = "#59636f";
    context.strokeRect(boxX + 0.5, boxY + 0.5, boxWidth - 1, boxHeight - 1);
    context.fillStyle = PLACE;
    context.fillText(text, boxX + padding, boxY + boxHeight / 2 + 1);
  }

  function draw() {
    measure();
    context.save();
    context.setTransform(dpr, 0, 0, dpr, 0, 0);
    context.clearRect(0, 0, width, height);
    context.fillStyle = GROUND;
    context.fillRect(0, 0, width, height);
    if (width <= 0 || height <= 0) {
      context.restore();
      return;
    }

    const map = maps[currentId];
    if (!map) {
      context.restore();
      return;
    }
    ensureView(map);
    const entry = imageFor(currentId);
    if (entry.ready) drawImageSlice(map, entry.img);
    else drawMessage(entry.failed ? "The map image could not be loaded." : "Loading map...");

    context.beginPath();
    context.rect(0, 0, width, height);
    context.clip();
    drawPaths();
    drawMarkers();
    drawPins();
    // Labels sit above the markers: a spawn map can put dozens of markers over a zone centre.
    drawLabels(map);
    drawHover();
    context.restore();
  }

  function pointFrom(event) {
    const rect = canvas.getBoundingClientRect();
    return {
      x: event.clientX - rect.left,
      y: event.clientY - rect.top,
    };
  }

  function markerAt(point) {
    if (!view) return null;
    let best = null;
    let bestDistance = HIT_RADIUS * HIT_RADIUS;
    for (let i = markers.length - 1; i >= 0; i -= 1) {
      const marker = markers[i];
      if (String(marker.map) !== currentId) continue;
      const projected = project(view, marker.x, marker.y, width, height);
      const distance = (projected.x - point.x) ** 2 + (projected.y - point.y) ** 2;
      if (distance > HIT_RADIUS * HIT_RADIUS) continue;
      if (best === null || distance < bestDistance) {
        bestDistance = distance;
        best = marker;
      }
    }
    return best;
  }

  function setHover(marker) {
    const next = marker
      ? { id: marker.id, x: marker.x, y: marker.y, label: marker.label }
      : null;
    const changed = next === null
      ? hover !== null
      : hover === null
        || next.id !== hover.id
        || next.x !== hover.x
        || next.y !== hover.y
        || next.label !== hover.label;
    if (!changed) return;
    hover = next;
    invalidate();
  }

  function updateHover(point) {
    const marker = markerAt(point);
    setHover(marker);
    canvas.style.cursor = marker ? "pointer" : "grab";
  }

  function moveBy(dx, dy) {
    if (!view || (dx === 0 && dy === 0)) return;
    view = clampView({
      centerX: view.centerX + dy / view.scale,
      centerY: view.centerY + dx / view.scale,
      scale: view.scale,
    }, maps[currentId], width, height);
    invalidate();
  }

  function zoomAt(px, py, factor) {
    if (!view || width <= 0 || height <= 0) return;
    const limits = scaleLimits(maps[currentId]);
    const anchor = unproject(view, px, py, width, height);
    const scale = clamp(view.scale * factor, limits.min, limits.max);
    if (scale === view.scale) return;
    view = clampView({
      centerX: anchor.x - (height / 2 - py) / scale,
      centerY: anchor.y - (width / 2 - px) / scale,
      scale,
    }, maps[currentId], width, height);
    invalidate();
  }

  function show(mapId) {
    currentId = String(mapId);
    view = null;
    hover = null;
    pendingFit = null;
    imageFor(currentId);
    canvas.setAttribute("aria-label", `Map of ${maps[currentId].name}. Arrow keys pan, plus and minus zoom.`);
    invalidate();
  }

  function fit(bounds) {
    pendingFit = bounds || null;
    if (width > 0 && height > 0) {
      view = fitView(maps[currentId], pendingFit, width, height);
      pendingFit = undefined;
    }
    invalidate();
  }

  function setMarkers(next) {
    markers = next;
    if (hover && !markers.some((marker) => marker.id === hover.id)) hover = null;
    invalidate();
  }

  function setPaths(next) {
    paths = next;
    invalidate();
  }

  function releaseCapture(pointerId) {
    try {
      canvas.releasePointerCapture(pointerId);
    } catch {
      // A browser can throw when the pointer has already gone.
    }
  }

  function onPointerDown(event) {
    if (event.pointerType === "mouse" && event.button !== 0) return;
    const point = pointFrom(event);
    pointers.set(event.pointerId, point);
    canvas.setPointerCapture(event.pointerId);
    if (pointers.size === 1) {
      drag = { id: event.pointerId, x: point.x, y: point.y, moved: 0 };
      pinch = null;
      suppressClick = false;
    } else {
      drag = null;
      pinch = null;
      suppressClick = true;
    }
    canvas.focus({ preventScroll: true });
    canvas.style.cursor = "grabbing";
  }

  function pinchMove() {
    const points = [...pointers.values()];
    const first = points[0];
    const second = points[1];
    const distance = Math.hypot(first.x - second.x, first.y - second.y);
    const midX = (first.x + second.x) / 2;
    const midY = (first.y + second.y) / 2;
    if (pinch) {
      moveBy(midX - pinch.x, midY - pinch.y);
      if (pinch.distance > 0 && distance > 0) zoomAt(midX, midY, distance / pinch.distance);
    }
    pinch = { x: midX, y: midY, distance };
  }

  function onPointerMove(event) {
    const point = pointFrom(event);
    if (!pointers.has(event.pointerId)) {
      if (event.pointerType === "mouse") updateHover(point);
      return;
    }
    pointers.set(event.pointerId, point);
    if (pointers.size >= 2) {
      pinchMove();
      return;
    }
    if (!drag || drag.id !== event.pointerId) return;
    const dx = point.x - drag.x;
    const dy = point.y - drag.y;
    drag.x = point.x;
    drag.y = point.y;
    drag.moved += Math.hypot(dx, dy);
    if (event.pointerType !== "touch") moveBy(dx, dy);
  }

  function onPointerUp(event) {
    if (!pointers.has(event.pointerId)) return;
    const point = pointers.get(event.pointerId);
    pointers.delete(event.pointerId);
    releaseCapture(event.pointerId);
    if (drag && drag.id === event.pointerId) {
      const moved = drag.moved > 4;
      if (moved) suppressClick = true;
      drag = null;
      if (!moved && event.pointerType !== "mouse") setHover(markerAt(point));
    }
    if (pointers.size < 2) pinch = null;
    canvas.style.cursor = "grab";
  }

  function onPointerCancel(event) {
    pointers.delete(event.pointerId);
    releaseCapture(event.pointerId);
    if (drag && drag.id === event.pointerId) drag = null;
    if (pointers.size < 2) pinch = null;
    suppressClick = true;
    canvas.style.cursor = "grab";
  }

  function onPointerLeave(event) {
    if (event.pointerType !== "mouse" || pointers.size > 0) return;
    setHover(null);
    canvas.style.cursor = "grab";
  }

  function onClick(event) {
    if (suppressClick) {
      suppressClick = false;
      return;
    }
    const marker = markerAt(pointFrom(event));
    setHover(marker);
    if (marker) onSelect?.(marker.id);
  }

  function onDoubleClick(event) {
    if (!view) return;
    event.preventDefault();
    const point = pointFrom(event);
    zoomAt(point.x, point.y, event.shiftKey ? 0.6 : 1.7);
  }

  function onWheel(event) {
    if (canvas.ownerDocument.activeElement !== canvas && !event.ctrlKey) return;
    if (!view) return;
    event.preventDefault();
    const point = pointFrom(event);
    const unit = event.deltaMode === 1 ? 16 : event.deltaMode === 2 ? height : 1;
    const factor = clamp(Math.exp(-event.deltaY * unit * WHEEL_RATE), 0.5, 2);
    zoomAt(point.x, point.y, factor);
  }

  function onKeyDown(event) {
    if (event.ctrlKey || event.metaKey || event.altKey) return;
    if (!view) return;
    const step = event.shiftKey ? 150 : KEY_PAN;
    let handled = true;
    switch (event.key) {
      case "ArrowLeft":
        moveBy(step, 0);
        break;
      case "ArrowRight":
        moveBy(-step, 0);
        break;
      case "ArrowUp":
        moveBy(0, step);
        break;
      case "ArrowDown":
        moveBy(0, -step);
        break;
      case "+":
      case "=":
        zoomAt(width / 2, height / 2, 1.4);
        break;
      case "-":
      case "_":
        zoomAt(width / 2, height / 2, 1 / 1.4);
        break;
      case "0":
      case "Home":
        view = null;
        pendingFit = null;
        invalidate();
        break;
      default:
        handled = false;
    }
    if (handled) event.preventDefault();
  }

  canvas.addEventListener("pointerdown", onPointerDown);
  canvas.addEventListener("pointermove", onPointerMove);
  canvas.addEventListener("pointerup", onPointerUp);
  canvas.addEventListener("pointercancel", onPointerCancel);
  canvas.addEventListener("pointerleave", onPointerLeave);
  canvas.addEventListener("click", onClick);
  canvas.addEventListener("dblclick", onDoubleClick);
  canvas.addEventListener("wheel", onWheel, { passive: false });
  canvas.addEventListener("keydown", onKeyDown);
  window.addEventListener("resize", invalidate);
  new ResizeObserver(invalidate).observe(canvas);
  // Canvas text does not wait for a font, so draw again once both are in.
  const { fonts } = canvas.ownerDocument;
  Promise.all([fonts.load(`600 21px ${TITLE_FONT}`), fonts.load(`500 14px ${TEXT_FONT}`)]).then(invalidate, () => {});

  invalidate();

  return { show, fit, setMarkers, setPaths };
}
