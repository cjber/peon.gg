// How to build an addon, beside the requests nobody has started on.

import { getKey } from "../lib/key.js";
import { api, copyOnClick, plural, requestItem, showError, unclaimed } from "../lib/requests.js";
import { versionNames } from "../lib/versions.js";

const SHOWN = 8;
const byId = (id) => document.getElementById(id);

copyOnClick(byId("copy-prompt"), byId("prompt"));
try {
  const { me, requests } = await api("GET", "/api/board");
  byId("get-key").addEventListener("click", () => getKey(me));
  byId("get-key").disabled = false;
  const open = requests.filter(unclaimed).slice(0, SHOWN);
  byId("unclaimed").replaceChildren(
    ...open.map(({ id, icon, title, versions, votes }) => requestItem({ request: id, icon }, title, versionNames(versions), plural(votes, "vote"))),
  );
  byId("no-unclaimed").hidden = open.length > 0 || !requests.length;
  byId("no-requests").hidden = requests.length > 0;
} catch (failure) {
  showError(byId("unclaimed-error"), failure.message);
}
