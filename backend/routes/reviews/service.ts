import { Result } from "../../common/returns.ts";
import { ClientRepository } from "../../repositories/clients.ts";
import { ReviewRepository } from "../../repositories/reviews.ts";
import {
  toReview,
  type DeletedReviewsDto,
  type ReviewDto,
  type ReviewPageDto,
} from "./dtos/review-read-dto.ts";
import type {
  CreateReviewInput,
  DeleteReviewsInput,
  ListReviewsQuery,
  ReviewIdParam,
} from "./dtos/review-write-dto.ts";
import { ReviewErrors } from "./errors.ts";

export class ReviewsService {
  static async create(
    clientPath: string,
    input: CreateReviewInput
  ): Promise<Result<void>> {
    const client = await ClientRepository.getByPath(clientPath);
    if (!client) {
      return Result.fail(
        ReviewErrors.ClientNotFound,
        `clientPath=${clientPath} not found`
      );
    }
    if (!client.isActive) {
      return Result.fail(
        ReviewErrors.ClientInactive,
        `client ${client.id} inactive`
      );
    }

    await ReviewRepository.insert({ clientId: client.id, ...input });
    return Result.ok();
  }

  static async listForClient(
    clientId: string,
    query: ListReviewsQuery
  ): Promise<Result<ReviewPageDto>> {
    const { total, rows } = await ReviewRepository.listPage(clientId, {
      search: query.q,
      page: query.page,
      perPage: query.perPage,
    });

    return Result.ok({
      items: rows.map(toReview),
      page: query.page,
      perPage: query.perPage,
      total,
      totalPages: Math.ceil(total / query.perPage),
    });
  }

  static async getByIdForClient(
    clientId: string,
    id: ReviewIdParam["id"]
  ): Promise<Result<ReviewDto>> {
    const row = await ReviewRepository.getById(clientId, id);
    if (!row) {
      return Result.fail(
        ReviewErrors.ReviewNotFound,
        `review ${id} not found for clientId=${clientId}`
      );
    }
    return Result.ok(toReview(row));
  }

  static async deleteByIdsForClient(
    clientId: string,
    ids: DeleteReviewsInput["ids"]
  ): Promise<Result<DeletedReviewsDto>> {
    const deleted = await ReviewRepository.deleteByIds(clientId, ids);
    return Result.ok({ deleted });
  }

  static async deleteAllForClient(
    clientId: string
  ): Promise<Result<DeletedReviewsDto>> {
    const deleted = await ReviewRepository.deleteAll(clientId);
    return Result.ok({ deleted });
  }
}
