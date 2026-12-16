import { Component, DestroyRef, computed, inject, OnInit, signal } from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { catchError, forkJoin, of } from 'rxjs';
import { LoadingSpinnerComponent } from '../../../shared/components/loading-spinner/loading-spinner.component';
import { ErrorAlertComponent } from '../../../shared/components/error-alert/error-alert.component';
import { EmptyStateComponent } from '../../../shared/components/empty-state/empty-state.component';
import { AdminDataService } from '../../../core/services/admin-data.service';
import { ReviewService } from '../../../core/services/review.service';
import { OwnerRestaurant } from '../../../core/models/admin.model';
import { OwnerReview, PublicReview, ReviewOwnerReply } from '../../../core/models/review.model';

@Component({
  selector: 'app-owner-reviews',
  standalone: true,
  imports: [
    CommonModule,
    FormsModule,
    LoadingSpinnerComponent,
    ErrorAlertComponent,
    EmptyStateComponent
  ],
  templateUrl: './owner-reviews.component.html',
  styleUrl: './owner-reviews.component.scss'
})
export class OwnerReviewsComponent implements OnInit {
  private readonly destroyRef = inject(DestroyRef);
  private readonly reviewService = inject(ReviewService);
  readonly adminData = inject(AdminDataService);

  readonly maxReplyLength = 1000;

  // Owned restaurants list & active selection (derived exclusively from authenticated owner's portfolio)
  readonly restaurants = signal<OwnerRestaurant[]>([]);
  readonly selectedRestaurantId = signal<number | null>(null);
  readonly isLoadingRestaurants = signal<boolean>(true);
  readonly restaurantsError = signal<string | null>(null);

  // Reviews & replies state
  readonly reviews = signal<OwnerReview[]>([]);
  readonly repliesByReviewId = signal<Record<number, ReviewOwnerReply>>({});
  readonly isLoadingReviews = signal<boolean>(true);
  readonly reviewsError = signal<string | null>(null);

  // Status filter ('all' | 'published' | 'hidden')
  readonly statusFilter = signal<string>('all');

  // Toast feedback
  readonly toastMessage = signal<string | null>(null);

  // Reply modal state
  readonly replyingReview = signal<OwnerReview | null>(null);
  readonly replyText = signal<string>('');
  readonly isSavingReply = signal<boolean>(false);
  readonly replyError = signal<string | null>(null);

  // Active owned restaurant
  readonly activeRestaurant = computed<OwnerRestaurant | null>(() => {
    const id = this.selectedRestaurantId();
    if (!id) return null;
    return this.restaurants().find(r => Number(r.id) === id) ?? null;
  });

  // Distinct statuses present in loaded reviews + summary counts
  readonly totalReviewsCount = computed(() => this.reviews().length);
  readonly publishedCount = computed(() =>
    this.reviews().filter(r => this.isPublishedReview(r)).length
  );
  readonly repliedCount = computed(() => {
    const map = this.repliesByReviewId();
    return this.reviews().filter(r => Boolean(map[r.id])).length;
  });

  readonly filteredReviews = computed<OwnerReview[]>(() => {
    const filter = this.statusFilter().toLowerCase();
    const list = this.reviews();
    if (filter === 'all') {
      return list;
    }
    return list.filter(r => (r.status || '').trim().toLowerCase() === filter);
  });

  readonly isEditingExistingReply = computed<boolean>(() => {
    const target = this.replyingReview();
    if (!target) return false;
    return Boolean(this.repliesByReviewId()[target.id]);
  });

  ngOnInit(): void {
    this.loadOwnedRestaurants();
  }

