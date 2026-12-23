import type { MenuPopup } from "../../../../models/menu/popups.ts";

export interface MenuPopupDto {
  readonly enabled: boolean;
  readonly image: string | null;
  readonly targetUrl: string | null;
  readonly delaySeconds: number;
}

export function toMenuPopup(row: MenuPopup): MenuPopupDto {
  return {
    enabled: row.enabled,
    image: row.image,
    targetUrl: row.targetUrl,
    delaySeconds: row.delaySeconds,
  };
}
