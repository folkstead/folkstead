import { z } from "zod";

export const createOperationHeader = "idempotency-key";
export const createOperationSchema = z.object({ operationKey: z.uuid().toLowerCase() });
