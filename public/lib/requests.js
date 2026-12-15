// What the request pages share: calls to the API, buttons that count, dialogs and dates.

import { el, slot } from "./data.js";
import { VERSIONS } from "./versions.js";

/** The answer's JSON, or an Error whose message can be shown to the player. */
export async function api(method, path, body) {
  // The page came with this answer: read it once, and ask the site after that.
  const sent = method === "GET" && document.querySelector(`script[data-api="${CSS.escape(path)}"]`);
  if (sent) {
    sent.remove();
    return JSON.parse(sent.textContent);
  }
  let response;
  try {
    response = await fetch(path, { method, ...(body && { headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) }) });
  } catch {
    throw new Error("The site could not be reached. Check your connection and try again.");
  }
  const answer = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(answer.error ?? "Something went wrong here. Try again in a minute.");
  return answer;
}

export const plural = (count, word) => `${count.toLocaleString("en-GB")} ${word}${count === 1 ? "" : "s"}`;

/** "6 Dec", with the year when it is not this one. */
export function day(seconds, today = new Date()) {
  const date = new Date(seconds * 1000);
  const year = date.getFullYear() === today.getFullYear() ? undefined : "numeric";
  return date.toLocaleDateString("en-GB", { day: "numeric", month: "short", year });
}

/** A link that came from the database, or null when it is not a web address. */
export function webUrl(text) {
  const url = URL.canParse(text) && new URL(text);
  return url && /^https?:$/.test(url.protocol) ? url : null;
}

export const signInUrl = () => "/api/login?" + new URLSearchParams({ to: location.pathname });

/** The game's own icon for a version, or its name where the game has none. `alt` is its name, or nothing when the name is written beside it. */
export function versionIcon(id, alt) {
  const { icon, name } = VERSIONS.get(id);
  if (!icon) return alt && el("span", { class: "version-name", text: name });
  return el("img", { class: "version", src: icon, alt, title: alt || null, width: 22, height: 22 });
}

/** "Forever, Retail", each with its icon. */
export function versionList(versions) {
  const named = versions.map((id, index) => [index > 0 && ", ", el("span", { class: "named" }, versionIcon(id, ""), VERSIONS.get(id).name)]);
  return el("span", {}, ...named);
}

/** Puts the number of new addons for this player before "Account" in the header, where it moves nothing. */
export function showNews(me) {
  if (me?.news)
    document
      .querySelector('.site-nav a[href="/account/"]')
      .prepend(el("span", { class: "count", text: me.news }), el("span", { class: "visually-hidden", text: ` new ${me.news === 1 ? "addon" : "addons"}, ` }));
}

/** Who asked: a player, or the thread an idea was found in. */
export function askedBy({ user, source }) {
  const url = source && webUrl(source);
  if (url) return el("span", {}, "Idea from ", el("a", { href: url.href, text: url.hostname.replace(/^www\./, "") }));
  return user ?? "Deleted account";
}

/** Claims and builds in one list, newest first. */
export function latestWork(claims, builds) {
  return [
    ...claims.map(({ user, title, request, created }) => ({ who: user, did: "is building", what: title, request, created })),
    ...builds.map(({ name, title, request, created }) => ({ who: name, did: "was added to", what: title, request, created })),
  ].sort((a, b) => b.created - a.created);
}

export function showError(node, message) {
  node.textContent = message;
  node.hidden = !message;
}

export function openDialog(title, ...content) {
  const dialog = el("dialog", { class: "dialog", "aria-labelledby": "dialog-title" }, el("h2", { id: "dialog-title", text: title }), content);
  dialog.addEventListener("close", () => dialog.remove());
  document.body.append(dialog);
  dialog.showModal();
  return dialog;
}

/** Copies the text of `source` when `button` is pressed, and says so on the button for a moment. */
export function copyOnClick(button, source) {
  const label = button.textContent;
  let restore;
  button.setAttribute("aria-live", "polite");
  button.addEventListener("click", async () => {
    try {
      await navigator.clipboard.writeText(source.textContent);
      button.textContent = "Copied";
    } catch {
      getSelection().selectAllChildren(source);
      button.textContent = "Selected";
    }
    clearTimeout(restore);
    restore = setTimeout(() => button.replaceChildren(label), 3000);
  });
}

export const closeButton = (text) => el("button", { type: "button", class: "button-quiet", text, onclick: (event) => event.target.closest("dialog").close() });

export function askToSignIn(action) {
  openDialog(
    `Sign in with Discord to ${action}`,
    el("div", { class: "actions" }, el("a", { class: "button", href: signInUrl(), text: "Sign in" }), closeButton("Cancel")),
  );
}

// A dialog with one action that can fail. `act` may resolve to what to do once the dialog has closed and given the
// focus back to the button that opened it.
export function openForm(title, content, button, act) {
  const error = el("p", { class: "error", role: "alert", hidden: true });
  const submit = el("button", { class: "button", text: button });
  const form = el("form", { class: "form" }, content, error, el("div", { class: "actions" }, submit, closeButton("Cancel")));
  const dialog = openDialog(title, form);
  form.addEventListener("submit", async (event) => {
    event.preventDefault();
    submit.disabled = true;
    try {
      const next = await act();
      dialog.close();
      next?.();
    } catch (failure) {
      showError(error, failure.message);
    }
    submit.disabled = false;
  });
}

