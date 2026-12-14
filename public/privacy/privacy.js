// The delete button, for a player who is signed in.

import { el } from "../lib/data.js";
import { api, confirmAction, showError, signInUrl } from "../lib/requests.js";

const account = document.getElementById("account");

try {
  const { me } = await api("GET", "/api/me");
  if (me) {
    account.replaceChildren(el("button", { type: "button", class: "button-quiet", text: "Delete my account", onclick: () => askToDelete(me) }));
  } else {
    account.replaceChildren(el("a", { href: signInUrl(), text: "Sign in with Discord" }), " to delete your account.");
  }
} catch (failure) {
  showError(document.getElementById("account-error"), failure.message);
}

function askToDelete({ name }) {
  confirmAction(`Delete the account ${name}?`, "This cannot be undone.", "Delete my account", async () => {
    await api("DELETE", "/api/me");
    account.textContent = "Your account has been deleted.";
  });
}
