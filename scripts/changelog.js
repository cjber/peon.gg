const HEADING = /^## \[(.+?)\](?: - \d{4}-\d{2}-\d{2})?$/gm;

/** What CHANGELOG.md says about a version. A release with nothing to say is refused. */
export function notes(text, version) {
  const headings = [...text.matchAll(HEADING)];
  const index = headings.findIndex(([, name]) => name === version);
  if (index < 0) throw new Error(`CHANGELOG.md has no entry for ${version}`);
  const body = text.slice(headings[index].index + headings[index][0].length, headings[index + 1]?.index).trim();
  if (!body) throw new Error(`CHANGELOG.md says nothing about ${version}`);
  return body;
}

/** CHANGELOG.md with what is unreleased moved under `version`. */
export function prepare(text, version, date) {
  notes(text, "Unreleased");
  return text.replace("## [Unreleased]", `## [Unreleased]\n\n## [${version}] - ${date}`);
}
