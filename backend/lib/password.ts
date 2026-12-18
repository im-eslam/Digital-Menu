import { compare, hash, hashSync } from "bcryptjs";

const DUMMY_HASH = hashSync("timing-guard-placeholder", 10);

export async function hashPassword(password: string): Promise<string> {
  return hash(password, 10);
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
