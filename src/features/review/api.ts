import { apiRequest } from "@/lib/api";

export interface ReviewPayload {
  message: string;
  name: string;
  contact: string;
  website: string;
}

export function submitReview(
  payload: ReviewPayload
): Promise<{ id: number | null }> {
  return apiRequest("POST", "/api/reviews", payload);
}
