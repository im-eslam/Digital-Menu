import { z } from "zod";
import { MENU_POPUP_LIMITS } from "../../../../models/menu/popups.ts";
import { nonNegativeInt, nullableSafeString } from "./_helpers.ts";

function isHttpUrl(value: string): boolean {
  try {
    const parsed = new URL(value);
    return parsed.protocol === "http:" || parsed.protocol === "https:";
  } catch {
    return false;
  }
}

export const menuPopupTargetUrlSchema = nullableSafeString(
  MENU_POPUP_LIMITS.targetUrl.max
).refine((value) => value === null || isHttpUrl(value));

export const updateMenuPopupInputSchema = z
  .object({
    enabled: z.boolean().optional(),
    targetUrl: menuPopupTargetUrlSchema.optional(),
    delaySeconds: nonNegativeInt().optional(),
  })
  .strict()
  .refine(
    (input) =>
      input.enabled !== undefined ||
      input.targetUrl !== undefined ||
      input.delaySeconds !== undefined
  );

export type UpdateMenuPopupInput = z.infer<typeof updateMenuPopupInputSchema>;
