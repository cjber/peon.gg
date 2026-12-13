// Profession calculator page: loads professions.json and one profession file, then renders the plan.

import { el, formatMoney, loadData, money, slot } from "../lib/data.js";
import { parseCopper, planProfession, skillRange } from "../lib/profession.js";

const PRICE_PREFIX = "wow-tools-price-";
const SOURCE_KINDS = ["trainer", "vendor", "drop", "known", "unknown"];
const DEFAULT_SOURCES = ["trainer", "vendor", "known"];
const KIND_LABELS = {
  trainer: "Trainer",
  vendor: "Vendor",
  drop: "Drop",
  known: "Already known",
  unknown: "Unknown source",
  rank: "Trainer",
};
const NO_RECIPE = "No planned point has a recipe you can use. Try another profession, a wider skill range, or more recipe sources.";
const COLOURS = { orange: "Always skills up", yellow: "Often", green: "Rarely" };
const SHORT_LIST = 12;
const PRICE_SOURCES = {
  yours: "your price",
  vendor: "vendor price",
  "vendor-value": "what a vendor pays",
};

const elements = {
  form: document.getElementById("controls"),
  professions: document.getElementById("professions"),
  title: document.getElementById("title"),
  titleSlot: document.getElementById("title-slot"),
  from: document.getElementById("from"),
  to: document.getElementById("to"),
  sell: document.getElementById("sell"),
  sources: [...document.querySelectorAll('input[name="source"]')],
  result: document.getElementById("result"),
  status: document.getElementById("status"),
};

const state = {
  slug: "",
  from: 1,
  to: 300,
  sell: false,
  sources: new Set(DEFAULT_SOURCES),
  prices: loadPrices(),
};

let professions = [];
let icons;
const professionCache = new Map();
let loadToken = 0;
let rendered = Promise.resolve();
let copyText = "";
let showAllItems = false;

init();

async function init() {
  readQuery();
  let index;
  try {
    [index, icons] = await Promise.all([loadData("professions.json"), loadData("icons.json")]);
  } catch {
    renderError("The profession data could not be loaded. Reload the page to try again.");
    return;
  }
  professions = index.professions;
  if (!professions.some((entry) => entry.slug === state.slug)) state.slug = professions[0].slug;
  elements.professions.append(
    ...professions.map(({ slug, name }) =>
      el(
        "label",
        null,
        el("input", { type: "radio", name: "p", value: slug, checked: slug === state.slug }),
        slot(icons.professions[slug], "small"),
        name,
      ),
    ),
  );
  // On a phone the row of professions scrolls sideways.
  elements.form.querySelector(":checked").parentElement.scrollIntoView({ block: "nearest", inline: "center" });
  syncControls();
  for (const control of [elements.from, elements.to, elements.sell, ...elements.sources]) {
    control.disabled = false;
  }
  bindControls();
  update();
}

function bindControls() {
  elements.form.addEventListener("submit", (event) => {
    event.preventDefault();
    update();
  });
  for (const input of [elements.professions, elements.from, elements.to, elements.sell, ...elements.sources]) {
    input.addEventListener("change", update);
  }
}

function readQuery() {
  const params = new URLSearchParams(location.search);
  state.slug = params.get("p") || "";
  Object.assign(state, skillRange(params.get("from"), params.get("to")));
  if (params.has("sources")) {
    const kinds = params.get("sources").split(",");
    state.sources = new Set(SOURCE_KINDS.filter((kind) => kinds.includes(kind)));
  }
  state.sell = params.get("sell") === "1";
}

function writeQuery() {
  const url = new URL(location.href);
  const params = url.searchParams;
  params.set("p", state.slug);
  params.set("from", String(state.from));
  params.set("to", String(state.to));
  params.set("sources", SOURCE_KINDS.filter((kind) => state.sources.has(kind)).join(","));
  params.set("sell", state.sell ? "1" : "0");
  history.replaceState(null, "", url);
}

function syncControls() {
  elements.from.value = String(state.from);
  elements.to.value = String(state.to);
  elements.sell.checked = state.sell;
  for (const input of elements.sources) input.checked = state.sources.has(input.value);
}

function readControls() {
  state.slug = elements.form.elements.p.value;
  Object.assign(state, skillRange(elements.from.value, elements.to.value));
  state.sell = elements.sell.checked;
  state.sources = new Set(elements.sources.filter((input) => input.checked).map((input) => input.value));
  syncControls();
}

