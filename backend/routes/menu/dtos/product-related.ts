import { z } from "zod";
import type { MenuProductRelated } from "../../../models/menu/product-related.ts";
import { numericParam, positiveInt, uniquePositiveIds } from "./_helpers.ts";

export interface MenuProductRelatedDto {
  readonly id: number;
  readonly relatedProductId: number;
}

export function toMenuProductRelated(
  row: MenuProductRelated
): MenuProductRelatedDto {
  return {
    id: row.id,
    relatedProductId: row.relatedProductId,
  };
}

export const productRelatedParamSchema = z.object({
  productId: numericParam(),
  relatedProductId: numericParam(),
});

export const linkMenuProductRelatedInputSchema = z
  .object({
    relatedProductId: positiveInt(),
  })
  .strict();

export const updateMenuProductRelatedInputSchema = z
  .object({
    relatedProductId: positiveInt(),
  })
  .strict();

export const reorderMenuProductRelatedInputSchema = z
  .object({
    relatedProductIds: uniquePositiveIds(),
  })
  .strict();

export type ProductRelatedParam = z.infer<typeof productRelatedParamSchema>;
export type LinkMenuProductRelatedInput = z.infer<
  typeof linkMenuProductRelatedInputSchema
>;
export type UpdateMenuProductRelatedInput = z.infer<
  typeof updateMenuProductRelatedInputSchema
>;
export type ReorderMenuProductRelatedInput = z.infer<
  typeof reorderMenuProductRelatedInputSchema
>;
