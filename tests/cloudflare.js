// Loaded before the tests: what the OAuth library takes from Cloudflare's runtime, which node does not have.
import { registerHooks } from "node:module";

const url = "data:text/javascript,export class WorkerEntrypoint {}";
registerHooks({
  resolve: (name, context, next) => (name === "cloudflare:workers" ? { url, shortCircuit: true } : next(name, context)),
});
globalThis.Cloudflare = { compatibilityFlags: { global_fetch_strictly_public: true } };