function update() {
  rendered = refresh();
}

async function refresh() {
  readControls();
  writeQuery();
  const entry = professions.find((profession) => profession.slug === state.slug);
  elements.title.textContent = `${entry.name}, ${state.from} to ${state.to}`;
  elements.titleSlot.replaceChildren(slot(icons.professions[entry.slug], "large"));

  const token = ++loadToken;
  elements.result.setAttribute("aria-busy", "true");
  let data;
  try {
    data = await loadProfession(entry.slug);
  } catch {
    if (token === loadToken) renderError("The data for " + entry.name + " could not be loaded. Reload the page to try again.");
    return;
  }
  if (token !== loadToken) return;

  const sources = Object.fromEntries(SOURCE_KINDS.map((kind) => [kind, state.sources.has(kind)]));
  const plan = planProfession(data, entry.ranks, {
    from: state.from,
    to: state.to,
    prices: state.prices,
    sell: state.sell,
    sources,
  });
  elements.result.removeAttribute("aria-busy");
  render(plan, entry, data);
}

async function loadProfession(slug) {
  if (professionCache.has(slug)) return professionCache.get(slug);
  const data = await loadData("profession-" + slug + ".json");
  professionCache.set(slug, data);
  return data;
}

function render(plan, entry, data) {
  const main = [];
  const side = [];
  const priceInputs = new Map();
  const focusId = document.activeElement?.id;
  const focusItem = document.activeElement && document.activeElement.dataset ? document.activeElement.dataset.item : null;

  function priceField(id, name, noteText, unit) {
    const key = String(id);
    const noteId = "price-note-" + key;
    const note = el("span", { class: "visually-hidden", id: noteId, text: noteText });
    const input = el("input", {
      type: "text",
      class: "price-input",
      "aria-label": "Price for " + name,
      "aria-describedby": noteId,
      placeholder: unit === null ? "Unknown" : formatMoney(unit),
      autocomplete: "off",
      spellcheck: "false",
      dataset: { item: key },
    });
    if (Object.hasOwn(state.prices, key)) input.value = formatMoney(state.prices[key]);
    input.addEventListener("change", () => changePrice(id, input, note));
    priceInputs.set(key, input);
    return [input, note];
  }

  const points = plan.steps.reduce((sum, step) => sum + (step.to - step.from), 0);
  const crafts = plan.steps.reduce((sum, step) => sum + step.crafts, 0);
  const unknownFees = plan.training.some((item) => item.fee === null);

  const notes = [];
  const vendorValued = plan.shopping.filter((row) => row.source === "vendor-value").length;
  if (vendorValued > 0) {
    notes.push(
      (vendorValued === 1 ? "One material is" : vendorValued + " materials are") +
        " priced at what a vendor pays, which is less than the auction house asks. Type your own prices into the shopping list for a real cost.",
    );
  }

  if (plan.gaps.length > 0) {
    const ranges = plan.gaps
      .map(([start, end]) => (end - start === 1 ? "skill " + start : "skill " + start + " to " + (end - 1)))
      .join(", ");
    const points = plan.gaps.reduce((sum, [start, end]) => sum + (end - start), 0);
    notes.push("No recipe from these sources covers " + ranges + ", so the plan leaves " + (points === 1 ? "that point" : "those points") + " out.");
  }
  if (plan.unpriced.length > 0) {
    const names = plan.unpriced.map((id) => itemName(data, id)).join(", ");
    const them = plan.unpriced.length > 1 ? "them" : "it";
    notes.push("No price is known for " + names + ", so the total leaves " + them + " out. Set a price in the shopping list to include " + them + ".");
  }
  if (unknownFees) notes.push("Some training fees are unknown, so the total leaves them out. The training list marks them.");
  if (state.sell) notes.push("Crafts are valued at what a vendor pays. One that is used again later is charged back at that value.");

  if (plan.steps.length > 0) {
    const groups = [];
    for (const step of plan.steps) {
      const last = groups[groups.length - 1];
      if (last && last.recipe.id === step.recipe.id && last.to === step.from) {
        last.to = step.to;
        last.crafts += step.crafts;
        last.cost += step.cost;
      } else {
        groups.push({ recipe: step.recipe, from: step.from, to: step.to, crafts: step.crafts, cost: step.cost });
      }
    }
    main.push(skillBar(groups));
    const rows = groups.map(({ recipe, from, to, crafts, cost }) => [
      cell("Skill", "skill-span is-full", el("b", { text: from }), " to ", el("b", { text: to })),
      cell("Craft", "is-full", product(data, recipe)),
      cell("Times", "number", formatCount(crafts)),
      cell("Materials", "is-full is-last", materials(data, recipe, crafts)),
      cell("Recipe", "", KIND_LABELS[recipe.learn.kind]),
      cell("Cost", "number", money(cost)),
    ]);
    main.push(
      section(
        "steps",
        "What to craft",
        `${formatCrafts(crafts)} for ${points} skill ${points === 1 ? "point" : "points"}`,
        table([["Skill"], ["Craft"], ["Times", "number"], ["Materials"], ["Recipe"], ["Cost", "number"]], rows),
      ),
    );
  }

  if (plan.intermediate.length > 0) {
    const rows = plan.intermediate.map((part) => [
      cell("Part", "is-full", product(data, part.recipe)),
      cell("Materials", "", materials(data, part.recipe, part.crafts)),
      cell("Times", "number", formatCount(part.crafts)),
    ]);
    main.push(
      section("intermediate", "Parts to make first", null, table([["Part"], ["Materials"], ["Times", "number"]], rows)),
    );
  }

  if (plan.training.length > 0) {
    const rows = plan.training.map((item) => [
      cell("Name", "is-full", item.name),
      cell("Learn from", "", KIND_LABELS[item.kind] + (item.kind === "rank" && item.level > 0 ? ", from level " + item.level : "")),
      cell("Fee", "number", feeText(item)),
    ]);
    main.push(section("training", "Training", null, table([["Name"], ["Learn from"], ["Fee", "number"]], rows)));
  }

  if (plan.shopping.length > 0) {
    const rows = plan.shopping.map((row) => {
      const name = itemName(data, row.item);
      return [
        cell("Item", "is-full", item(data, row.item, name, PRICE_SOURCES[row.source] ?? "no price known")),
        cell("Need", "number", formatCount(row.quantity)),
        cell("Price each", "number", priceField(row.item, name, PRICE_SOURCES[row.source] ?? "", row.unit)),
        cell("Total", "number", row.total === null ? "Unknown" : money(row.total)),
      ];
    });

    const copy = el("button", { class: "button-quiet", type: "button", text: "Copy shopping list" });
    copy.id = "copy-shopping";
    // Keep focus in a price field until the click: committing a price redraws the plan and this button.
    copy.addEventListener("mousedown", (event) => event.preventDefault());
    copy.addEventListener("click", copyShopping);
    copyText = textFor(plan, entry, data);
    const list = table([["Item"], ["Need", "number"], ["Price each", "number"], ["Total", "number"]], rows);
    const more = [...list.querySelectorAll("tbody tr")].slice(SHORT_LIST);
    for (const row of more) row.hidden = !showAllItems;
    const showAll =
      more.length > 0 && !showAllItems
        ? el("button", {
            class: "button-quiet",
            type: "button",
            text: `Show all ${rows.length} items`,
            click: (event) => {
              showAllItems = true;
              for (const row of more) row.hidden = false;
              event.currentTarget.remove();
              more[0].querySelector("input").focus();
            },
          })
        : null;
    side.push(
      section(
        "shopping",
        "Shopping list",
        null,
        list,
        el(
          "div",
          { class: "panel-body" },
          el("div", { class: "field-row" }, showAll, copy),
          el("p", { class: "dim", text: "Type a price as 1g 20s 5c, or in copper. Your prices stay in this browser." }),
        ),
      ),
    );
  }

  const shoppingIds = new Set(plan.shopping.map((row) => String(row.item)));
  const professionItems = new Set();
  for (const recipe of data.recipes) {
    for (const [id] of recipe.reagents) professionItems.add(String(id));
    if (recipe.output !== null) professionItems.add(String(recipe.output[0]));
  }
  const saved = Object.keys(state.prices).filter((id) => professionItems.has(id));
  if (saved.length > 0) {
    const unused = saved
      .filter((id) => !shoppingIds.has(id))
      .sort((a, b) => itemName(data, a).localeCompare(itemName(data, b)));
    const rows = unused.map((id) => {
      const name = itemName(data, id);
      return [cell("Item", "", item(data, id, name)), cell("Price each", "number", priceField(id, name, "not in this plan", null))];
    });
    const clear = el("button", { class: "button-quiet", type: "button", id: "clear-prices", text: "Clear my prices" });
    clear.addEventListener("click", () => {
      for (const id of saved) {
        delete state.prices[id];
        savePrice(id, null);
      }
      update();
    });
    side.push(
      section(
        "saved-prices",
        "Your prices",
        null,
        unused.length > 0
          ? table([["Item"], ["Price each", "number"]], rows)
          : null,
        el(
          "div",
          { class: "panel-body" },
          unused.length === 0 ? el("p", { text: "Every price you saved is in the shopping list." }) : null,
          clear,
        ),
      ),
    );
  }

  document.getElementById("total")?.remove();
  if (plan.steps.length === 0) {
    elements.result.replaceChildren(el("p", { text: NO_RECIPE }), ...side);
  } else {
    elements.form.lastElementChild.append(
      el(
        "p",
        { class: "total", id: "total" },
        el("span", { class: "label", text: plan.training.length > 0 ? "Total, with training" : "Total" }),
        money(plan.total),
      ),
    );
    if (notes.length > 0) {
      side.push(
        section("total-notes", "About this total", null, el("div", { class: "panel-body" }, notes.map((text) => el("p", { text })))),
      );
    }
    const [bar, ...panels] = main;
    elements.result.replaceChildren(
      bar,
      el("div", { class: "columns" }, el("div", { class: "column" }, panels), el("div", { class: "column" }, side)),
    );
  }
  elements.status.textContent = plan.steps.length === 0 ? NO_RECIPE : "Total cost " + formatMoney(plan.total);
  if (focusItem && priceInputs.has(focusItem)) priceInputs.get(focusItem).focus();
  else if (focusId) document.getElementById(focusId)?.focus();
}

