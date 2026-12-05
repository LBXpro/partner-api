import { getInteger } from "../args.ts";
import { UsageError } from "../errors.ts";

/** Pull a required positional, failing with the command's own usage line. */
export function requireArg(
  args: readonly string[],
  index: number,
  name: string,
  usage: string,
): string {
  const value = args[index];
  if (value === undefined || value === "") {
    throw new UsageError(`Missing <${name}>.\n  usage: ${usage}`);
  }
  return value;
}

/** The option every single-company command takes besides its `<slug>`. */
export const COMPANY_ID_OPTION = [
  "--id <platformId>",
  "The company's permanent id, instead of a slug (a slug changes on a rename)",
] as const;

/**
 * The API path of one company: by its slug (the positional), or by its
 * permanent id with `--id`. One of the two, never both.
 */
export function companyPath(
  args: readonly string[],
  flags: Parameters<typeof getInteger>[0],
  usage: string,
): string {
  const id = getInteger(flags, "id");
  if (id === undefined) {
    return `/v1/partner/companies/${encodeURIComponent(requireArg(args, 0, "slug", usage))}`;
  }
  if (args[0] !== undefined && args[0] !== "") {
    throw new UsageError(`Give a <slug> or --id, not both.\n  usage: ${usage}`);
  }
  if (id < 1) throw new UsageError(`--id must be a positive whole number, got "${id}"`);
  return `/v1/partner/companies/by-id/${id}`;
}
