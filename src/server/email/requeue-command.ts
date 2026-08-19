import { z } from "zod";

const requeueArgumentsSchema = z.tuple([z.string().cuid()]);

export function parseDeadLetterRequeueId(
  args: readonly string[],
): string | null {
  const parsed = requeueArgumentsSchema.safeParse(args);
  return parsed.success ? parsed.data[0] : null;
}
