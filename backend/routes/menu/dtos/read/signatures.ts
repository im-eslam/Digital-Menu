import type { MenuSignature } from "../../../../models/menu-signatures.ts";

export interface MenuSignatureDto {
  readonly id: number;
  readonly productId: number;
  readonly sortOrder: number;
}

export function toMenuSignature(row: MenuSignature): MenuSignatureDto {
  return {
    id: row.id,
    productId: row.productId,
    sortOrder: row.sortOrder,
  };
}
