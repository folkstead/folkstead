// Uploads a Folkstead backup archive and records last-success gauges using the
// VM's identity. Runs on the VM with Node.js type stripping, so it uses only
// erasable TypeScript syntax and built-in modules.
import { createHash } from "node:crypto";
import { openAsBlob } from "node:fs";

type Fetch = (input: string | URL, init: RequestInit) => Promise<Response>;

export interface CloudSettings {
  project: string;
  bucket: string;
  writer: string;
}

const metadataTokenUrl = "http://169.254.169.254/computeMetadata/v1/instance/service-accounts/default/token";

function stringField(value: unknown, field: string) {
  if (typeof value !== "object" || value === null || !(field in value)) return undefined;
  const entry: unknown = Reflect.get(value, field);
  return typeof entry === "string" && entry !== "" ? entry : undefined;
}

async function request(fetcher: Fetch, url: string | URL, init: RequestInit, timeout = 10_000) {
  const response = await fetcher(url, { ...init, redirect: "error", signal: AbortSignal.timeout(timeout) });
  if (!response.ok) {
    // Report only the service and status; bodies can echo credentials.
    console.error(`${new URL(url).hostname} returned HTTP ${response.status}`);
    throw new Error("Request failed");
  }
  return response;
}

async function requireString(response: Response, field: string) {
  const value = stringField(await response.json(), field);
  if (!value) throw new Error("Unexpected response");
  return value;
}

async function upload(fetcher: Fetch, settings: CloudSettings, archive: string, name: string, vmToken: string) {
  const credentials = await request(
    fetcher,
    `https://iamcredentials.googleapis.com/v1/projects/-/serviceAccounts/${encodeURIComponent(settings.writer)}:generateAccessToken`,
    {
      method: "POST",
      headers: { Authorization: `Bearer ${vmToken}`, "Content-Type": "application/json" },
      body: JSON.stringify({ scope: ["https://www.googleapis.com/auth/devstorage.read_write"] }),
    },
  );
  const accessToken = await requireString(credentials, "accessToken");

  const body = await openAsBlob(archive, { type: "application/gzip" });
  const checksum = createHash("md5");
  for await (const chunk of body.stream()) checksum.update(chunk);
  const digest = checksum.digest("base64");

  // The writer can only create objects, so avoid the read probes the gcloud CLI makes.
  const url = new URL(`https://storage.googleapis.com/upload/storage/v1/b/${encodeURIComponent(settings.bucket)}/o`);
  url.search = new URLSearchParams({ uploadType: "media", ifGenerationMatch: "0", name }).toString();
  const response = await request(fetcher, url, {
    method: "POST",
    headers: { Authorization: `Bearer ${accessToken}`, "X-Goog-Hash": `md5=${digest}` },
    body,
  }, 10 * 60 * 1000);
  const object: unknown = await response.json();
  if (stringField(object, "name") !== name || stringField(object, "size") !== String(body.size) ||
    stringField(object, "md5Hash") !== digest) {
    throw new Error("Uploaded object does not match the archive");
  }
}

async function publishMetric(fetcher: Fetch, project: string, job: "backup" | "restore", token: string, now: Date) {
  await request(fetcher, `https://monitoring.googleapis.com/v3/projects/${encodeURIComponent(project)}/timeSeries`, {
    method: "POST",
    headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
    body: JSON.stringify({
      timeSeries: [{
        metric: { type: `custom.googleapis.com/folkstead/${job}_last_success` },
        resource: { type: "global", labels: { project_id: project } },
        points: [{ interval: { endTime: now.toISOString() }, value: { doubleValue: Math.floor(now.getTime() / 1000) } }],
      }],
    }),
  });
}

export async function run(args: readonly string[], env: NodeJS.ProcessEnv, fetcher: Fetch, now = () => new Date()) {
  const [command, argument, name] = args;
  const settings = { project: env.BACKUP_PROJECT ?? "", bucket: env.BACKUP_BUCKET ?? "", writer: env.BACKUP_WRITER ?? "" };
  try {
    if (!settings.project || !settings.bucket || !settings.writer) throw new Error("Missing settings");
    const metadata = await request(fetcher, metadataTokenUrl, { headers: { "Metadata-Flavor": "Google" } });
    const token = await requireString(metadata, "access_token");
    if (command === "upload" && argument && name?.startsWith("hourly/")) {
      await upload(fetcher, settings, argument, name, token);
    } else if (command === "metric" && (argument === "backup" || argument === "restore")) {
      await publishMetric(fetcher, settings.project, argument, token, now());
    } else {
      throw new Error("Unknown command");
    }
    return 0;
  } catch {
    console.error(command === "upload" ? "Could not upload the backup archive" : "Could not publish the last-success metric");
    return 1;
  }
}

if (import.meta.main) {
  process.exitCode = await run(process.argv.slice(2), process.env, fetch);
}
