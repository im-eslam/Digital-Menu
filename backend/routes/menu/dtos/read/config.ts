import type { MenuConfig } from "../../../../models/menu/config.ts";

export interface MenuConfigDto {
  readonly currency: string;
  readonly updatedAt: string;
}

export function toMenuConfig(row: MenuConfig): MenuConfigDto {
  return {
    currency: row.currency,
    updatedAt: row.updatedAt.toISOString(),
  };
}
