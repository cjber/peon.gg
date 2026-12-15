// What a signed-in player asked for, is building and has built, with their points, apps, key and the ways out.

import { el } from "../lib/data.js";
import { getKey } from "../lib/key.js";
import { standingBar } from "../lib/leaders.js";
import { api, banButton, confirmAction, day, field, openForm, plural, progressOf, requestItem, showError, versionList, webUrl } from "../lib/requests.js";

const byId = (id) => document.getElementById(id);

byId("sign-out").addEventListener("click", async () => {
  try {
    await api("POST", "/api/logout");
    location.reload();
  } catch (failure) {
    showError(byId("account-error"), failure.message);
  }
});
const connected = api("GET", "/api/apps").catch((failure) => {
  showError(byId("apps-error"), failure.message);
  return { apps: [] };
});
try {
  const account = await api("GET", "/api/me");
  byId("mine-wait").remove();
  if (account.me) render(account, await connected);
  else showSignedOut("Sign in to request addons, vote and add addons that answer a request. The site gets your Discord name and id, nothing else.");
} catch (failure) {
  byId("mine-wait")?.remove();
  byId("account").textContent = "";
  showError(byId("account-error"), failure.message);
}

function showSignedOut(text) {
  byId("name").textContent = "Account";
  byId("account").textContent = text;
  byId("sign-in").hidden = false;
  byId("sign-out").hidden = true;
  byId("mine").hidden = true;
}

function render({ me, news, requests, claims, builds, points, key, ideas, unneeded }, { apps }) {
  byId("name").textContent = me.name;
  byId("account").textContent = "Signed in with Discord.";
  byId("sign-out").hidden = false;
  fill("unneeded", unneeded, unneededRow);
  fill("ideas", ideas, ideaRow);
  for (const id of ["unneeded-panel", "ideas-panel"]) byId(id).hidden = !me.admin;
  fill("news", news, (addon) => requestItem(addon, addon.name, `You ${addon.mine ? "asked" : "voted"} for ${addon.title}`, day(addon.created)));
  // They are in view now, so the other pages stop counting them.
  if (me.news) api("PUT", "/api/me/news", { until: news[0].created }).catch(console.error);
  fill("requests", requests, (request) => requestItem(request, request.title, progressOf(request) || "Unclaimed", plural(request.votes, "vote")));
  fill("claims", claims, (claim) => requestItem(claim, claim.title, "", `Until ${day(claim.ends)}`));
  fill("builds", builds, (build) => requestItem(build, build.name, `For ${build.title}`, build.gone ? "Not on CurseForge" : verdict(build)));
  fill("apps", apps, appRow);
  byId("points").replaceChildren(pointsRow("Your requests", points.requests));
  byId("authors").replaceChildren(...points.authors.map(({ name, points }) => pointsRow(name, points)));
  byId("authors-panel").hidden = !points.authors.length;
  showKeyEnd(key);
  byId("get-key").addEventListener("click", () => getKey(me, showKeyEnd));
  byId("delete").addEventListener("click", () =>
    confirmAction(`Delete the account ${me.name}?`, "This cannot be undone.", "Delete my account", async () => {
      await api("DELETE", "/api/me");
      showSignedOut("Your account has been deleted.");
      return () => byId("account").focus();
    }),
  );
  byId("mine").hidden = false;
}

function fill(id, items, row) {
  byId(id).replaceChildren(...items.map(row));
  byId(`no-${id}`).hidden = items.length > 0;
}

// Settles a `row` that waits for the admin in `list`. The row goes once the server has agreed.
async function settle(list, row, method, path, answer) {
  const result = await api(method, path, answer);
  row.remove();
  byId(`no-${list}`).hidden = byId(list).children.length > 0;
  return result;
}

// For a button that settles a row at once. The list's heading takes the focus.
async function settleNow(list, row, method, path, answer) {
  showError(byId(`${list}-error`), "");
  try {
    await settle(list, row, method, path, answer);
    byId(`${list}-title`).focus();
  } catch (failure) {
    showError(byId(`${list}-error`), failure.message);
  }
}

function rowButton(text, title, onclick) {
  return el("button", { class: "button-quiet", type: "button", "aria-label": `${text}: ${title}`, text, onclick });
}

