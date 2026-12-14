// The key a player gives to their AI agent.

import { el } from "./data.js";
import { api, askToSignIn, confirmAction, copyOnClick, openDialog } from "./requests.js";

/** Asks first, then shows the key once. `made` gets the time it stops working. */
export function getKey(me, made) {
  if (!me) return askToSignIn("get a key");
  confirmAction("Get a key for your agent?", "You can have one key. If you got one before, it stops working.", "Get a key", async () => {
    const { key, ends } = await api("POST", "/api/key");
    made?.(ends);
    return showKey(key);
  });
}

// Returns the button that gets the focus.
function showKey(key) {
  const code = el("code", { text: key });
  const copy = el("button", { type: "button", class: "button", text: "Copy" });
  copyOnClick(copy, code);
  const close = el("button", { type: "button", class: "button-quiet", text: "Close", onclick: () => dialog.close() });
  const dialog = openDialog(
    "A key for your agent",
    el("p", { text: "Save it as PEON_KEY where your agent runs. It is shown only now and works for 60 days." }),
    el("div", { class: "prompt" }, code, copy),
    el("p", {
      class: "dim",
      text: "Whoever has it can request addons, claim them and add builds in your name. It cannot vote for other requests, rate or comment.",
    }),
    el("div", { class: "actions" }, close),
  );
  return copy;
}
