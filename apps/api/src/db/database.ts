import { openDatabase as openWithSchema } from "#platform/api";
import * as platformSchema from "#platform/api/schema";
import * as appSchema from "./schema.js";

export function openDatabase(path: string) {
  return openWithSchema(path, { ...platformSchema, ...appSchema });
}

export type AppDatabase = ReturnType<typeof openDatabase>["db"];
