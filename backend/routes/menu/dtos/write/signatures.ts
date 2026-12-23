import { z } from "zod";
import { numericParam, positiveInt, uniquePositiveIds } from "./_helpers.ts";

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
