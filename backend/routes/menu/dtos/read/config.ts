import type { MenuConfig } from "../../../../models/menu/config.ts";

export interface MenuConfigDto {
  readonly id: string;
  readonly currency: string;
  readonly updatedAt: string;
}

export function toMenuConfig(row: MenuConfig): MenuConfigDto {
  return {
    id: row.clientId,
    currency: row.currency,
    updatedAt: row.updatedAt.toISOString(),
  };
}
