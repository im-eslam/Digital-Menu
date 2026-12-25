import { z } from "zod";
import {
  MAX_BULK_ITEMS,
  hasUniqueIds,
  numericParam,
  positiveInt,
  uniquePositiveIds,
} from "./_helpers.ts";

export const signatureProductParamSchema = z.object({
  productId: numericParam(),
});

export const addMenuSignatureInputSchema = z
  .object({
    productId: positiveInt(),
  })
  .strict();

export const addManyMenuSignaturesInputSchema = z
  .object({
    productIds: z
      .array(positiveInt())
      .min(1)
      .max(MAX_BULK_ITEMS)
      .refine(hasUniqueIds),
  })
  .strict();

export const deleteMenuSignaturesInputSchema = z
  .object({
    productIds: z
      .array(positiveInt())
      .min(1)
      .max(MAX_BULK_ITEMS)
      .transform((ids) => [...new Set(ids)]),
  })
  .strict();

export const reorderMenuSignaturesInputSchema = z
  .object({
    productIds: uniquePositiveIds(),
  })
  .strict();

export type SignatureProductParam = z.infer<typeof signatureProductParamSchema>;
export type AddMenuSignatureInput = z.infer<typeof addMenuSignatureInputSchema>;
export type AddManyMenuSignaturesInput = z.infer<
  typeof addManyMenuSignaturesInputSchema
>;
export type DeleteMenuSignaturesInput = z.infer<
  typeof deleteMenuSignaturesInputSchema
>;
export type ReorderMenuSignaturesInput = z.infer<
  typeof reorderMenuSignaturesInputSchema
>;
