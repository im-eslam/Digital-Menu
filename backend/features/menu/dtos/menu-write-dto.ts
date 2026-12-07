import { z } from "zod";
import { AVAILABILITY, BADGES, MENU_LIMITS } from "../../../schema/_index.ts";

const PG_INT_MAX = 2_147_483_647;
export const MAX_IMAGE_UPLOAD_BYTES = 5 * 1024 * 1024;

export const ALLOWED_IMAGE_MIME_TYPES = [
  "image/jpeg",
  "image/jpg",
  "image/png",
  "image/webp",
  "image/avif",
  "image/gif",
] as const;

const hasNoNullBytes = (value: string): boolean => !value.includes("\0");

const positiveInt = (max: number) =>
  z.number().refine((n) => Number.isInteger(n) && n >= 1 && n <= max);

const nonNegativeInt = (max: number) =>
  z.number().refine((n) => Number.isInteger(n) && n >= 0 && n <= max);

const numericParam = (max: number) =>
  z.string().regex(/^\d+$/).transform(Number).pipe(positiveInt(max));

const menuNameSchema = z
  .string()
  .trim()
  .min(1)
  .max(MENU_LIMITS.name.max)
  .refine(hasNoNullBytes);

const menuDescriptionSchema = z
  .string()
  .trim()
  .max(MENU_LIMITS.description.max)
  .refine(hasNoNullBytes);

const priceOptionNameSchema = z
  .string()
  .trim()
  .max(MENU_LIMITS.priceOptionName.max)
  .refine(hasNoNullBytes)
  .transform((value) => (value === "" ? null : value))
  .nullable();

export const currencySchema = z
  .string()
  .trim()
  .min(1)
  .max(MENU_LIMITS.currency.max)
  .refine(hasNoNullBytes);

export const idParamSchema = z.object({
  id: numericParam(PG_INT_MAX),
});

export const productIdParamSchema = z.object({
  productId: numericParam(PG_INT_MAX),
});

export const productChildIdParamSchema = z.object({
  productId: numericParam(PG_INT_MAX),
  id: numericParam(PG_INT_MAX),
});

export const productAddonParamSchema = z.object({
  productId: numericParam(PG_INT_MAX),
  addonId: numericParam(PG_INT_MAX),
});

export const productRelatedParamSchema = z.object({
  productId: numericParam(PG_INT_MAX),
  relatedProductId: numericParam(PG_INT_MAX),
});

export const pairingItemParamSchema = z.object({
  id: numericParam(PG_INT_MAX),
  productId: numericParam(PG_INT_MAX),
});

export const listProductsQuerySchema = z.object({
  categoryId: numericParam(PG_INT_MAX).optional(),
});

export const updateConfigInputSchema = z
  .object({
    currency: currencySchema.optional(),
    popupEnabled: z.boolean().optional(),
    popupImage: z
      .string()
      .trim()
      .max(MENU_LIMITS.image.max)
      .refine(hasNoNullBytes)
      .nullable()
      .optional(),
    popupDelaySeconds: nonNegativeInt(PG_INT_MAX).optional(),
  })
  .refine(
    (input) =>
      input.currency !== undefined ||
      input.popupEnabled !== undefined ||
      input.popupImage !== undefined ||
      input.popupDelaySeconds !== undefined
  );

export const imageUploadInputSchema = z.object({
  file: z.instanceof(File).superRefine((file, ctx) => {
    if (file.size === 0) {
      ctx.addIssue({
        code: "too_small",
        minimum: 1,
        origin: "file",
        inclusive: true,
        input: file,
      });
      return;
    }
    if (file.size > MAX_IMAGE_UPLOAD_BYTES) {
      ctx.addIssue({
        code: "too_big",
        maximum: MAX_IMAGE_UPLOAD_BYTES,
        origin: "file",
        inclusive: true,
        input: file,
      });
      return;
    }
    const allowed: readonly string[] = ALLOWED_IMAGE_MIME_TYPES;
    if (!allowed.includes(file.type.toLowerCase())) {
      ctx.addIssue({
        code: "custom",
        input: file,
      });
    }
  }),
});

