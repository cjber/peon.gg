// Whether a claim's GitHub repository is still there.

/** True when the public repository answers, false when GitHub says it does not exist. Any other answer throws: it says nothing about the repository. */
export async function repoExists(link, { token, fetch: fetchImpl = globalThis.fetch } = {}) {
  const path = new URL(link).pathname;
  const headers = { "User-Agent": "peon.gg", Accept: "application/vnd.github+json", ...(token && { Authorization: `Bearer ${token}` }) };
  const response = await fetchImpl(`https://api.github.com/repos${path}`, { headers });
  if (response.status === 404) return false;
  if (!response.ok) throw new Error(`GitHub answered ${response.status} for ${path}`);
  return true;
}
