// Keeps the test app's details where the OAuth library looks for them first, as a first visit to its address would.
import { APP, appDetails } from "./seed.js";

export default {
  async fetch(request) {
    const cache = await caches.open("workers-oauth-provider:cimd:v2");
    const details = appDetails(new URL(request.url).searchParams.get("site"));
    await cache.put(APP, Response.json(details, { headers: { "Cache-Control": "public, max-age=86400" } }));
    return new Response();
  },
};
