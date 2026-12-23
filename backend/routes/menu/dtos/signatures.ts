import { z } from "zod";
import type { MenuSignature } from "../../../models/menu/signatures.ts";
import { numericParam, positiveInt, uniquePositiveIds } from "./_helpers.ts";

export interface MenuSignatureDto {
  readonly id: number;
  readonly productId: number;
}

export function toMenuSignature(row: MenuSignature): MenuSignatureDto {
  return {
    id: row.id,
    productId: row.productId,
  };
}

export const signatureProductParamSchema = z.object({
  productId: numericParam(),
});

export const addMenuSignatureInputSchema = z
  .object({
    productId: positiveInt(),
  })
  .strict();

export const reorderMenuSignaturesInputSchema = z
  .object({
    productIds: uniquePositiveIds(),
  })
  .strict();

export type SignatureProductParam = z.infer<typeof signatureProductParamSchema>;
export type AddMenuSignatureInput = z.infer<typeof addMenuSignatureInputSchema>;
export type ReorderMenuSignaturesInput = z.infer<
  typeof reorderMenuSignaturesInputSchema
>;
