// How to build an addon, beside the requests nobody has started on.

import { GAMES } from "../lib/games.js";
import { getKey } from "../lib/key.js";
import { api, copyOnClick, plural, requestItem, showError, showNews } from "../lib/requests.js";
import { versionNames } from "../lib/versions.js";

const SHOWN = 8;
const byId = (id) => document.getElementById(id);

copyOnClick(byId("copy-address"), byId("address"));
copyOnClick(byId("copy-prompt"), byId("prompt"));
try {
  const { me, requests } = await api("GET", "/api/requests?progress=unclaimed");
  showNews(me);
  byId("get-key").addEventListener("click", () => getKey(me));
  byId("get-key").disabled = false;
  byId("unclaimed").replaceChildren(
    ...requests
      .slice(0, SHOWN)
      .map(({ id, game, icon, title, versions, votes }) =>
        requestItem({ request: id, icon, game }, title, [GAMES.get(game).name, versionNames(versions)].filter(Boolean).join(": "), plural(votes, "vote")),
      ),
  );
  byId("no-unclaimed").hidden = requests.length > 0;
} catch (failure) {
  byId("unclaimed").replaceChildren();
  showError(byId("unclaimed-error"), failure.message);
}
