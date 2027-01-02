import type { UserProfile } from "../../users/dtos/user-read-dto.ts";

export interface UserLoginResponse {
  readonly token: string;
  readonly user: UserProfile;
}