// A request that players say is not needed any more. The admin can change the reason and link before everybody sees them.
function unneededRow({ request, title, said, last, reasons }) {
  const accept = () => {
    const reason = el("input", { type: "text", id: "reason", required: true, minlength: 3, maxlength: 200, autocomplete: "off", value: reasons[0].reason });
    const link = el("input", { type: "url", id: "link", maxlength: 500, autocomplete: "off", value: reasons[0].link ?? "" });
    openForm("Mark as not needed", [field("Why?", reason), field("Link to more about it (optional)", link)], "Mark as not needed", async () => {
      await settle("unneeded", row, "PUT", `/api/requests/${request}/unneeded`, { reason: reason.value, link: link.value });
      return () => byId("unneeded-title").focus();
    });
  };
  const dismiss = () => settleNow("unneeded", row, "POST", `/api/requests/${request}/kept`, { last });
  const row = el(
    "li",
    {},
    el("h3", {}, el("a", { href: `/requests/${request}`, text: title })),
    el("p", { class: "dim", text: `${plural(said, "player")} ${said === 1 ? "says" : "say"} so` }),
    ...reasons.map((reason) =>
      el(
        "p",
        { class: "comment-head" },
        el("b", { text: reason.user }),
        el("span", { text: reason.reason }),
        reason.link && el("a", { href: webUrl(reason.link)?.href, text: reason.link }),
        el(
          "span",
          { class: "item-actions" },
          banButton(reason, () => location.reload()),
        ),
      ),
    ),
    el("div", { class: "actions" }, rowButton("Accept", title, accept), rowButton("Dismiss", title, dismiss)),
  );
  return row;
}

// An idea that waits for the admin.
function ideaRow(idea) {
  const { id, title, body, versions, near, source } = idea;
  const path = `/api/ideas/${id}`;
  const add = () => {
    const name = el("input", { type: "text", id: "idea-title", required: true, minlength: 4, maxlength: 90, value: title });
    const details = el("textarea", { id: "idea-details", maxlength: 3000, text: body });
    openForm("Add this idea to the board", [field("What should the addon do?", name), field("Details", details)], "Add it", async () => {
      const added = await settle("ideas", row, "POST", path, { title: name.value, body: details.value });
      return () => location.assign(`/requests/${added.id}`);
    });
  };
  const drop = () => settleNow("ideas", row, "DELETE", path);
  const row = el(
    "li",
    {},
    el("h3", { text: title }),
    el("p", { class: "dim" }, versionList(versions), ", ", el("a", { href: source, text: "forum thread" })),
    el("p", { class: "written", text: body }),
    near.length > 0 &&
      el(
        "p",
        {},
        "These come close: ",
        near.map(({ name, url }, index) => [index > 0 && ", ", el("a", { href: webUrl(url)?.href, text: name })]),
      ),
    el("div", { class: "actions" }, rowButton("Add", title, add), rowButton("Drop", title, drop)),
  );
  return row;
}

function appRow({ id, name, domain }) {
  const row = el("li", {}, el("span", { class: "app" }, el("b", { class: "line", text: name }), el("span", { class: "dim line", text: domain })));
  const end = el("button", { class: "quiet-action", type: "button", "aria-label": `Disconnect ${name}`, text: "Disconnect" });
  end.addEventListener("click", async () => {
    end.disabled = true;
    try {
      await api("DELETE", `/api/apps/${id}`);
      row.remove();
      byId("no-apps").hidden = byId("apps").children.length > 0;
      byId("apps-title").focus();
    } catch (failure) {
      end.disabled = false;
      showError(byId("apps-error"), failure.message);
    }
  });
  row.append(end);
  return row;
}

function verdict({ picks, slops }) {
  return [plural(picks, "pick"), slops && plural(slops, "slop vote")].filter(Boolean).join(", ");
}

function pointsRow(name, points) {
  return el("li", {}, el("span", { class: "line", title: name, text: name }), el("b", { text: points.toLocaleString("en-GB") }), standingBar(points));
}

function showKeyEnd(ends) {
  byId("key").textContent = ends
    ? `It works until ${day(ends)}. Getting a new one stops it.`
    : "With a key, your agent can request addons, claim them and add addons to them in your name.";
}