export function confirmAction(title, text, button, act) {
  openForm(title, el("p", { text }), button, act);
}

/** A field of a form in a dialog: `input` under its label. */
export const field = (label, input) => el("div", { class: "field" }, el("label", { for: input.id, text: label }), input);

const quietAction = (text, name, onclick) =>
  el("button", { type: "button", class: "quiet-action", onclick }, text, el("span", { class: "visually-hidden", text: " " + name }));

/** For the admin, a button that bans whoever posted `item`, unless that is the admin. `done` is as for `openForm`. */
export const banButton = ({ player, user, mine }, done) =>
  player &&
  !mine &&
  quietAction("Ban", user, () =>
    confirmAction(
      `Ban ${user}?`,
      "Their votes and everything they posted are removed, and they can't sign in again. This cannot be undone.",
      `Ban ${user}`,
      async () => {
        await api("POST", "/api/bans", { player });
        return done();
      },
    ),
  );

/**
 * Report, then `more`: other actions, each a word and what it does. Then Remove for those who may, and Ban for the admin.
 * `kind` is the API's name for the item.
 */
export function itemActions({ me, kind, item, name, removed, removable = item.mine || me?.admin, more = [] }) {
  const report = () => {
    if (!me) return askToSignIn("report");
    const reason = el("textarea", { id: "reason", name: "reason", required: true, minlength: 3, maxlength: 500 });
    openForm(`Report ${name}`, field("What is wrong with it?", reason), "Send report", async () => {
      await api("POST", "/api/reports", { kind, id: item.id, reason: reason.value });
      return () => openDialog("Report sent", el("p", { text: "Thanks for telling us." }), el("div", { class: "actions" }, closeButton("Close")));
    });
  };
  const remove = () =>
    confirmAction(`Remove ${name}?`, "It disappears for everyone and cannot be brought back.", "Remove", async () => {
      await api("DELETE", `/api/${kind}/${item.id}`);
      return removed();
    });
  return el(
    "span",
    { class: "item-actions" },
    [["Report", report], ...more, removable && ["Remove", remove]].filter(Boolean).map(([text, act]) => quietAction(text, name, act)),
    banButton(item, removed),
  );
}

/**
 * A button that is on or off for this player, with how many players have it on. A press shows at once and goes
 * back if the server refuses it. `words` are its labels when off and on, `name` is what it is about. Buttons that
 * take back each other share one `line`, so one press is saved before the next counts.
 */
export function countButton({ me, path, action, words, name, on, count, error, changed, line = { busy: false } }) {
  const number = el("b");
  const word = el("span", { "aria-hidden": "true" });
  const node = el("button", { type: "button" }, number, word, el("span", { class: "visually-hidden", text: ` ${words[0]}: ${name}` }));
  const button = {
    node,
    on: Boolean(on),
    set(next) {
      if (next !== button.on) count += next ? 1 : -1;
      button.on = next;
      number.textContent = count;
      word.textContent = words[Number(next)];
      node.setAttribute("aria-pressed", next);
    },
  };
  button.set(button.on);
  node.addEventListener("click", async () => {
    if (!me) return askToSignIn(action);
    if (line.busy) return;
    line.busy = true;
    showError(error, "");
    const next = !button.on;
    button.set(next);
    const undo = changed?.(next);
    try {
      await api(next ? "PUT" : "DELETE", path);
    } catch (failure) {
      button.set(!next);
      undo?.();
      showError(error, failure.message);
    }
    line.busy = false;
  });
  return button;
}

/** `changed` runs when the request's votes change, and again if the server refuses. */
export function voteButton(me, request, error) {
  const { node } = countButton({
    me,
    path: `/api/requests/${request.id}/vote`,
    action: "vote",
    words: ["Vote", "Voted"],
    name: request.title,
    on: request.voted,
    count: request.votes,
    error,
    // The list is drawn again from these when its order changes.
    changed(on) {
      const before = { voted: request.voted, votes: request.votes };
      Object.assign(request, { voted: Number(on), votes: request.votes + (on ? 1 : -1) });
      return () => Object.assign(request, before);
    },
  });
  node.className = "vote";
  return node;
}

/** "1 build, 2 building", or nothing while the request is unclaimed. */
export const progressOf = ({ builds, builders, closed }) =>
  closed ? "Not needed" : [builds && plural(builds, "build"), builders && `${builders} building`].filter(Boolean).join(", ");

/** A list item that is one link to a request: its icon, a title with a note under it, and a fact on the right. */
export function requestItem({ request, icon, game }, title, note, fact) {
  return el(
    "li",
    {},
    el(
      "a",
      { href: `/requests/${request}` },
      slot(icon, undefined, game),
      el("span", {}, el("b", { class: "line", title, text: title }), note && el("small", { class: "line", title: note, text: note })),
      el("span", { class: "dim", text: fact }),
    ),
  );
}
