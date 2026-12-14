// What a signed-in player asked for, is building and has built, with their points, apps, key and the ways out.

import { el } from "../lib/data.js";
import { getKey } from "../lib/key.js";
import { standingBar } from "../lib/leaders.js";
import { api, confirmAction, day, plural, progressOf, requestItem, showError } from "../lib/requests.js";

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
  if (account.me) render(account, await connected);
  else showSignedOut("Sign in to request addons, vote and add addons that answer a request. The site gets your Discord name and id, nothing else.");
} catch (failure) {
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

function render({ me, requests, claims, builds, points, key }, { apps }) {
  byId("name").textContent = me.name;
  byId("account").textContent = "Signed in with Discord.";
  byId("sign-out").hidden = false;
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