export const createCategoryInputSchema = z.object({
  nameEn: menuNameSchema,
  nameAr: menuNameSchema,
});

export const updateCategoryInputSchema = z
  .object({
    nameEn: menuNameSchema.optional(),
    nameAr: menuNameSchema.optional(),
  })
  .refine((input) => input.nameEn !== undefined || input.nameAr !== undefined);

export const reorderIdsInputSchema = z.object({
  ids: z.array(positiveInt(PG_INT_MAX)),
});

export const createProductInputSchema = z.object({
  nameEn: menuNameSchema,
  nameAr: menuNameSchema,
  categoryId: positiveInt(PG_INT_MAX),
  isSinglePrice: z.boolean(),
  descriptionEn: menuDescriptionSchema.optional().default(""),
  descriptionAr: menuDescriptionSchema.optional().default(""),
  availability: z.enum(AVAILABILITY).optional().default(AVAILABILITY[0]),
  badge: z.enum(BADGES).nullable().optional().default(null),
});

export const updateProductInputSchema = z
  .object({
    nameEn: menuNameSchema.optional(),
    nameAr: menuNameSchema.optional(),
    categoryId: positiveInt(PG_INT_MAX).optional(),
    isSinglePrice: z.boolean().optional(),
    descriptionEn: menuDescriptionSchema.optional(),
    descriptionAr: menuDescriptionSchema.optional(),
    availability: z.enum(AVAILABILITY).optional(),
    badge: z.enum(BADGES).nullable().optional(),
    image: z
      .string()
      .trim()
      .refine(
        (value) =>
          value.length <= MENU_LIMITS.image.max && hasNoNullBytes(value)
      )
      .optional(),
  })
  .refine(
    (input) =>
      input.nameEn !== undefined ||
      input.nameAr !== undefined ||
      input.categoryId !== undefined ||
      input.isSinglePrice !== undefined ||
      input.descriptionEn !== undefined ||
      input.descriptionAr !== undefined ||
      input.availability !== undefined ||
      input.badge !== undefined ||
      input.image !== undefined
  );

export const reorderProductsInputSchema = z.object({
  categoryId: positiveInt(PG_INT_MAX),
  ids: z.array(positiveInt(PG_INT_MAX)),
});

export const createPriceOptionInputSchema = z.object({
  price: nonNegativeInt(PG_INT_MAX),
  nameEn: priceOptionNameSchema.optional().default(null),
  nameAr: priceOptionNameSchema.optional().default(null),
  discount: nonNegativeInt(PG_INT_MAX).optional().default(0),
});

export const updatePriceOptionInputSchema = z
  .object({
    price: nonNegativeInt(PG_INT_MAX).optional(),
    nameEn: priceOptionNameSchema.optional(),
    nameAr: priceOptionNameSchema.optional(),
    discount: nonNegativeInt(PG_INT_MAX).optional(),
  })
  .refine(
    (input) =>
      input.price !== undefined ||
      input.nameEn !== undefined ||
      input.nameAr !== undefined ||
      input.discount !== undefined
  );

export const createAddonInputSchema = z.object({
  nameEn: menuNameSchema,
  nameAr: menuNameSchema,
  price: nonNegativeInt(PG_INT_MAX),
});

export const updateAddonInputSchema = z
  .object({
    nameEn: menuNameSchema.optional(),
    nameAr: menuNameSchema.optional(),
    price: nonNegativeInt(PG_INT_MAX).optional(),
  })
  .refine(
    (input) =>
      input.nameEn !== undefined ||
      input.nameAr !== undefined ||
      input.price !== undefined
  );

export const linkProductAddonInputSchema = z.object({
  addonId: positiveInt(PG_INT_MAX),
  isBaristaWay: z.boolean().optional().default(false),
});

export const reorderProductAddonsInputSchema = z.object({
  addonIds: z.array(positiveInt(PG_INT_MAX)),
});

