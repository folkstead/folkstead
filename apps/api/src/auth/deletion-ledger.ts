import { createHash, randomUUID } from "node:crypto";
import { closeSync, fsyncSync, mkdirSync, openSync, readFileSync, readdirSync, renameSync, rmSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { z } from "zod";

const receiptSchema = z.strictObject({
  accountId: z.string().min(1),
  profilePhotos: z.array(z.object({ communityId: z.uuid(), storageKey: z.uuid() })),
});
export type DeletionReceipt = z.infer<typeof receiptSchema>;

function syncDirectory(directory: string) {
  // Windows supports flushing file contents, but does not let Node open a directory for fsync.
  if (process.platform === "win32") return;
  const fd = openSync(directory, "r");
  try { fsyncSync(fd); } finally { closeSync(fd); }
}

function filename(id: string) {
  return createHash("sha256").update(id).digest("hex") + ".json";
}

export function deletionLedger(databasePath: string) {
  const parent = dirname(databasePath);
  const directory = join(parent, "account-deletions");
  if (databasePath !== ":memory:") {
    if (mkdirSync(directory, { recursive: true, mode: 0o770 })) syncDirectory(parent);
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
        if (entry.name.startsWith(".")) continue; // A crash can leave a temporary file before the atomic rename.
        if (!entry.isFile() || !/^[a-f0-9]{64}\.json$/.test(entry.name)) throw new Error("Unexpected account deletion ledger entry.");
        const receipt = receiptSchema.parse(JSON.parse(readFileSync(join(directory, entry.name), "utf8")));
        if (filename(receipt.accountId) !== entry.name) throw new Error("Account deletion ledger entry does not match its filename.");
        yield receipt;
      }
    },
  };
}
