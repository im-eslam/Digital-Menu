import { z } from "zod";
import { MENU_ADDON_LIMITS } from "../../../../models/menu/addons.ts";
import { nonNegativeInt, safeString } from "./_helpers.ts";

export const menuAddonNameSchema = safeString(MENU_ADDON_LIMITS.name);

export const createMenuAddonInputSchema = z
  .object({
    nameEn: menuAddonNameSchema,
    nameAr: menuAddonNameSchema,
    price: nonNegativeInt(),
    isAvailable: z.boolean().optional().default(true),
  })
  .strict();

export const updateMenuAddonInputSchema = z
  .object({
    nameEn: menuAddonNameSchema.optional(),
    nameAr: menuAddonNameSchema.optional(),
    price: nonNegativeInt().optional(),
    isAvailable: z.boolean().optional(),
  })
  .strict()
  .refine(
    (input) =>
      input.nameEn !== undefined ||
      input.nameAr !== undefined ||
      input.price !== undefined ||
      input.isAvailable !== undefined
  );

export type CreateMenuAddonInput = z.infer<typeof createMenuAddonInputSchema>;
export type UpdateMenuAddonInput = z.infer<typeof updateMenuAddonInputSchema>;