// One bar for the whole range: a segment for each colour a recipe passes through, a divider at each new recipe.
function skillBar(groups) {
  const span = state.to - state.from;
  const segments = [];
  let reached = state.from;
  const add = (from, to, name) => {
    const segment = el("span", { class: name });
    segment.style.width = `${((to - from) / span) * 100}%`;
    segments.push(segment);
  };
  for (const { recipe, from, to } of groups) {
    if (from > reached) add(reached, from, "is-start");
    let start = from;
    for (let skill = from; skill < to; skill++) {
      const colour = colourAt(recipe.thresholds, skill);
      if (skill + 1 < to && colourAt(recipe.thresholds, skill + 1) === colour) continue;
      add(start, skill + 1, `is-${colour}${start === from ? " is-start" : ""}`);
      start = skill + 1;
    }
    reached = to;
  }
  return el(
    "div",
    null,
    el("div", { class: "skill-bar", "aria-hidden": "true" }, segments),
    el(
      "div",
      { class: "skill-ends" },
      el("span", { text: state.from }),
      el(
        "ul",
        { class: "legend", "aria-label": "Colours in the bar" },
        Object.entries(COLOURS).map(([colour, label]) => el("li", null, el("i", { class: "is-" + colour }), label)),
      ),
      el("span", { text: state.to }),
    ),
  );
}

