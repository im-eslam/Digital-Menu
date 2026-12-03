export interface ReviewCreatedResponse {
  readonly id: number | null;
}

export interface ReviewItem {
  readonly id: number;
  readonly name: string;
  readonly contact: string;
  readonly message: string;
  readonly createdAt: string;
}

export interface ReviewListResponse {
  readonly items: readonly ReviewItem[];
  readonly page: number;
  readonly perPage: number;
  readonly total: number;
  readonly totalPages: number;
}
