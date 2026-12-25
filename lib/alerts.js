// Messages to the site's private Discord channel: every new post by a player, which is how the site is moderated, and every failure.

const QUIET_SECONDS = 600;

// Values that players typed go on one line, without Discord's formatting.
export const plain = (value) =>
  String(value)
    .replace(/\s+/g, " ")
    .replace(/[\\`*_~|<>[\]()#]/g, "\\$&");

/** A message whose values players typed. */
export const line = (text, ...values) => String.raw({ raw: text }, ...values.map(plain));

/** Posts as peon.gg, whatever the webhook is called in Discord. */
export async function tell(env, content) {
  const response = await fetch(env.DISCORD_WEBHOOK_URL, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      username: "peon.gg",
      avatar_url: "https://peon.gg/apple-touch-icon.png",
      content: content.slice(0, 2000),
      allowed_mentions: { parse: [] },
    }),
  });
  if (!response.ok) throw new Error(`Discord answered ${response.status} for the webhook`);
}

/** A Pages function that reports what it throws. */
export const reported = (where, serve) => async (context) => {
  const { request, env } = context;
  const waitUntil = context.waitUntil.bind(context);
  try {
    return await serve({ request, env, waitUntil });
  } catch (error) {
    waitUntil(report({ env, url: new URL(request.url) }, where, error));
    return new Response("Something went wrong here. Try again in a minute.", { status: 500 });
  }
};

/** Logs a failure and tells the channel, once in ten minutes for each `where`. Never throws, so it can be handed to waitUntil. */
export async function report({ env, url }, where, error) {
  console.error(where, error);
  try {
    const key = new URL(`/failures/${encodeURIComponent(where)}`, url).href;
    if (await caches.default.match(key)) return;
    await tell(env, `**${url.host} failed:** ${plain(where)}\n${plain(error.message)}`);
    await caches.default.put(key, new Response("", { headers: { "Cache-Control": `max-age=${QUIET_SECONDS}` } }));
  } catch (failure) {
    console.error(failure);
  }
}
