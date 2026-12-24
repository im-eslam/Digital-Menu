import { z } from "zod";
import { MENU_ADDON_LIMITS } from "../../../../models/menu/addons.ts";
import {
  hasUniqueIds,
  nonNegativeInt,
  positiveInt,
  safeString,
} from "./_helpers.ts";
import { MAX_BULK_ITEMS } from "./_shared.ts";

export const menuAddonNameSchema = safeString(MENU_ADDON_LIMITS.name);

export const createMenuAddonInputSchema = z
  .object({
    nameEn: menuAddonNameSchema,
    nameAr: menuAddonNameSchema,
    price: nonNegativeInt(),
    isAvailable: z.boolean().optional().default(true),
  })
  .strict();

export const createManyMenuAddonsInputSchema = z
  .object({
    items: z.array(createMenuAddonInputSchema).min(1).max(MAX_BULK_ITEMS),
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

const updateMenuAddonItemSchema = z
  .object({
    id: positiveInt(),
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

export const updateManyMenuAddonsInputSchema = z
  .object({
    items: z
      .array(updateMenuAddonItemSchema)
      .min(1)
      .max(MAX_BULK_ITEMS)
      .refine((items) => hasUniqueIds(items.map((item) => item.id))),
  })
  .strict();

export type CreateMenuAddonInput = z.infer<typeof createMenuAddonInputSchema>;
export type CreateManyMenuAddonsInput = z.infer<
  typeof createManyMenuAddonsInputSchema
>;
export type UpdateMenuAddonInput = z.infer<typeof updateMenuAddonInputSchema>;
export type UpdateManyMenuAddonsInput = z.infer<
  typeof updateManyMenuAddonsInputSchema
>;
