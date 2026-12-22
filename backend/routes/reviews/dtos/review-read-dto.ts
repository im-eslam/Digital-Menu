import type { Review } from "../../../models/reviews.ts";

export interface ReviewDto {
  readonly id: number;
  readonly name: string;
  readonly contact: string;
  readonly message: string;
  readonly createdAt: string;
}

export interface ReviewPageDto {
  readonly items: readonly ReviewDto[];
  readonly page: number;
  readonly perPage: number;
  readonly total: number;
  readonly totalPages: number;
}

export interface DeletedReviewsDto {
  readonly deleted: number;
}

export function toReview(row: Review): ReviewDto {
  return {
    id: row.id,
    name: row.name,
    contact: row.contact,
    message: row.message,
    createdAt: row.createdAt.toISOString(),
  };
}
