import type { Language, User } from "../../../models/users.ts";

export interface UserProfile {
  readonly id: number;
  readonly username: string;
  readonly language: Language;
  readonly isMaster: boolean;
  readonly permissions: number;
}

export function toUser(row: User): UserProfile {
  return {
    id: row.id,
    username: row.username,
    language: row.language,
    isMaster: row.isMaster,
    permissions: row.permissions,
  };
}
