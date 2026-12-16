import { TestBed } from '@angular/core/testing';
import { HttpErrorResponse, provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { ReviewService } from './review.service';
import { environment } from '../../../environments/environment';
import {
  OwnerReplyResponse,
  OwnerReview,
  PublicReview,
  RestaurantReviewSummary
} from '../models/review.model';

describe('ReviewService', () => {
  let service: ReviewService;
  let httpMock: HttpTestingController;
  const apiUrl = environment.apiUrl;

  beforeEach(() => {
    TestBed.configureTestingModule({
      providers: [
        ReviewService,
        provideHttpClient(),
        provideHttpClientTesting()
      ]
    });

    service = TestBed.inject(ReviewService);
    httpMock = TestBed.inject(HttpTestingController);
  });

  afterEach(() => {
    httpMock.verify();
  });

  it('should be created', () => {
    expect(service).toBeTruthy();
  });

  // --------------------------------------------------------------------------
  // 1. Create Review (POST /api/reviews)
  // --------------------------------------------------------------------------
  describe('createReview', () => {
    it('should POST trimmed review payload to /api/reviews and unwrap ApiResponse', () => {
      let result: Record<string, unknown> | undefined;

      service
        .createReview({
          bookingId: 5172,
          rating: 5,
          comment: '  Excellent dining experience!  '
        })
        .subscribe(res => {
          result = res;
        });

      const req = httpMock.expectOne(`${apiUrl}/reviews`);
      expect(req.request.method).toBe('POST');
      expect(req.request.body).toEqual({
        bookingId: 5172,
        rating: 5,
        comment: 'Excellent dining experience!'
      });

      req.flush({
        statusCode: 201,
        message: 'Review submitted successfully.',
        data: { id: 901, bookingId: 5172, rating: 5 }
      });

      expect(result).toEqual({ id: 901, bookingId: 5172, rating: 5 });
    });

    it('should reject invalid bookingId, rating, or empty comment before issuing HTTP call', () => {
      let bookingErr: unknown;
      service.createReview({ bookingId: 0, rating: 5, comment: 'Great' }).subscribe({
        next: () => expect.unreachable('Should fail on bookingId = 0'),
        error: err => (bookingErr = err)
      });
      expect(bookingErr).toBeInstanceOf(Error);

      let ratingErr: unknown;
      service.createReview({ bookingId: 5172, rating: 6, comment: 'Great' }).subscribe({
        next: () => expect.unreachable('Should fail on rating > 5'),
        error: err => (ratingErr = err)
      });
      expect(ratingErr).toBeInstanceOf(Error);

      let commentErr: unknown;
      service.createReview({ bookingId: 5172, rating: 4, comment: '   ' }).subscribe({
        next: () => expect.unreachable('Should fail on blank comment'),
        error: err => (commentErr = err)
      });
      expect(commentErr).toBeInstanceOf(Error);

      httpMock.expectNone(`${apiUrl}/reviews`);
    });

    it('should propagate HttpErrorResponse on backend failure', () => {
      let receivedErr: HttpErrorResponse | undefined;

      service
        .createReview({
          bookingId: 5172,
          rating: 5,
          comment: 'Excellent dining experience!'
        })
        .subscribe({
          next: () => expect.unreachable('Should fail with 409'),
          error: err => (receivedErr = err)
        });

      const req = httpMock.expectOne(`${apiUrl}/reviews`);
      req.flush(
        { statusCode: 409, message: 'A review already exists for this booking.' },
        { status: 409, statusText: 'Conflict' }
      );

      expect(receivedErr?.status).toBe(409);
      expect(service.extractErrorMessage(receivedErr)).toBe('A review already exists for this booking.');
    });
  });

  // --------------------------------------------------------------------------
  // 2. Get Public Reviews (GET /api/reviews/restaurant/{restaurantId})
  // --------------------------------------------------------------------------
  describe('getPublicReviews', () => {
    it('should GET public reviews, preserve customerName, and handle nullable ownerReply and updatedAt', () => {
      const apiReviews: PublicReview[] = [
        {
          id: 1,
          restaurantId: 15,
          customerName: '  Ishika  ',
          rating: 5,
          comment: 'Exquisite saffron risotto.',
          createdAt: '2026-12-10T18:30:00Z',
          ownerReply: {
            reply: 'Thank you for dining with us!',
            createdAt: '2026-12-11T09:00:00Z',
            updatedAt: null
          }
        },
        {
          id: 2,
          restaurantId: 15,
          customerName: null,
          rating: 4,
          comment: 'Warm hospitality and serene ambiance.',
          createdAt: '2026-12-12T20:15:00Z',
          ownerReply: null
        },
        {
          id: 3,
          restaurantId: 15,
          customerName: '   ',
          rating: 5,
          comment: 'Wonderful service.',
          createdAt: '2026-12-13T20:15:00Z',
          ownerReply: null
        }
      ];

      let result: PublicReview[] = [];
      service.getPublicReviews(15).subscribe(res => (result = res));

      const req = httpMock.expectOne(`${apiUrl}/reviews/restaurant/15`);
      expect(req.request.method).toBe('GET');

      req.flush({
        statusCode: 200,
        message: 'Public reviews fetched successfully.',
        data: apiReviews
      });

      expect(result.length).toBe(3);
      expect(result[0].customerName).toBe('Ishika');
      expect(result[0].ownerReply?.reply).toBe('Thank you for dining with us!');
      expect(result[0].ownerReply?.updatedAt).toBeNull();
      expect(result[1].customerName).toBeNull();
      expect(result[1].ownerReply).toBeNull();
      expect(result[2].customerName).toBeNull();
    });

    it('should return empty array if backend data is empty or non-array', () => {
      let result: PublicReview[] = [];
      service.getPublicReviews(15).subscribe(res => (result = res));

      const req = httpMock.expectOne(`${apiUrl}/reviews/restaurant/15`);
      req.flush({ statusCode: 200, message: 'OK', data: null });

      expect(result).toEqual([]);
    });

    it('should reject invalid restaurantId without issuing HTTP call', () => {
      let receivedErr: unknown;
      service.getPublicReviews(-3).subscribe({
        next: () => expect.unreachable('Should reject negative restaurantId'),
        error: err => (receivedErr = err)
      });

      expect(receivedErr).toBeInstanceOf(Error);
      httpMock.expectNone(`${apiUrl}/reviews/restaurant/-3`);
    });
  });

  // --------------------------------------------------------------------------
  // 3. Get Review Summary (GET /api/reviews/restaurant/{restaurantId}/summary)
  // --------------------------------------------------------------------------
  describe('getReviewSummary', () => {
    it('should GET review summary and unwrap confirmed RestaurantReviewSummary fields', () => {
      const backendSummaryPayload: RestaurantReviewSummary = {
        restaurantId: 15,
        averageRating: 4.5,
        totalReviews: 10,
        fiveStarCount: 6,
        fourStarCount: 3,
        threeStarCount: 1,
        twoStarCount: 0,
        oneStarCount: 0
      };
      let result: RestaurantReviewSummary | undefined;

      service.getReviewSummary(15).subscribe(res => (result = res));

      const req = httpMock.expectOne(`${apiUrl}/reviews/restaurant/15/summary`);
      expect(req.request.method).toBe('GET');

      req.flush({
        statusCode: 200,
        message: 'Summary fetched.',
        data: backendSummaryPayload
      });

      expect(result).toEqual(backendSummaryPayload);
    });

    it('should reject invalid restaurantId for summary', () => {
      let receivedErr: unknown;
      service.getReviewSummary(0).subscribe({
        next: () => expect.unreachable('Should reject restaurantId = 0'),
        error: err => (receivedErr = err)
      });

      expect(receivedErr).toBeInstanceOf(Error);
      httpMock.expectNone(`${apiUrl}/reviews/restaurant/0/summary`);
    });
  });

  // --------------------------------------------------------------------------
  // 4. Get Owner Reviews (GET /api/reviews/owner/restaurant/{restaurantId})
  // --------------------------------------------------------------------------
  describe('getOwnerReviews', () => {
    it('should GET owner reviews including status and nullable updatedAt (without ownerReply)', () => {
      const ownerReviews: OwnerReview[] = [
        {
          id: 10,
          restaurantId: 15,
          rating: 5,
          comment: 'Unforgettable tasting menu.',
          status: 'Published',
          createdAt: '2026-12-10T19:00:00Z',
          updatedAt: '2026-12-11T11:30:00Z'
        },
        {
          id: 11,
          restaurantId: 15,
          rating: 2,
          comment: 'Long wait time despite reservation.',
          status: 'Hidden',
          createdAt: '2026-12-12T21:00:00Z',
          updatedAt: null
        }
      ];

      let result: OwnerReview[] = [];
      service.getOwnerReviews(15).subscribe(res => (result = res));

      const req = httpMock.expectOne(`${apiUrl}/reviews/owner/restaurant/15`);
      expect(req.request.method).toBe('GET');

      req.flush({
        statusCode: 200,
        message: 'Owner reviews fetched successfully.',
        data: ownerReviews
      });

      expect(result.length).toBe(2);
      expect(result[0].status).toBe('Published');
      expect(result[0].updatedAt).toBe('2026-12-11T11:30:00Z');
      expect('ownerReply' in result[0]).toBe(false);
      expect(result[1].status).toBe('Hidden');
      expect(result[1].updatedAt).toBeNull();
    });

    it('should propagate 403 Forbidden when owner does not own the restaurant', () => {
      let receivedErr: HttpErrorResponse | undefined;
      service.getOwnerReviews(99).subscribe({
        next: () => expect.unreachable('Should fail with 403'),
        error: err => (receivedErr = err)
      });

      const req = httpMock.expectOne(`${apiUrl}/reviews/owner/restaurant/99`);
      req.flush(
        { statusCode: 403, message: 'You do not own this restaurant.' },
        { status: 403, statusText: 'Forbidden' }
      );

      expect(receivedErr?.status).toBe(403);
      expect(service.extractErrorMessage(receivedErr)).toBe('You do not own this restaurant.');
    });
  });

  // --------------------------------------------------------------------------
  // 5. Create or Update Owner Reply (PUT /api/reviews/owner/{reviewId}/reply)
  // --------------------------------------------------------------------------
  describe('upsertOwnerReply', () => {
    it('should PUT trimmed reply to /api/reviews/owner/{reviewId}/reply and unwrap response', () => {
      const apiReply: OwnerReplyResponse = {
        id: 301,
        reviewId: 10,
        ownerUserId: 44,
        reply: 'Thank you for sharing your feedback!',
        createdAt: '2026-12-15T12:00:00Z',
        updatedAt: null
      };

      let result: OwnerReplyResponse | undefined;
      service
        .upsertOwnerReply(10, { reply: '  Thank you for sharing your feedback!  ' })
        .subscribe(res => (result = res));

      const req = httpMock.expectOne(`${apiUrl}/reviews/owner/10/reply`);
      expect(req.request.method).toBe('PUT');
      expect(req.request.body).toEqual({
        reply: 'Thank you for sharing your feedback!'
      });

      req.flush({
        statusCode: 200,
        message: 'Reply saved successfully.',
        data: apiReply
      });

      expect(result).toEqual(apiReply);
      expect(result?.updatedAt).toBeNull();
    });

    it('should reject invalid reviewId or empty reply before issuing HTTP call', () => {
      let idErr: unknown;
      service.upsertOwnerReply(0, { reply: 'Thanks!' }).subscribe({
        next: () => expect.unreachable('Should fail on reviewId = 0'),
        error: err => (idErr = err)
      });
      expect(idErr).toBeInstanceOf(Error);

      let replyErr: unknown;
      service.upsertOwnerReply(10, { reply: '   ' }).subscribe({
        next: () => expect.unreachable('Should fail on empty reply'),
        error: err => (replyErr = err)
      });
      expect(replyErr).toBeInstanceOf(Error);

      httpMock.expectNone(`${apiUrl}/reviews/owner/0/reply`);
      httpMock.expectNone(`${apiUrl}/reviews/owner/10/reply`);
    });

    it('should extract network error message on status 0', () => {
      let receivedErr: HttpErrorResponse | undefined;
      service.upsertOwnerReply(10, { reply: 'Thanks!' }).subscribe({
        next: () => expect.unreachable('Should fail with network error'),
        error: err => (receivedErr = err)
      });

      const req = httpMock.expectOne(`${apiUrl}/reviews/owner/10/reply`);
      req.error(new ProgressEvent('error'));

      expect(receivedErr?.status).toBe(0);
      expect(service.extractErrorMessage(receivedErr)).toContain('Unable to reach the server');
    });
  });
});
