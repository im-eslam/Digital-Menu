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
