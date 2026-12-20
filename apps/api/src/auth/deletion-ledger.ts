import { createHash, randomUUID } from "node:crypto";
import { closeSync, fsyncSync, lstatSync, mkdirSync, openSync, readFileSync, readdirSync, renameSync, rmSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { z } from "zod";

const receiptSchema = z.strictObject({
  accountId: z.string().min(1),
  profilePhotos: z.array(z.strictObject({ communityId: z.uuid(), storageKey: z.uuid() })),
});
export type DeletionReceipt = z.infer<typeof receiptSchema>;
const markerName = ".ledger-v1";
const markerContents = "Folkstead account deletions v1\n";
const temporaryFilename = /^\.[a-f0-9-]{36}$/;

function syncDirectory(directory: string) {
  // Windows supports flushing file contents, but does not let Node open a directory for fsync.
  if (process.platform === "win32") return;
  const fd = openSync(directory, "r");
  try { fsyncSync(fd); } finally { closeSync(fd); }
}

function filename(id: string) {
  return createHash("sha256").update(id).digest("hex") + ".json";
}

export function deletionLedger(databasePath: string, initialize: boolean) {
  const parent = dirname(databasePath);
  const directory = join(parent, "account-deletions");
  if (databasePath !== ":memory:") {
    const marker = join(directory, markerName);
    const entry = lstatSync(directory, { throwIfNoEntry: false });
    if (entry && !entry.isDirectory()) throw new Error("The account deletion ledger is missing or invalid.");
    if (initialize && !lstatSync(marker, { throwIfNoEntry: false })) {
      if (mkdirSync(directory, { recursive: true, mode: 0o770 })) syncDirectory(parent);
      writeFileSync(marker, markerContents, { flag: "wx", flush: true, mode: 0o660 });
      syncDirectory(directory);
    }
    if (!lstatSync(marker, { throwIfNoEntry: false })?.isFile() || readFileSync(marker, "utf8") !== markerContents) {
      throw new Error("The account deletion ledger is missing or invalid.");
    }
  }

  return {
    record(receipt: DeletionReceipt) {
      if (databasePath === ":memory:") return;
      const temporary = join(directory, "." + randomUUID());
      try {
        writeFileSync(temporary, JSON.stringify(receiptSchema.parse(receipt)) + "\n", { flag: "wx", flush: true, mode: 0o660 });
        renameSync(temporary, join(directory, filename(receipt.accountId)));
        syncDirectory(directory);
      } finally {
        rmSync(temporary, { force: true });
      }
    },
    *receipts() {
      if (databasePath === ":memory:") return;
      for (const entry of readdirSync(directory, { withFileTypes: true })) {
        if (entry.name === markerName || (entry.isFile() && temporaryFilename.test(entry.name))) continue;
        if (!entry.isFile() || !/^[a-f0-9]{64}\.json$/.test(entry.name)) throw new Error("Unexpected account deletion ledger entry.");
        const receipt = receiptSchema.parse(JSON.parse(readFileSync(join(directory, entry.name), "utf8")));
        if (filename(receipt.accountId) !== entry.name) throw new Error("Account deletion ledger entry does not match its filename.");
        yield receipt;
      }
    },
  };
}
