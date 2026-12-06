export interface AdminProfile {
  readonly id: number;
  readonly username: string;
  readonly language: string;
}

export interface AdminLoginResponse {
  readonly token: string;
  readonly admin: AdminProfile;
}
