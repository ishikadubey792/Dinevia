import { Injectable, inject } from '@angular/core';
import { HttpClient, HttpErrorResponse } from '@angular/common/http';
import { Observable, defer, throwError } from 'rxjs';
import { catchError, map } from 'rxjs/operators';
import { environment } from '../../../environments/environment';
import { ApiResponse } from '../models/cuisine.model';
import {
  CreateReviewRequest,
  CreateReviewResponse,
  OwnerReplyResponse,
  OwnerReview,
  PublicReview,
  RestaurantReviewSummary,
  UpsertOwnerReplyRequest,
  normalizeOwnerReply,
  unwrapReviewResponse
} from '../models/review.model';

@Injectable({
  providedIn: 'root'
})
export class ReviewService {
  private readonly http = inject(HttpClient);
  private readonly baseUrl = `${environment.apiUrl}/reviews`;

  /**
   * Create a verified review for a booking.
   * POST /api/reviews
   * Customer JWT is attached automatically by ownerAuthInterceptor.
   */
  createReview(payload: CreateReviewRequest): Observable<CreateReviewResponse> {
    return defer(() => {
      const bookingId = Math.trunc(Number(payload?.bookingId));
      if (!Number.isFinite(bookingId) || bookingId <= 0) {
        return throwError(() => new Error('Booking ID must be a positive integer.'));
      }

      const rating = Number(payload?.rating);
      if (!Number.isInteger(rating) || rating < 1 || rating > 5) {
        return throwError(() => new Error('Rating must be an integer between 1 and 5.'));
      }

      const comment = typeof payload?.comment === 'string' ? payload.comment.trim() : '';
      if (!comment) {
        return throwError(() => new Error('Review comment is required.'));
      }

      const body: CreateReviewRequest = {
        bookingId,
        rating,
        comment
      };

      return this.http
        .post<ApiResponse<CreateReviewResponse> | CreateReviewResponse>(this.baseUrl, body)
        .pipe(
          map(res => unwrapReviewResponse(res) ?? {}),
          catchError(err => throwError(() => err))
        );
    });
  }

  /**
   * Fetch public reviews for a restaurant.
   * GET /api/reviews/restaurant/{restaurantId}
   */
  getPublicReviews(restaurantId: number): Observable<PublicReview[]> {
    return defer(() => {
      const cleanId = this.parsePositiveId(restaurantId, 'Restaurant ID');
      if (cleanId === null) {
        return throwError(() => new Error(`Invalid restaurant ID: ${restaurantId}. Must be a positive integer.`));
      }

      return this.http
        .get<ApiResponse<PublicReview[]> | PublicReview[]>(`${this.baseUrl}/restaurant/${cleanId}`)
        .pipe(
          map(res => {
            const unwrapped = unwrapReviewResponse(res);
            if (!Array.isArray(unwrapped)) {
              return [];
            }
            return unwrapped.map(item => this.normalizePublicReview(item));
          }),
          catchError(err => throwError(() => err))
        );
    });
  }

  /**
   * Fetch public review summary for a restaurant.
   * GET /api/reviews/restaurant/{restaurantId}/summary
   */
  getReviewSummary(restaurantId: number): Observable<RestaurantReviewSummary> {
    return defer(() => {
      const cleanId = this.parsePositiveId(restaurantId, 'Restaurant ID');
      if (cleanId === null) {
        return throwError(() => new Error(`Invalid restaurant ID: ${restaurantId}. Must be a positive integer.`));
      }

      return this.http
        .get<ApiResponse<RestaurantReviewSummary> | RestaurantReviewSummary>(
          `${this.baseUrl}/restaurant/${cleanId}/summary`
        )
        .pipe(
          map(res => this.normalizeReviewSummary(unwrapReviewResponse(res), cleanId)),
          catchError(err => throwError(() => err))
        );
    });
  }

  /**
   * Fetch all reviews (including Status) for an authenticated owner's restaurant.
   * GET /api/reviews/owner/restaurant/{restaurantId}
   * RestaurantOwner JWT is attached automatically by ownerAuthInterceptor.
   */
  getOwnerReviews(restaurantId: number): Observable<OwnerReview[]> {
    return defer(() => {
      const cleanId = this.parsePositiveId(restaurantId, 'Restaurant ID');
      if (cleanId === null) {
        return throwError(() => new Error(`Invalid restaurant ID: ${restaurantId}. Must be a positive integer.`));
      }

      return this.http
        .get<ApiResponse<OwnerReview[]> | OwnerReview[]>(
          `${this.baseUrl}/owner/restaurant/${cleanId}`
        )
        .pipe(
          map(res => {
            const unwrapped = unwrapReviewResponse(res);
            if (!Array.isArray(unwrapped)) {
              return [];
            }
            return unwrapped.map(item => this.normalizeOwnerReview(item));
          }),
          catchError(err => throwError(() => err))
        );
    });
  }

