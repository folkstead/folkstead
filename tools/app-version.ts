import { execFileSync } from "node:child_process";

const baseline = process.argv[2] ?? "e1677952b14a7dcb7eda8843f60e1f02042558a9";
const git = (...args: string[]) => execFileSync("git", args, { encoding: "utf8" }).trim();
const integrations = git("rev-list", "--first-parent", "--reverse", `${baseline}..HEAD`).split("\n").filter(Boolean);
const firstIntegration = integrations[0];
const firstParent = git("rev-parse", firstIntegration === undefined ? "HEAD" : `${firstIntegration}^1`);
if (firstParent !== baseline) throw new Error(`Version baseline ${baseline} must be in the first-parent history of HEAD.`);

const version: [number, number, number] = [1, 0, 0];
for (const commit of integrations) {
  const bump = commitMessages(`${commit}^1..${commit}`).reduce((strongest, message) => Math.min(strongest, bumpFor(message)), 2);
  if (bump === 0) {
    version[0] += 1;
    version[1] = 0;
    version[2] = 0;
  } else if (bump === 1) {
    version[1] += 1;
    version[2] = 0;
  } else {
    version[2] += 1;
  }
}
console.log(version.join("."));

function commitMessages(revisions: string): string[] {
  const fields = git("log", "-z", "--no-merges", "--format=%s%x00%B", revisions).split("\0");
  const messages: string[] = [];
  for (let index = 0; index + 1 < fields.length; index += 2) {
    messages.push(fields[index + 1] ?? "");
  }
  return messages;
}

/** 0 = major, 1 = minor, 2 = patch. Only the subject and BREAKING footers count. */
function bumpFor(message: string): 0 | 1 | 2 {
  const subject = message.split("\n", 1)[0] ?? "";
  const footer = message.search(/\r?\n[ \t]*\r?\n(?:[\w-]+|BREAKING CHANGE)(?:: | #)\S/);
  if (
    /^[a-z][a-z0-9-]*(?:\([^\s()]+\))?!: \S/i.test(subject) ||
    (footer >= 0 && /^BREAKING[ -]CHANGE: \S/m.test(message.slice(footer)))
  ) return 0;
  return /^feat(?:\([^\s()]+\))?: \S/i.test(subject) ? 1 : 2;
}