  loadOwnedRestaurants(): void {
    this.isLoadingRestaurants.set(true);
    this.restaurantsError.set(null);

    this.adminData
      .loadOwnerRestaurants()
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: (data) => {
          const owned = Array.isArray(data) ? data : [];
          this.restaurants.set(owned);
          this.isLoadingRestaurants.set(false);

          if (owned.length > 0) {
            const currentId = this.selectedRestaurantId();
            const match = owned.find(r => Number(r.id) === currentId);
            const targetId = match ? Number(match.id) : Number(owned[0].id);
            this.selectedRestaurantId.set(targetId);
            this.loadReviews(targetId);
          } else {
            this.reviews.set([]);
            this.repliesByReviewId.set({});
            this.isLoadingReviews.set(false);
          }
        },
        error: (err) => {
          this.isLoadingRestaurants.set(false);
          this.isLoadingReviews.set(false);
          this.restaurantsError.set(
            this.reviewService.extractErrorMessage(err, 'Failed to load your restaurants. Please try again.')
          );
        }
      });
  }

  onRestaurantChange(restaurantIdVal: string | number): void {
    const numId = Number(restaurantIdVal);
    // Strict ownership guard: allow switching only to an owned restaurant ID
    const ownedMatch = this.restaurants().some(r => Number(r.id) === numId);
    if (!ownedMatch) {
      return;
    }

    this.selectedRestaurantId.set(numId);
    this.statusFilter.set('all');
    this.loadReviews(numId);
  }

  loadReviews(restaurantId: number): void {
    // Verify restaurant belongs to the authenticated owner's portfolio
    const ownedMatch = this.restaurants().some(r => Number(r.id) === restaurantId);
    if (!ownedMatch) {
      return;
    }

    this.isLoadingReviews.set(true);
    this.reviewsError.set(null);

    forkJoin({
      ownerReviews: this.reviewService.getOwnerReviews(restaurantId),
      publicReviews: this.reviewService
        .getPublicReviews(restaurantId)
        .pipe(catchError(() => of([] as PublicReview[])))
    })
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: ({ ownerReviews, publicReviews }) => {
          const list = Array.isArray(ownerReviews) ? ownerReviews : [];
          this.reviews.set(list);

          const replyMap: Record<number, ReviewOwnerReply> = {};
          for (const pub of publicReviews) {
            if (pub && pub.ownerReply) {
              replyMap[pub.id] = pub.ownerReply;
            }
          }
          this.repliesByReviewId.set(replyMap);
          this.isLoadingReviews.set(false);
        },
        error: (err) => {
          this.isLoadingReviews.set(false);
          this.reviews.set([]);
          this.reviewsError.set(
            this.reviewService.extractErrorMessage(err, 'Unable to load guest reviews right now. Please try again.')
          );
        }
      });
  }

  retryReviewsLoad(): void {
    const id = this.selectedRestaurantId();
    if (id) {
      this.loadReviews(id);
    }
  }

  isPublishedReview(review: OwnerReview): boolean {
    return (review.status || '').trim().toLowerCase() === 'published';
  }

  getReplyForReview(reviewId: number): ReviewOwnerReply | null {
    return this.repliesByReviewId()[reviewId] ?? null;
  }

  openReplyModal(review: OwnerReview): void {
    if (!this.isPublishedReview(review)) {
      return;
    }
    const existing = this.getReplyForReview(review.id);
    this.replyingReview.set(review);
    this.replyText.set(existing?.reply ?? '');
    this.replyError.set(null);
    this.isSavingReply.set(false);
  }

  closeReplyModal(): void {
    if (this.isSavingReply()) {
      return;
    }
    this.replyingReview.set(null);
    this.replyText.set('');
    this.replyError.set(null);
  }

  submitReply(): void {
    if (this.isSavingReply()) {
      return;
    }

    const target = this.replyingReview();
    if (!target || !this.isPublishedReview(target)) {
      return;
    }

    this.replyError.set(null);
    const trimmed = this.replyText().trim();

    if (!trimmed) {
      this.replyError.set('Please enter a reply message before submitting.');
      return;
    }

    if (trimmed.length > this.maxReplyLength) {
      this.replyError.set(`Reply cannot exceed ${this.maxReplyLength} characters.`);
      return;
    }

    const wasEdit = Boolean(this.getReplyForReview(target.id));
    this.isSavingReply.set(true);

    this.reviewService
      .upsertOwnerReply(target.id, { reply: trimmed })
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: (savedReply) => {
          this.isSavingReply.set(false);
          const nextMap = { ...this.repliesByReviewId() };
          nextMap[target.id] = {
            reply: savedReply.reply,
            createdAt: savedReply.createdAt,
            updatedAt: savedReply.updatedAt
          };
          this.repliesByReviewId.set(nextMap);
          this.replyingReview.set(null);
          this.replyText.set('');
          this.replyError.set(null);
          this.showToast(wasEdit ? 'Your reply has been updated.' : 'Your reply has been published.');
        },
        error: (err) => {
          this.isSavingReply.set(false);
          this.replyError.set(
            this.reviewService.extractErrorMessage(err, 'Unable to save reply right now. Please try again.')
          );
        }
      });
  }

  getStarArray(rating: number): boolean[] {
    const filled = Math.max(0, Math.min(5, Math.round(Number(rating) || 0)));
    return [1, 2, 3, 4, 5].map(star => star <= filled);
  }

  formatDate(rawDate: string | null | undefined): string {
    if (!rawDate) return '';
    const parsed = new Date(rawDate);
    if (Number.isNaN(parsed.getTime())) {
      return rawDate;
    }
    return parsed.toLocaleDateString('en-IN', {
      day: 'numeric',
      month: 'short',
      year: 'numeric'
    });
  }

  getStatusBadgeClass(status: string): string {
    const normalized = (status || '').trim().toLowerCase();
    if (normalized === 'published') return 'status-published';
    if (normalized === 'hidden') return 'status-hidden';
    return 'status-neutral';
  }

  private showToast(msg: string): void {
    this.toastMessage.set(msg);
    setTimeout(() => {
      if (this.toastMessage() === msg) {
        this.toastMessage.set(null);
      }
    }, 3500);
  }
}
