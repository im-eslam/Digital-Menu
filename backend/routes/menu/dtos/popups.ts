import { z } from "zod";
import {
  MENU_POPUP_LIMITS,
  type MenuPopup,
} from "../../../models/menu/popups.ts";
import { nonNegativeInt, nullableSafeString } from "./_helpers.ts";

export interface MenuPopupDto {
  readonly enabled: boolean;
  readonly image: string | null;
  readonly targetUrl: string | null;
  readonly delaySeconds: number;
}

export const DEFAULT_MENU_POPUP: MenuPopupDto = {
  enabled: false,
  image: null,
  targetUrl: null,
  delaySeconds: 1,
};

export function toMenuPopup(row: MenuPopup): MenuPopupDto {
  return {
    enabled: row.enabled,
    image: row.image,
    targetUrl: row.targetUrl,
    delaySeconds: row.delaySeconds,
  };
}

function isHttpUrl(value: string): boolean {
  try {
    const parsed = new URL(value);
    return parsed.protocol === "http:" || parsed.protocol === "https:";
  } catch {
    return false;
  }
}

export const menuPopupImageSchema = nullableSafeString(
  MENU_POPUP_LIMITS.image.max
);

export const menuPopupTargetUrlSchema = nullableSafeString(
  MENU_POPUP_LIMITS.targetUrl.max
).refine((value) => value === null || isHttpUrl(value));

export const updateMenuPopupInputSchema = z
  .object({
    enabled: z.boolean().optional(),
    image: menuPopupImageSchema.optional(),
    targetUrl: menuPopupTargetUrlSchema.optional(),
    delaySeconds: nonNegativeInt().optional(),
  })
  .strict()
  .refine(
    (input) =>
      input.enabled !== undefined ||
      input.image !== undefined ||
      input.targetUrl !== undefined ||
      input.delaySeconds !== undefined
  );

export type UpdateMenuPopupInput = z.infer<typeof updateMenuPopupInputSchema>;