function named(icon, quality, name, note) {
  return el(
    "span",
    { class: "item is-strong" },
    slot(icon, null, quality),
    el("span", { class: "quality-" + quality }, name, note ? el("small", { text: note }) : null),
  );
}

function item(data, id, name, note) {
  return named(icons.items[id], data.items[id].quality ?? 1, name, note);
}

// What a recipe makes; one that makes no item, such as an enchant, shows its spell's icon.
function product(data, recipe) {
  return recipe.output ? item(data, recipe.output[0], recipe.name) : named(icons.spells[recipe.id], 1, recipe.name);
}

function materials(data, recipe, crafts) {
  return el(
    "ul",
    { class: "materials" },
    recipe.reagents.map(([id, count]) =>
      el(
        "li",
        { tabindex: "0" },
        slot(icons.items[id], "small", data.items[id].quality),
        formatCount(Math.ceil(crafts - 1e-9) * count),
        el("span", { class: "tip", text: " " + itemName(data, id) }),
      ),
    ),
  );
}

// On a phone the column headings are hidden and each cell shows its own label.
function cell(label, name, ...content) {
  return el("td", { class: name, dataset: { label } }, content);
}

function table(columns, rows) {
  return el(
    "div",
    { class: "table-scroll" },
    el(
      "table",
      { class: "is-stacked" },
      el("thead", {}, el("tr", {}, columns.map(([text, name]) => el("th", { scope: "col", class: name, text })))),
      el("tbody", {}, rows.map((cells) => el("tr", {}, cells))),
    ),
  );
}

