import { openDatabase as openWithSchema } from "#platform/api";
import * as schema from "./schema.js";

export { DATABASE } from "#platform/api";

export function openDatabase(path: string) {
  return openWithSchema(path, schema);
}

export type AppDatabase = ReturnType<typeof openDatabase>["db"];
