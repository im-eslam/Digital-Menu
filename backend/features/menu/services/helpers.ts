import { DrizzleQueryError } from "drizzle-orm";
import pg from "pg";
import sharp from "sharp";
import { fail, ok, type Result } from "../../../common/results.ts";
import type { MenuPriceDto } from "../dtos/menu-read-dto.ts";
import { MenuErrors } from "../errors.ts";
import type { PriceOptionRow } from "./repository.ts";

const PG_UNIQUE_VIOLATION = "23505";
const WEBP_QUALITY = 80;

export async function convertToWebp(
  file: File,
  maxDimension: number
): Promise<Result<Buffer>> {
  try {
    const inputBuffer = Buffer.from(await file.arrayBuffer());
    const outputBuffer = await sharp(inputBuffer)
      .rotate()
      .resize({
        width: maxDimension,
        height: maxDimension,
        fit: "inside",
        withoutEnlargement: true,
      })
      .webp({ quality: WEBP_QUALITY })
      .toBuffer();
    return ok(outputBuffer);
  } catch (error) {
    return fail(MenuErrors.ImageInvalid, error);
  }
}

export function isExactIdPermutation(
  submitted: readonly number[],
  existing: readonly number[]
): boolean {
  if (submitted.length !== existing.length) {
    return false;
  }
  if (new Set(submitted).size !== submitted.length) {
    return false;
  }
  const existingSet = new Set(existing);
  return submitted.every((id) => existingSet.has(id));
}

export function isUniqueViolation(error: unknown): boolean {
  const pgError = error instanceof DrizzleQueryError ? error.cause : error;
  return (
    pgError instanceof pg.DatabaseError && pgError.code === PG_UNIQUE_VIOLATION
  );
}

export function toPriceOptionDto(row: PriceOptionRow): MenuPriceDto {
  const hasName = row.nameEn !== null || row.nameAr !== null;
  return {
    id: row.id,
    name: hasName ? { en: row.nameEn ?? "", ar: row.nameAr ?? "" } : null,
    price: row.price,
    discount: row.discount,
    final: row.final,
  };
}
