export interface UserProfile {
  readonly id: number;
  readonly username: string;
  readonly language: string;
  readonly isMaster: boolean;
  readonly permissions: number;
}
