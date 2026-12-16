import { ApiResponse } from './cuisine.model';

/**
 * Request body for creating a verified customer review.
 * Endpoint: POST /api/reviews
 */
export interface CreateReviewRequest {
  bookingId: number;
  rating: number;
  comment: string;
}

/**
 * Response payload for POST /api/reviews.
 */
export type CreateReviewResponse = Record<string, unknown>;

/**
 * Nullable owner reply embedded inside a public review item.
 */
export interface ReviewOwnerReply {
  reply: string;
  createdAt: string;
  updatedAt: string | null;
}

/**
 * Public review record returned by:
 * GET /api/reviews/restaurant/{restaurantId}
 */
export interface PublicReview {
  id: number;
  restaurantId: number;
  customerName?: string | null;
  rating: number;
  comment: string;
  createdAt: string;
  ownerReply: ReviewOwnerReply | null;
}

/**
 * Confirmed restaurant review summary returned by:
 * GET /api/reviews/restaurant/{restaurantId}/summary
 */
export interface RestaurantReviewSummary {
  restaurantId: number;
  averageRating: number;
  totalReviews: number;
  fiveStarCount: number;
  fourStarCount: number;
  threeStarCount: number;
  twoStarCount: number;
  oneStarCount: number;
}

/**
 * Confirmed owner review record returned by:
 * GET /api/reviews/owner/restaurant/{restaurantId}
 *
 * Note: This endpoint currently does NOT return ownerReply.
 */
export interface OwnerReview {
  id: number;
  restaurantId: number;
  rating: number;
  comment: string;
  status: string;
  createdAt: string;
  updatedAt: string | null;
}

/**
 * Request body for creating or updating an owner reply.
 * Endpoint: PUT /api/reviews/owner/{reviewId}/reply
 */
export interface UpsertOwnerReplyRequest {
  reply: string;
}

/**
 * Response payload returned by:
 * PUT /api/reviews/owner/{reviewId}/reply
 */
export interface OwnerReplyResponse {
  id: number;
  reviewId: number;
  ownerUserId: number;
  reply: string;
  createdAt: string;
  updatedAt: string | null;
}

export type CreateReviewApiResponse = ApiResponse<CreateReviewResponse>;
export type PublicReviewsApiResponse = ApiResponse<PublicReview[]>;
export type ReviewSummaryApiResponse = ApiResponse<RestaurantReviewSummary>;
export type OwnerReviewsApiResponse = ApiResponse<OwnerReview[]>;
export type OwnerReplyApiResponse = ApiResponse<OwnerReplyResponse>;

/**
 * Unwraps standard ASP.NET Core ApiResponse<T> envelopes or returns bare payloads as-is.
 */
export function unwrapReviewResponse<T>(res: ApiResponse<T> | T): T {
  if (res && typeof res === 'object' && 'data' in res && (res as ApiResponse<T>).data !== undefined) {
    return (res as ApiResponse<T>).data;
  }
  return res as T;
}

/**
 * Normalizes a nullable ownerReply object, preserving nullability of ownerReply and updatedAt.
 */
export function normalizeOwnerReply(
  raw: Partial<ReviewOwnerReply> | null | undefined
): ReviewOwnerReply | null {
  if (!raw || typeof raw !== 'object' || typeof raw.reply !== 'string') {
    return null;
  }

  return {
    reply: raw.reply,
    createdAt: typeof raw.createdAt === 'string' ? raw.createdAt : '',
    updatedAt: typeof raw.updatedAt === 'string' ? raw.updatedAt : null
  };
}
