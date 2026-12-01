// import {
//   and,
//   count,
//   desc,
//   eq,
//   ilike,
//   inArray,
//   isNull,
//   or,
//   type SQL,
// } from "drizzle-orm";
// import { Result } from "../../common/results.ts";
// import { db } from "../../data/db.ts";
// import { reviews } from "../../data/schema.ts";
// import {
//   toReviewReadDto,
//   type CreateReviewWriteDto,
//   type ReviewPageReadDto,
//   type ReviewQuery,
//   type ReviewReadDto,
// } from "./dtos.ts";
// import { ReviewErrors } from "./errors.ts";

// export const reviewsService = {
//   async create(
//     clientId: string,
//     dto: CreateReviewWriteDto
//   ): Promise<Result<{ id: number | null }>> {
//     if (dto.website.trim().length > 0) {
//       return Result.ok({ id: null });
//     }

//     const [created] = await db
//       .insert(reviews)
//       .values({
//         clientId,
//         name: dto.name,
//         contact: dto.contact,
//         message: dto.message,
//       })
//       .returning({ id: reviews.id });

//     return Result.ok({ id: created.id });
//   },

//   async getAll(
//     clientId: string,
//     query: ReviewQuery
//   ): Promise<Result<ReviewPageReadDto>> {
//     const where = buildActiveFilter(clientId, query.q);

//     const [{ total }] = await db
//       .select({ total: count() })
//       .from(reviews)
//       .where(where);

//     if (total === 0) {
//       return Result.ok({
//         items: [],
//         page: 1,
//         perPage: query.perPage,
//         total: 0,
//         totalPages: 1,
//       });
//     }

//     const totalPages = Math.ceil(total / query.perPage);
//     const currentPage = Math.min(query.page, totalPages);

//     const rows = await db
//       .select()
//       .from(reviews)
//       .where(where)
//       .orderBy(desc(reviews.createdAt), desc(reviews.id))
//       .limit(query.perPage)
//       .offset((currentPage - 1) * query.perPage);

//     return Result.ok({
//       items: rows.map(toReviewReadDto),
//       page: currentPage,
//       perPage: query.perPage,
//       total,
//       totalPages,
//     });
//   },

//   async getById(clientId: string, id: number): Promise<Result<ReviewReadDto>> {
//     const review = await findActiveById(clientId, id);
//     if (!review) {
//       return Result.fail("NotFound", ReviewErrors.NotFound);
//     }
//     return Result.ok(toReviewReadDto(review));
//   },

//   async deleteById(clientId: string, id: number): Promise<Result> {
//     const now = new Date();
//     const updated = await db
//       .update(reviews)
//       .set({ deletedAt: now, updatedAt: now })
//       .where(
//         and(
//           eq(reviews.id, id),
//           eq(reviews.clientId, clientId),
//           isNull(reviews.deletedAt)
//         )
//       )
//       .returning({ id: reviews.id });

//     if (updated.length === 0) {
//       return Result.fail("NotFound", ReviewErrors.NotFound);
//     }

//     return Result.ok();
//   },

//   async deleteMany(
//     clientId: string,
//     ids: number[]
//   ): Promise<Result<{ deleted: number }>> {
//     const now = new Date();
//     const updated = await db
//       .update(reviews)
//       .set({ deletedAt: now, updatedAt: now })
//       .where(
//         and(
//           eq(reviews.clientId, clientId),
//           isNull(reviews.deletedAt),
//           inArray(reviews.id, ids)
//         )
//       )
//       .returning({ id: reviews.id });

//     return Result.ok({ deleted: updated.length });
//   },
// } as const;

// // ==== Helper Functions ====

// function buildActiveFilter(clientId: string, search?: string): SQL | undefined {
//   const base = and(eq(reviews.clientId, clientId), isNull(reviews.deletedAt));
//   if (!search) return base;

//   const escaped = search.replace(/[\\%_]/g, "\\$&");
//   const pattern = `%${escaped}%`;
//   const textMatch = or(
//     ilike(reviews.name, pattern),
//     ilike(reviews.contact, pattern),
//     ilike(reviews.message, pattern)
//   );

//   return and(base, textMatch);
// }

// async function findActiveById(clientId: string, id: number) {
//   const [row] = await db
//     .select()
//     .from(reviews)
//     .where(
//       and(
//         eq(reviews.id, id),
//         eq(reviews.clientId, clientId),
//         isNull(reviews.deletedAt)
//       )
//     )
//     .limit(1);
//   return row ?? null;
// }
