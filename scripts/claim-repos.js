// Clears the GitHub link of every claim whose repository GitHub says no longer exists, so a request's page and its markdown
// stop sending builders to a dead address. The claim stays. The workflow runs this daily with CLOUDFLARE_D1_TOKEN and its own
// GITHUB_TOKEN; an answer other than 200 or 404 leaves that link for the next run.

import { pathToFileURL } from "node:url";

import { repoExists } from "../lib/github.js";
import { d1Query, databaseId } from "./reddit.js";

/** Returns the process exit code: 1 when GitHub could not say for some repository, so the run is reported and tried again. */
export async function runClaimRepos({ github, log = console.log, error = console.error, ...d1 }) {
  const repos = (await d1Query(d1, "SELECT DISTINCT repo FROM claims WHERE repo IS NOT NULL")).map(({ repo }) => repo);
  let unknown = 0;
  for (const repo of repos) {
    try {
      if (await repoExists(repo, github)) continue;
    } catch (err) {
      error(`${repo}: ${err.message}`);
      unknown++;
      continue;
    }
    await d1Query(d1, "UPDATE claims SET repo = NULL WHERE repo = ?", [repo]);
    log(`${repo}: gone, link cleared`);
  }
  return unknown ? 1 : 0;
}

async function main() {
  const config = {
    account: process.env.CLOUDFLARE_ACCOUNT_ID,
    token: process.env.CLOUDFLARE_API_TOKEN,
    database: databaseId(),
    github: { token: process.env.GITHUB_TOKEN },
  };
  if (!config.account || !config.token) throw new Error("CLOUDFLARE_ACCOUNT_ID and CLOUDFLARE_API_TOKEN are needed");
  process.exitCode = await runClaimRepos(config);
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  main().catch((error) => {
    console.error(error);
    process.exitCode = 1;
  });
}
