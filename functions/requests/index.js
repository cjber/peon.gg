// The template behind every request's page has nothing to show on its own.

export const onRequestGet = ({ request }) => Response.redirect(new URL("/", request.url).href, 301);
