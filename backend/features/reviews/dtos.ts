// import { Result } from "../../common/results.ts";
// import { REVIEW_LIMITS } from "../../data/schema.ts";
// import { ReviewErrors } from "./errors.ts";

// export interface ReviewReadDto {
//   readonly id: number;
//   readonly name: string;
//   readonly contact: string;
//   readonly message: string;
//   readonly createdAt: string;
// }

// export interface ReviewPageReadDto {
//   readonly items: ReviewReadDto[];
//   readonly page: number;
//   readonly perPage: number;
//   readonly total: number;
//   readonly totalPages: number;
// }

// export interface ReviewQuery {
//   readonly q?: string;
//   readonly page: number;
//   readonly perPage: number;
// }

// export interface CreateReviewWriteDto {
//   readonly message: string;
//   readonly name: string;
//   readonly contact: string;
//   readonly website: string;
// }

// export interface DeleteReviewsWriteDto {
//   readonly ids: number[];
// }

// export function toReviewReadDto(row: {
//   id: number;
//   name: string;
//   contact: string;
//   message: string;
//   createdAt: Date;
// }): ReviewReadDto {
//   return {
//     id: row.id,
//     name: row.name,
//     contact: row.contact,
//     message: row.message,
//     createdAt: row.createdAt.toISOString(),
//   };
// }

// function hasNullByte(value: string): boolean {
//   return value.includes("\0");
// }

// function charCount(value: string): number {
//   return [...value].length;
// }

// export function parseCreateReviewDto(
//   raw: Record<string, unknown>
// ): Result<CreateReviewWriteDto> {
//   const message = typeof raw.message === "string" ? raw.message.trim() : "";
//   const name = typeof raw.name === "string" ? raw.name.trim() : "";
//   const contact = typeof raw.contact === "string" ? raw.contact.trim() : "";
//   const website =
//     typeof raw.website === "string" ? raw.website.slice(0, 200) : "";

//   if (hasNullByte(message) || hasNullByte(name) || hasNullByte(contact)) {
//     return Result.fail("Validation", ReviewErrors.InvalidCharacter);
//   }

//   if (!message) {
//     return Result.fail("Validation", ReviewErrors.MessageRequired);
//   }

//   const messageLen = charCount(message);
//   if (
//     messageLen < REVIEW_LIMITS.message.min ||
//     messageLen > REVIEW_LIMITS.message.max
//   ) {
//     return Result.fail("Validation", ReviewErrors.MessageLength);
//   }

//   if (charCount(name) > REVIEW_LIMITS.name.max) {
//     return Result.fail("Validation", ReviewErrors.NameTooLong);
//   }

//   if (charCount(contact) > REVIEW_LIMITS.contact.max) {
//     return Result.fail("Validation", ReviewErrors.ContactTooLong);
//   }

//   return Result.ok({ message, name, contact, website });
// }

// function parsePageNumber(
//   raw: string | undefined,
//   fallback: number,
//   max: number
// ): number {
//   if (!raw || !/^\d+$/.test(raw)) return fallback;
//   return Math.min(max, Math.max(1, Number(raw)));
// }

// export function parseReviewQuery(
//   raw: Record<string, string | undefined>
// ): Result<ReviewQuery> {
//   const q = raw.q?.trim();
//   if (q && hasNullByte(q)) {
//     return Result.fail("Validation", ReviewErrors.InvalidCharacter);
//   }
//   if (q && charCount(q) > REVIEW_LIMITS.search.max) {
//     return Result.fail("Validation", ReviewErrors.SearchTooLong);
//   }

//   return Result.ok({
//     q: q || undefined,
//     page: parsePageNumber(raw.page, 1, REVIEW_LIMITS.paging.maxPage),
//     perPage: parsePageNumber(
//       raw.perPage ?? raw.per_page,
//       REVIEW_LIMITS.paging.defaultPerPage,
//       REVIEW_LIMITS.paging.maxPerPage
//     ),
//   });
// }

// export function parseDeleteReviewsDto(
//   raw: Record<string, unknown>
// ): Result<DeleteReviewsWriteDto> {
//   if (!Array.isArray(raw.ids)) {
//     return Result.fail("Validation", ReviewErrors.InvalidDeleteIds);
//   }

//   if (
//     raw.ids.length < 1 ||
//     raw.ids.length > REVIEW_LIMITS.bulkDelete.maxIds ||
//     raw.ids.some(
//       (id) =>
//         typeof id !== "number" ||
//         !Number.isInteger(id) ||
//         id < 1 ||
//         id > 2_147_483_647
//     )
//   ) {
//     return Result.fail("Validation", ReviewErrors.InvalidDeleteIds);
//   }

//   return Result.ok({ ids: [...new Set(raw.ids as number[])] });
// }