export const linkRelatedProductInputSchema = z.object({
  relatedProductId: positiveInt(PG_INT_MAX),
});

export const reorderRelatedProductsInputSchema = z.object({
  relatedProductIds: z.array(positiveInt(PG_INT_MAX)),
});

export const addSignatureInputSchema = z.object({
  productId: positiveInt(PG_INT_MAX),
});

export const reorderProductIdsInputSchema = z.object({
  productIds: z.array(positiveInt(PG_INT_MAX)),
});

export const createPairingInputSchema = z.object({
  price: nonNegativeInt(PG_INT_MAX),
  discount: nonNegativeInt(PG_INT_MAX).optional().default(0),
  items: z.array(positiveInt(PG_INT_MAX)).min(2),
});

export const updatePairingInputSchema = z
  .object({
    price: nonNegativeInt(PG_INT_MAX).optional(),
    discount: nonNegativeInt(PG_INT_MAX).optional(),
  })
  .refine((input) => input.price !== undefined || input.discount !== undefined);

export const addPairingItemInputSchema = z.object({
  productId: positiveInt(PG_INT_MAX),
});

export type IdParam = z.infer<typeof idParamSchema>;
export type ProductIdParam = z.infer<typeof productIdParamSchema>;
export type ProductChildIdParam = z.infer<typeof productChildIdParamSchema>;
export type ProductAddonParam = z.infer<typeof productAddonParamSchema>;
export type ProductRelatedParam = z.infer<typeof productRelatedParamSchema>;
export type PairingItemParam = z.infer<typeof pairingItemParamSchema>;
export type ListProductsQuery = z.infer<typeof listProductsQuerySchema>;
export type UpdateConfigInput = z.infer<typeof updateConfigInputSchema>;
export type ImageUploadInput = z.infer<typeof imageUploadInputSchema>;
export type CreateCategoryInput = z.infer<typeof createCategoryInputSchema>;
export type UpdateCategoryInput = z.infer<typeof updateCategoryInputSchema>;
export type ReorderIdsInput = z.infer<typeof reorderIdsInputSchema>;
export type CreateProductInput = z.infer<typeof createProductInputSchema>;
export type UpdateProductInput = z.infer<typeof updateProductInputSchema>;
export type ReorderProductsInput = z.infer<typeof reorderProductsInputSchema>;
export type CreatePriceOptionInput = z.infer<
  typeof createPriceOptionInputSchema
>;
export type UpdatePriceOptionInput = z.infer<
  typeof updatePriceOptionInputSchema
>;
export type CreateAddonInput = z.infer<typeof createAddonInputSchema>;
export type UpdateAddonInput = z.infer<typeof updateAddonInputSchema>;
export type LinkProductAddonInput = z.infer<typeof linkProductAddonInputSchema>;
export type ReorderProductAddonsInput = z.infer<
  typeof reorderProductAddonsInputSchema
>;
export type LinkRelatedProductInput = z.infer<
  typeof linkRelatedProductInputSchema
>;
export type ReorderRelatedProductsInput = z.infer<
  typeof reorderRelatedProductsInputSchema
>;
export type AddSignatureInput = z.infer<typeof addSignatureInputSchema>;
export type ReorderProductIdsInput = z.infer<
  typeof reorderProductIdsInputSchema
>;
export type CreatePairingInput = z.infer<typeof createPairingInputSchema>;
export type UpdatePairingInput = z.infer<typeof updatePairingInputSchema>;
export type AddPairingItemInput = z.infer<typeof addPairingItemInputSchema>;

export interface DeleteCategoryResponseDto {
  readonly deleted: number;
  readonly productCount: number;
}

export interface DeleteProductResponseDto {
  readonly deleted: number;
  readonly usedInPairings: number;
  readonly usedAsRelated: number;
  readonly isSignature: boolean;
}

export interface DeleteAddonResponseDto {
  readonly deleted: number;
  readonly productCount: number;
}
