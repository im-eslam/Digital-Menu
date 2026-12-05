import type { AdminRole } from "../../../schema/_index.ts";

export interface AdminProfile {
  readonly id: number;
  readonly username: string;
  readonly language: string;
  readonly roleLevel: AdminRole;
}

export interface AdminLoginResponse {
  readonly token: string;
  readonly admin: AdminProfile;
}
