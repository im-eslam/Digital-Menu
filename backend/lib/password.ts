import { compare, hash, hashSync, truncates } from "bcryptjs";

const COST_ROUNDS = 10;
const DUMMY_HASH = hashSync("timing-guard-placeholder", COST_ROUNDS);

export function isPasswordTruncated(password: string): boolean {
  return truncates(password);
}

export async function hashPassword(password: string): Promise<string> {
  return hash(password, COST_ROUNDS);
}

export async function verifyPassword(
  password: string,
  stored: string | null
): Promise<boolean> {
  if (!stored) {
    await compare(password, DUMMY_HASH);
    return false;
  }
  return compare(password, stored);
}
