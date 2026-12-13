import { BadRequestException } from "@nestjs/common";
import { z } from "zod";

// Opaque cursors for newest-first pages ordered by a time and an ID. Each cursor is bound to the community,
// the list it came from, and that list's key, so it cannot be replayed against another list.
const pageCursorSchema = z.object({
  communityId: z.uuid(), scope: z.enum(["search", "pins", "direct-conversations"]), key: z.string(),
  at: z.number().int().min(0).max(8_640_000_000_000_000), id: z.uuid(),
}).strict();
export type PageCursor = z.infer<typeof pageCursorSchema>;

export function pageCursor(value: string | undefined, communityId: string, scope: PageCursor["scope"], key: string) {
  if (!value) return undefined;
  try {
    if (!/^[A-Za-z0-9_-]+$/.test(value)) throw new Error("Invalid encoding");
    const decoded = Buffer.from(value, "base64url");
    if (decoded.toString("base64url") !== value) throw new Error("Invalid encoding");
    const parsed = pageCursorSchema.parse(JSON.parse(decoded.toString("utf8")));
    if (parsed.communityId !== communityId || parsed.scope !== scope || parsed.key !== key) throw new Error("Wrong page context");
    return parsed;
  } catch {
    throw new BadRequestException({ code: "INVALID_CHAT_PAGE_CURSOR" });
  }
}

export function encodePageCursor(value: PageCursor) {
  return Buffer.from(JSON.stringify(value)).toString("base64url");
}
