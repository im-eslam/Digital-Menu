import { z } from "zod";
import { MENU_ADDON_LIMITS } from "../../../../models/menu-addons.ts";
import {
  MAX_BULK_ITEMS,
  hasUniqueIds,
  nonNegativeInt,
  positiveInt,
  safeString,
} from "./_lib.ts";

const menuAddonNameSchema = safeString(MENU_ADDON_LIMITS.name);

const updateMenuAddonFields = {
  nameEn: menuAddonNameSchema.optional(),
  nameAr: menuAddonNameSchema.optional(),
  price: nonNegativeInt().optional(),
  isAvailable: z.boolean().optional(),
};

const hasAddonUpdateFields = (input: {
  nameEn?: string;
  nameAr?: string;
  price?: number;
  isAvailable?: boolean;
}): boolean =>
  input.nameEn !== undefined ||
  input.nameAr !== undefined ||
  input.price !== undefined ||
  input.isAvailable !== undefined;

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
  .object(updateMenuAddonFields)
  .strict()
  .refine(hasAddonUpdateFields);

const updateMenuAddonItemSchema = z
  .object({
    id: positiveInt(),
    ...updateMenuAddonFields,
  })
  .strict()
  .refine(hasAddonUpdateFields);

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
