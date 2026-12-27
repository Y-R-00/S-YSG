const { execFileSync } = require("node:child_process");

const [tag, previousTag, repository] = process.argv.slice(2);

if (!tag || !repository) {
  console.error("Usage: node append-contributors.js <tag> [previous-tag] <owner/repo>");
  process.exit(1);
}

function git(args) {
  return execFileSync("git", args, { encoding: "utf8" }).trim();
}

let range = tag;
if (previousTag) {
  range = `${previousTag}..${tag}`;
}

const output = git(["log", range, "--format=%an <%ae>", "--reverse"]);
const contributors = [
  ...new Map(
    output
      .split("\n")
      .filter(Boolean)
      .map((line) => {
        const match = line.match(/^(.+?) <([^<>]+)>$/);
        return match ? [match[2].toLowerCase(), `- ${match[1]} <${match[2]}>`] : null;
      })
      .filter(Boolean)
  ).values(),
];

if (contributors.length === 0) {
  process.exit(0);
}

let body = execFileSync(
  "gh",
  ["release", "view", tag, "--repo", repository, "--json", "body", "--jq", ".body"],
  { encoding: "utf8" }
).trim();

const marker = "## 👥 Contributors";
if (!body.includes(marker)) {
  body = `${body.trim()}\n\n${marker}\n\n${contributors.join("\n")}\n`;
}

execFileSync(
  "gh",
  ["release", "edit", tag, "--repo", repository, "--notes", body],
  { stdio: "inherit" }
);
