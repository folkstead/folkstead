import { BadRequestException } from "@nestjs/common";
import { z } from "zod";

export function validation<T>(schema: z.ZodType<T>, input: unknown): T {
  const result = schema.safeParse(input);
  if (!result.success) {
    throw new BadRequestException({
      code: "INVALID_INPUT",
      fieldErrors: z.flattenError(result.error).fieldErrors,
    });
  }
  return result.data;
}