  /**
   * Create or update an owner reply for a specific review.
   * PUT /api/reviews/owner/{reviewId}/reply
   * RestaurantOwner JWT is attached automatically by ownerAuthInterceptor.
   */
  upsertOwnerReply(
    reviewId: number,
    payload: UpsertOwnerReplyRequest
  ): Observable<OwnerReplyResponse> {
    return defer(() => {
      const cleanReviewId = this.parsePositiveId(reviewId, 'Review ID');
      if (cleanReviewId === null) {
        return throwError(() => new Error(`Invalid review ID: ${reviewId}. Must be a positive integer.`));
      }

      const reply = typeof payload?.reply === 'string' ? payload.reply.trim() : '';
      if (!reply) {
        return throwError(() => new Error('Reply text is required.'));
      }

      const body: UpsertOwnerReplyRequest = { reply };

      return this.http
        .put<ApiResponse<OwnerReplyResponse> | OwnerReplyResponse>(
          `${this.baseUrl}/owner/${cleanReviewId}/reply`,
          body
        )
        .pipe(
          map(res => {
            const data = unwrapReviewResponse(res);
            return {
              ...data,
              updatedAt: typeof data?.updatedAt === 'string' ? data.updatedAt : null
            };
          }),
          catchError(err => throwError(() => err))
        );
    });
  }

  /**
   * Extracts a user-friendly error message from an HTTP or validation error.
   */
  extractErrorMessage(err: unknown, fallback = 'Unable to process review request right now.'): string {
    if (err instanceof HttpErrorResponse) {
      if (err.status === 0) {
        return 'Unable to reach the server. Please check your connection and try again.';
      }
      if (err.error && typeof err.error === 'object' && 'message' in err.error && typeof err.error.message === 'string') {
        return err.error.message;
      }
      if (typeof err.error === 'string' && err.error.trim().length > 0) {
        return err.error.trim();
      }
    } else if (err instanceof Error && err.message.trim().length > 0) {
      return err.message.trim();
    }
    return fallback;
  }

  private normalizePublicReview(item: PublicReview): PublicReview {
    const trimmedCustomerName =
      typeof item.customerName === 'string' ? item.customerName.trim() : '';

    return {
      id: item.id,
      restaurantId: item.restaurantId,
      customerName: trimmedCustomerName.length > 0 ? trimmedCustomerName : null,
      rating: item.rating,
      comment: item.comment,
      createdAt: item.createdAt,
      ownerReply: normalizeOwnerReply(item.ownerReply)
    };
  }

  private normalizeOwnerReview(item: OwnerReview): OwnerReview {
    return {
      id: item.id,
      restaurantId: item.restaurantId,
      rating: item.rating,
      comment: item.comment,
      status: typeof item.status === 'string' ? item.status : '',
      createdAt: item.createdAt,
      updatedAt: typeof item.updatedAt === 'string' ? item.updatedAt : null
    };
  }

  private normalizeReviewSummary(
    raw: Partial<RestaurantReviewSummary> | null | undefined,
    fallbackRestaurantId: number
  ): RestaurantReviewSummary {
    const toNumber = (val: unknown): number => {
      const num = Number(val);
      return Number.isFinite(num) ? num : 0;
    };

    return {
      restaurantId: toNumber(raw?.restaurantId) || fallbackRestaurantId,
      averageRating: toNumber(raw?.averageRating),
      totalReviews: toNumber(raw?.totalReviews),
      fiveStarCount: toNumber(raw?.fiveStarCount),
      fourStarCount: toNumber(raw?.fourStarCount),
      threeStarCount: toNumber(raw?.threeStarCount),
      twoStarCount: toNumber(raw?.twoStarCount),
      oneStarCount: toNumber(raw?.oneStarCount)
    };
  }

  private parsePositiveId(value: number, _label: string): number | null {
    const clean = Math.trunc(Number(value));
    if (!Number.isFinite(clean) || clean <= 0) {
      return null;
    }
    return clean;
  }
}