function section(key, title, note, ...content) {
  return el(
    "section",
    { class: "panel", "aria-labelledby": key + "-title" },
    el("div", { class: "panel-head" }, el("h2", { id: key + "-title", text: title }), note ? el("p", { text: note }) : null),
    ...content,
  );
}

function changePrice(item, input, note) {
  const id = String(item);
  const raw = input.value.trim();
  if (raw === "") {
    delete state.prices[id];
    savePrice(id, null);
    update();
    return;
  }
  const copper = parseCopper(raw);
  if (copper === null) {
    input.setAttribute("aria-invalid", "true");
    note.textContent = "Use copper, or 1g 20s 5c.";
    note.className = "error";
    return;
  }
  input.removeAttribute("aria-invalid");
  state.prices[id] = copper;
  savePrice(id, copper);
  update();
}

function textFor(plan, entry, data) {
  const lines = [entry.name + ": skill " + state.from + " to " + state.to];
  for (const row of plan.shopping) {
    const name = itemName(data, row.item);
    if (row.unit === null) {
      lines.push(row.quantity + " x " + name + ": price unknown");
    } else {
      const source = row.source === "vendor-value" ? ", vendor value, not a market price" : "";
      lines.push(
        row.quantity + " x " + name + ": " + formatMoney(row.unit) + " each" + source + ", " + formatMoney(row.total),
      );
    }
  }
  const roughTotal = plan.unpriced.length > 0 || plan.training.some((item) => item.fee === null);
  lines.push("Total: " + formatMoney(plan.total) + (roughTotal ? " (known prices only)" : ""));
  if (plan.training.length > 0) {
    lines.push("", "Training:");
    for (const item of plan.training) {
      const level = item.kind === "rank" && item.level > 0 ? " (level " + item.level + ")" : "";
      lines.push(item.name + level + ": " + (item.kind === "rank" && item.fee === 0 ? "free" : item.fee === null ? "fee unknown" : formatMoney(item.fee)));
    }
  }
  return lines.join("\n");
}

async function copyShopping() {
  document.activeElement.blur();
  await rendered;
  const button = document.getElementById("copy-shopping");
  if (!button) return;
  button.focus();
  try {
    await navigator.clipboard.writeText(copyText);
    button.textContent = "Copied";
    setTimeout(() => {
      button.textContent = "Copy shopping list";
    }, 2000);
  } catch {
    document.getElementById("copy-text")?.remove();
    const area = el("textarea", {
      id: "copy-text",
      readonly: true,
      rows: "6",
      "aria-label": "Shopping list to copy by hand",
    });
    area.value = copyText;
    button.after(area);
    area.focus();
    area.select();
  }
}

function renderError(message) {
  document.getElementById("total")?.remove();
  elements.result.removeAttribute("aria-busy");
  elements.result.replaceChildren(el("p", { class: "error", text: message }));
  elements.status.textContent = message;
}

function loadPrices() {
  const prices = {};
  try {
    for (let i = 0; i < localStorage.length; i++) {
      const key = localStorage.key(i);
      if (!key || !key.startsWith(PRICE_PREFIX)) continue;
      const copper = Number(localStorage.getItem(key));
      if (Number.isFinite(copper) && copper >= 0) prices[key.slice(PRICE_PREFIX.length)] = copper;
    }
  } catch {
    // Storage can be blocked; prices then last for this visit only.
  }
  return prices;
}

function savePrice(id, copper) {
  try {
    if (copper === null) localStorage.removeItem(PRICE_PREFIX + id);
    else localStorage.setItem(PRICE_PREFIX + id, String(copper));
  } catch {
    // Storage can be blocked; the plan still uses the price held in memory.
  }
}

// An expected craft count is fractional; a player needs the next whole craft.
function formatCount(value) {
  return Math.max(0, Math.ceil(value - 1e-9)).toLocaleString("en-GB");
}

function formatCrafts(crafts) {
  const count = formatCount(crafts);
  return count + (count === "1" ? " craft" : " crafts");
}

function feeText(item) {
  if (item.kind === "rank" && item.fee === 0) return "Free";
  return item.fee === null ? "Fee unknown" : money(item.fee);
}

function colourAt(thresholds, skill) {
  if (skill < thresholds[1]) return "orange";
  if (skill < thresholds[2]) return "yellow";
  return "green";
}

function itemName(data, id) {
  return data.items[String(id)].name;
}
