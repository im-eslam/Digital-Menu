import type { MenuConfig } from "../../../../models/menu-config.ts";

export interface MenuConfigDto {
  readonly id: number;
  readonly currency: string;
  readonly updatedAt: string;
}

export function toMenuConfig(row: MenuConfig): MenuConfigDto {
  return {
    id: row.id,
    currency: row.currency,
    updatedAt: row.updatedAt.toISOString(),
  };
}
