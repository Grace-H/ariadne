// Read every page before deciding that a build is missing or safe to prune.
export function listReleases(api) {
  const releases = [];
  for (let page = 1; ; page++) {
    const batch = api(`releases?per_page=100&page=${page}`);
    releases.push(...batch);
    if (batch.length < 100) return releases;
  }
}

const buildNumber = (tag) => Number(tag.slice('build-'.length));

export function newestBuilds(releases) {
  return releases
    .filter((release) => /^build-\d+$/.test(release.tag_name))
    .sort((a, b) => buildNumber(b.tag_name) - buildNumber(a.tag_name));
}

// Creating a pruned build again would put it ahead of newer installers
// in the updater's feed. A retained release already has its original notes.
export function releasePlan(releases, build) {
  const tags = newestBuilds(releases).map((release) => release.tag_name);
  const since = tags.find((tag) => buildNumber(tag) < build) ?? 'v0-archive';
  if (tags.length && buildNumber(tags[0]) > build)
    return { action: 'skip', since, prune: [] };

  const exists = tags.includes(`build-${build}`);
  return {
    action: exists ? 'upload' : 'create',
    since,
    // A new release will take one of the three slots.
    prune: tags.slice(exists ? 3 : 2),
  };
}
