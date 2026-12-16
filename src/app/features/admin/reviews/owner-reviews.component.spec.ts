import { ComponentFixture, TestBed } from '@angular/core/testing';
import { provideHttpClient } from '@angular/common/http';
import { provideRouter } from '@angular/router';
import { of, throwError } from 'rxjs';
import { OwnerReviewsComponent } from './owner-reviews.component';
import { ReviewService } from '../../../core/services/review.service';
import { AdminDataService } from '../../../core/services/admin-data.service';
import { OwnerRestaurant } from '../../../core/models/admin.model';
import { OwnerReview, PublicReview } from '../../../core/models/review.model';
import { createMockOwnerRestaurants } from '../../../core/testing/mock-restaurant.factory';

describe('OwnerReviewsComponent', () => {
  let fixture: ComponentFixture<OwnerReviewsComponent>;
  let component: OwnerReviewsComponent;
  let reviewServiceSpy: {
    getOwnerReviews: ReturnType<typeof vi.fn>;
    getPublicReviews: ReturnType<typeof vi.fn>;
    upsertOwnerReply: ReturnType<typeof vi.fn>;
    extractErrorMessage: ReturnType<typeof vi.fn>;
  };
  let adminDataSpy: {
    loadOwnerRestaurants: ReturnType<typeof vi.fn>;
    ownerRestaurants: ReturnType<typeof vi.fn>;
  };

  const mockRestaurants: OwnerRestaurant[] = createMockOwnerRestaurants();

  const mockOwnerReviews: OwnerReview[] = [
    {
      id: 1,
      restaurantId: 1,
      rating: 5,
      comment: 'Excellent dining experience!',
      status: 'Published',
      createdAt: '2026-12-14T14:21:05.1060774',
      updatedAt: null
    },
    {
      id: 2,
      restaurantId: 1,
      rating: 4,
      comment: 'Warm hospitality and serene atmosphere.',
      status: 'Published',
      createdAt: '2026-12-13T18:00:00Z',
      updatedAt: null
    },
    {
      id: 3,
      restaurantId: 1,
      rating: 2,
      comment: 'Delayed seating on a busy evening.',
      status: 'Hidden',
      createdAt: '2026-12-12T20:00:00Z',
      updatedAt: null
    }
  ];

  const mockPublicReviewsWithReply: PublicReview[] = [
    {
      id: 1,
      restaurantId: 1,
      rating: 5,
      comment: 'Excellent dining experience!',
      createdAt: '2026-12-14T14:21:05.1060774',
      ownerReply: {
        reply: 'Thank you for dining with us!',
        createdAt: '2026-12-15T10:00:00Z',
        updatedAt: null
      }
    }
  ];

  beforeEach(async () => {
    reviewServiceSpy = {
      getOwnerReviews: vi.fn().mockReturnValue(of(mockOwnerReviews)),
      getPublicReviews: vi.fn().mockReturnValue(of(mockPublicReviewsWithReply)),
      upsertOwnerReply: vi.fn().mockReturnValue(
        of({
          id: 501,
          reviewId: 2,
          ownerUserId: 99,
          reply: 'Thank you for sharing your feedback!',
          createdAt: '2026-12-16T10:00:00Z',
          updatedAt: null
        })
      ),
      extractErrorMessage: vi.fn((err: any, fallback: string) => err?.error?.message || fallback)
    };

    adminDataSpy = {
      loadOwnerRestaurants: vi.fn().mockReturnValue(of(mockRestaurants)),
      ownerRestaurants: vi.fn().mockReturnValue(mockRestaurants)
    };

    await TestBed.configureTestingModule({
      imports: [OwnerReviewsComponent],
      providers: [
        provideHttpClient(),
        provideRouter([]),
        { provide: ReviewService, useValue: reviewServiceSpy },
        { provide: AdminDataService, useValue: adminDataSpy }
      ]
    }).compileComponents();

    fixture = TestBed.createComponent(OwnerReviewsComponent);
    component = fixture.componentInstance;
    fixture.detectChanges();
  });

  it('1. should load owned restaurants and fetch owner reviews for the first owned restaurant', () => {
    expect(adminDataSpy.loadOwnerRestaurants).toHaveBeenCalled();
    expect(component.selectedRestaurantId()).toBe(1);
    expect(reviewServiceSpy.getOwnerReviews).toHaveBeenCalledWith(1);
    expect(component.reviews().length).toBe(3);

    const text = fixture.nativeElement.textContent || '';
    expect(text).toContain('Excellent dining experience!');
    expect(text).toContain('Delayed seating on a busy evening.');
    expect(text).toContain('Published');
    expect(text).toContain('Hidden');
    // Never expose ownerUserId
    expect(text).not.toContain('ownerUserId');
    expect(text).not.toContain('99');
  });

  it('2. should render empty state when owner restaurant has no reviews', () => {
    reviewServiceSpy.getOwnerReviews.mockReturnValue(of([]));
    reviewServiceSpy.getPublicReviews.mockReturnValue(of([]));

    component.loadReviews(1);
    fixture.detectChanges();

    expect(component.reviews()).toEqual([]);
    expect(fixture.nativeElement.querySelector('.owner-reviews-empty')).toBeTruthy();
    expect(fixture.nativeElement.textContent).toContain('No Guest Reviews Yet');
  });

  it('3. should display Reply / Edit Reply actions for Published reviews without moderation controls', () => {
    const cards: NodeListOf<HTMLElement> = fixture.nativeElement.querySelectorAll('.owner-review-card');
    expect(cards.length).toBe(3);

    // Card 1 is Published and has hydrated reply -> "Edit Reply"
    const card1Btn = cards[0].querySelector('.reply-action-btn');
    expect(card1Btn?.textContent?.trim()).toBe('Edit Reply');
    expect(cards[0].textContent).toContain('Thank you for dining with us!');

    // Card 2 is Published with no reply -> "Reply"
    const card2Btn = cards[1].querySelector('.reply-action-btn');
    expect(card2Btn?.textContent?.trim()).toBe('Reply');

    // No Hide / Publish buttons anywhere
    const allText = fixture.nativeElement.textContent || '';
    expect(allText).not.toContain('Hide Review');
    expect(allText).not.toContain('Publish Review');
  });

  it('4. should NOT show Reply action for Hidden reviews and reject opening reply modal for Hidden review', () => {
    const cards: NodeListOf<HTMLElement> = fixture.nativeElement.querySelectorAll('.owner-review-card');
    const hiddenCard = cards[2];

    expect(hiddenCard.querySelector('.reply-action-btn')).toBeNull();
    expect(hiddenCard.textContent).toContain('Replies are available only for Published reviews.');

    component.openReplyModal(mockOwnerReviews[2]); // Hidden review
    expect(component.replyingReview()).toBeNull();
  });

  it('5. should create a new reply for a Published review via ReviewService.upsertOwnerReply', () => {
    const unRepliedPublished = mockOwnerReviews[1]; // id: 2
    component.openReplyModal(unRepliedPublished);
    fixture.detectChanges();

    expect(component.isEditingExistingReply()).toBe(false);
    component.replyText.set('  Thank you for sharing your feedback!  ');
    component.submitReply();
    fixture.detectChanges();

    expect(reviewServiceSpy.upsertOwnerReply).toHaveBeenCalledWith(2, {
      reply: 'Thank you for sharing your feedback!'
    });
    expect(component.replyingReview()).toBeNull();
    expect(component.getReplyForReview(2)?.reply).toBe('Thank you for sharing your feedback!');
    expect(component.toastMessage()).toContain('published');
  });

  it('6. should prefill existing reply and update it via PUT /api/reviews/owner/{reviewId}/reply', () => {
    reviewServiceSpy.upsertOwnerReply.mockReturnValue(
      of({
        id: 500,
        reviewId: 1,
        ownerUserId: 99,
        reply: 'Updated gratitude from our chef team!',
        createdAt: '2026-12-15T10:00:00Z',
        updatedAt: '2026-12-16T11:00:00Z'
      })
    );

    const publishedWithReply = mockOwnerReviews[0]; // id: 1
    component.openReplyModal(publishedWithReply);
    fixture.detectChanges();

    expect(component.isEditingExistingReply()).toBe(true);
    expect(component.replyText()).toBe('Thank you for dining with us!');

    component.replyText.set('Updated gratitude from our chef team!');
    component.submitReply();
    fixture.detectChanges();

    expect(reviewServiceSpy.upsertOwnerReply).toHaveBeenCalledWith(1, {
      reply: 'Updated gratitude from our chef team!'
    });
    expect(component.getReplyForReview(1)?.reply).toBe('Updated gratitude from our chef team!');
    expect(component.getReplyForReview(1)?.updatedAt).toBe('2026-12-16T11:00:00Z');
    expect(component.toastMessage()).toContain('updated');
  });

  it('7. should validate empty/whitespace reply and prevent API submission', () => {
    component.openReplyModal(mockOwnerReviews[1]);
    component.replyText.set('    ');
    component.submitReply();
    fixture.detectChanges();

    expect(reviewServiceSpy.upsertOwnerReply).not.toHaveBeenCalled();
    expect(component.replyError()).toContain('enter a reply message');
  });

  it('8. should validate reply exceeding 1000 characters and show character counter', () => {
    component.openReplyModal(mockOwnerReviews[1]);
    const tooLong = 'a'.repeat(1001);
    component.replyText.set(tooLong);
    fixture.detectChanges();

    const counter = fixture.nativeElement.querySelector('.char-counter');
    expect(counter?.textContent?.trim()).toBe('1001/1000');
    expect(counter?.classList.contains('over-limit')).toBe(true);

    component.submitReply();
    fixture.detectChanges();

    expect(reviewServiceSpy.upsertOwnerReply).not.toHaveBeenCalled();
    expect(component.replyError()).toContain('cannot exceed 1000 characters');
  });

  it('9. should handle API errors gracefully on loadReviews and upsertOwnerReply, and enforce owned restaurant scope', () => {
    // 1. Load error + retry
    reviewServiceSpy.getOwnerReviews.mockReturnValue(
      throwError(() => ({ status: 403, error: { message: 'Forbidden restaurant access.' } }))
    );
    component.loadReviews(1);
    fixture.detectChanges();

    expect(component.isLoadingReviews()).toBe(false);
    expect(component.reviewsError()).toBe('Forbidden restaurant access.');
    expect(fixture.nativeElement.querySelector('app-error-alert')).toBeTruthy();

    // 2. Switching to unowned restaurant ID must be ignored
    reviewServiceSpy.getOwnerReviews.mockClear();
    component.onRestaurantChange(9999);
    expect(reviewServiceSpy.getOwnerReviews).not.toHaveBeenCalled();
    expect(component.selectedRestaurantId()).toBe(1);

    // 3. Recover reviews and test reply API failure
    reviewServiceSpy.getOwnerReviews.mockReturnValue(of(mockOwnerReviews));
    component.retryReviewsLoad();
    fixture.detectChanges();

    reviewServiceSpy.upsertOwnerReply.mockReturnValue(
      throwError(() => ({ status: 400, error: { message: 'Cannot reply to a non-published review.' } }))
    );
    component.openReplyModal(mockOwnerReviews[1]);
    component.replyText.set('Thank you!');
    component.submitReply();
    fixture.detectChanges();

    expect(component.isSavingReply()).toBe(false);
    expect(component.replyingReview()).toEqual(mockOwnerReviews[1]);
    expect(component.replyError()).toBe('Cannot reply to a non-published review.');
  });
});
