import { Component, DestroyRef, OnInit, inject, signal, computed } from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { Router, RouterLink } from '@angular/router';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { NavbarComponent } from '../../shared/components/navbar/navbar.component';
import { FooterComponent } from '../../shared/components/footer/footer.component';
import { LoadingSpinnerComponent } from '../../shared/components/loading-spinner/loading-spinner.component';
import { ErrorAlertComponent } from '../../shared/components/error-alert/error-alert.component';
import { EmptyStateComponent } from '../../shared/components/empty-state/empty-state.component';
import { StatusBadgeComponent } from '../../shared/components/status-badge/status-badge.component';
import { ScrollRevealDirective } from '../../shared/directives/scroll-reveal.directive';
import { BookingService } from '../../core/services/booking.service';
import { PaymentService } from '../../core/services/payment.service';
import { AuthService } from '../../core/services/auth.service';
import { ReviewService } from '../../core/services/review.service';
import {
  BookingDetails,
  UpdateBookingRequest,
  getTodayDateString,
  normalizeToTimeInput,
  compareTimes,
  formatBookingDateParam,
  formatTimeSpanParam,
  formatDisplayTime
} from '../../core/models/booking.model';

@Component({
  selector: 'app-bookings',
  standalone: true,
  imports: [
    CommonModule,
    FormsModule,
    RouterLink,
    NavbarComponent,
    FooterComponent,
    LoadingSpinnerComponent,
    ErrorAlertComponent,
    EmptyStateComponent,
    StatusBadgeComponent,
    ScrollRevealDirective
  ],
  templateUrl: './bookings.component.html',
  styleUrl: './bookings.component.scss'
})
export class BookingsComponent implements OnInit {
  private readonly destroyRef = inject(DestroyRef);
  private readonly bookingService = inject(BookingService);
  private readonly paymentService = inject(PaymentService);
  private readonly authService = inject(AuthService);
  private readonly reviewService = inject(ReviewService);
  private readonly router = inject(Router);

  readonly allBookings = signal<BookingDetails[]>([]);
  readonly isLoading = signal<boolean>(true);
  readonly errorMessage = signal<string | null>(null);
  readonly activeTab = signal<'all' | 'upcoming' | 'completed' | 'cancelled'>('all');
  readonly isProcessingPaymentForId = signal<number | null>(null);

  // Selected booking for Details Modal
  readonly selectedBooking = signal<BookingDetails | null>(null);

  // Booking targeted for cancellation
  readonly bookingToCancel = signal<BookingDetails | null>(null);
  readonly cancelReason = signal<string>('Schedule conflict');
  readonly isCancelling = signal<boolean>(false);

  // Selected booking for Edit / Reschedule Modal
  readonly bookingToEdit = signal<BookingDetails | null>(null);
  readonly isUpdating = signal<boolean>(false);
  readonly editError = signal<string | null>(null);
  readonly editDate = signal<string>('');
  readonly editStartTime = signal<string>('18:30');
  readonly editEndTime = signal<string>('20:00');
  readonly editGuests = signal<number>(2);
  readonly editSpecialRequest = signal<string>('');
  readonly minDate = getTodayDateString();
  readonly guestOptions = Array.from({ length: 20 }, (_, i) => i + 1);

  // Feedback toast
  readonly toastMessage = signal<string | null>(null);

  // Write a Review Modal state
  readonly bookingToReview = signal<BookingDetails | null>(null);
  readonly reviewRating = signal<number>(5);
  readonly reviewHoverRating = signal<number>(0);
  readonly reviewComment = signal<string>('');
  readonly isSubmittingReview = signal<boolean>(false);
  readonly reviewError = signal<string | null>(null);
  readonly reviewedBookingIds = signal<Set<number>>(new Set());
  readonly starRatingOptions = [1, 2, 3, 4, 5] as const;
  readonly maxReviewCommentLength = 1000;

  readonly cancellationReasons = [
    'Schedule conflict',
    'Change in party size',
    'Selected alternative dining venue',
    'Travel or transport delay',
    'Personal circumstances',
    'Other reason'
  ];

  // Filtered bookings list
  readonly filteredBookings = computed<BookingDetails[]>(() => {
    const list = this.allBookings();
    const tab = this.activeTab();

    if (tab === 'all') return list;
    if (tab === 'upcoming') {
      return list.filter(b => b.status === 'confirmed');
    }
    if (tab === 'completed') {
      return list.filter(b => b.status === 'completed');
    }
    if (tab === 'cancelled') {
      return list.filter(b => b.status === 'cancelled');
    }
    return list;
  });

  // Tab counts
  readonly tabCounts = computed(() => {
    const list = this.allBookings();
    return {
      all: list.length,
      upcoming: list.filter(b => b.status === 'confirmed').length,
      completed: list.filter(b => b.status === 'completed').length,
      cancelled: list.filter(b => b.status === 'cancelled').length
    };
  });

  ngOnInit(): void {
    this.loadBookings();
  }

  /**
   * Load real customer booking history from GET /api/bookings/customer/{customerId}.
   * Uses the numeric customer ID from the authenticated customer JWT session.
   */
  loadBookings(): void {
    this.errorMessage.set(null);

    if (!this.authService.isCustomerAuthenticated()) {
      this.allBookings.set([]);
      this.isLoading.set(false);
      return;
    }

    const session = this.authService.currentCustomerSession();
    const rawId = session?.user?.id;
    const numericCustomerId = Number(rawId);

    if (!Number.isFinite(numericCustomerId) || numericCustomerId <= 0) {
      this.allBookings.set([]);
      this.isLoading.set(false);
      return;
    }

    this.isLoading.set(true);
    this.bookingService
      .getCustomerBookings(numericCustomerId)
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: (bookings) => {
          this.allBookings.set(bookings);
          this.isLoading.set(false);
        },
        error: (err) => {
          this.isLoading.set(false);
          this.errorMessage.set(this.extractErrorMessage(err));
        }
      });
  }

  setTab(tab: 'all' | 'upcoming' | 'completed' | 'cancelled'): void {
    this.activeTab.set(tab);
  }

  // Open Details Modal
  openDetails(b: BookingDetails): void {
    this.selectedBooking.set(b);
  }

  closeDetails(): void {
    this.selectedBooking.set(null);
  }

  // Open Cancel Modal
  openCancelModal(b: BookingDetails): void {
    this.bookingToCancel.set(b);
    this.cancelReason.set('Schedule conflict');
  }

  closeCancelModal(): void {
    this.bookingToCancel.set(null);
    this.isCancelling.set(false);
  }

  // ---------------------------------------------------------------------------
  // Edit / Reschedule Modal Flow (PUT /api/bookings/{id})
  // ---------------------------------------------------------------------------

  /**
   * Determine whether a booking is eligible for rescheduling.
   * Only upcoming/active confirmed or pending bookings with a dining date >= today can be edited.
   */
  canEdit(b: BookingDetails): boolean {
    if (b.status !== 'confirmed' && b.status !== 'pending') {
      return false;
    }
    const today = getTodayDateString();
    return !b.date || b.date >= today;
  }

  openEditModal(b: BookingDetails): void {
    if (!this.canEdit(b)) return;
    this.bookingToEdit.set(b);
    this.editError.set(null);
    this.isUpdating.set(false);

    this.editDate.set(b.date || getTodayDateString());

    let start = '18:30';
    let end = '20:00';
    if (b.time) {
      const parts = b.time.split(/[-–—]/);
      if (parts.length >= 2) {
        start = normalizeToTimeInput(parts[0].trim()) || '18:30';
        end = normalizeToTimeInput(parts[1].trim()) || '20:00';
      } else {
        start = normalizeToTimeInput(b.time.trim()) || '18:30';
      }
    }
    this.editStartTime.set(start);
    this.editEndTime.set(end);
    this.editGuests.set(b.guests || 2);
    this.editSpecialRequest.set(b.customer?.specialRequests || '');
  }

  closeEditModal(): void {
    this.bookingToEdit.set(null);
    this.isUpdating.set(false);
    this.editError.set(null);
  }

  /**
   * Confirm booking update via PUT /api/bookings/{id}.
   * Sends ONLY the verified UpdateBookingRequest fields (bookingDate, startTime, endTime, numberOfGuests, specialRequest).
   * Never sends customerId, restaurantId, restaurantTableId, name, email, or phone.
   */
  confirmUpdate(): void {
    const target = this.bookingToEdit();
    if (!target || this.isUpdating()) return;

    this.editError.set(null);

    const dateVal = this.editDate().trim();
    if (!dateVal || dateVal < this.minDate) {
      this.editError.set('Please select a valid dining date (today or in the future).');
      return;
    }

    const startVal = this.editStartTime().trim();
    const endVal = this.editEndTime().trim();
    if (!startVal || !endVal) {
      this.editError.set('Please enter both start and end times for your seating.');
      return;
    }

    if (compareTimes(startVal, endVal) >= 0) {
      this.editError.set('End time must be later than start time.');
      return;
    }

    const guestsVal = Number(this.editGuests());
    if (!Number.isFinite(guestsVal) || guestsVal < 1 || guestsVal > 20) {
      this.editError.set('Party size must be between 1 and 20 guests.');
      return;
    }

    // Availability capacity check: table cannot be changed via PUT
    if (target.tableCapacity && guestsVal > target.tableCapacity) {
      this.editError.set(
        `Your assigned table accommodates up to ${target.tableCapacity} guests. Table assignment cannot be changed during rescheduling. Please select at most ${target.tableCapacity} guests or reserve a new table.`
      );
      return;
    }

    const specialReqVal = this.editSpecialRequest().trim();
    if (specialReqVal.length > 1000) {
      this.editError.set('Special requests cannot exceed 1000 characters.');
      return;
    }

    let bookingDateParam: string;
    let startTimeParam: string;
    let endTimeParam: string;
    try {
      bookingDateParam = formatBookingDateParam(dateVal);
      startTimeParam = formatTimeSpanParam(startVal);
      endTimeParam = formatTimeSpanParam(endVal);
    } catch {
      this.editError.set('Invalid date or time format. Please check your inputs.');
      return;
    }

    const payload: UpdateBookingRequest = {
      bookingDate: bookingDateParam,
      startTime: startTimeParam,
      endTime: endTimeParam,
      numberOfGuests: guestsVal,
      specialRequest: specialReqVal.slice(0, 1000) || null
    };

    const backendId =
      target.backendId ??
      (target.bookingRef.startsWith('DV-')
        ? Number(target.bookingRef.replace('DV-', ''))
        : null);

    this.isUpdating.set(true);

    if (backendId && Number.isFinite(backendId) && backendId > 0 && !target.isMockReservation) {
      this.bookingService
        .updateBookingApi(backendId, payload)
        .pipe(takeUntilDestroyed(this.destroyRef))
        .subscribe({
          next: () => {
            this.isUpdating.set(false);
            this.closeEditModal();
            this.showToast(
              `Reservation at ${target.restaurantName} (${target.bookingRef}) was successfully updated.`
            );
            this.loadBookings();
          },
          error: (err) => {
            this.isUpdating.set(false);
            this.editError.set(this.extractErrorMessage(err));
          }
        });
    } else {
      // Mock fallback for offline / demo reservations
      setTimeout(() => {
        this.isUpdating.set(false);
        const updated: BookingDetails = {
          ...target,
          date: dateVal,
          time: `${formatDisplayTime(startVal)} – ${formatDisplayTime(endVal)}`,
          guests: guestsVal,
          customer: {
            ...target.customer,
            specialRequests: specialReqVal || undefined
          }
        };
        this.allBookings.update(list =>
          list.map(b => (b.bookingRef === target.bookingRef ? updated : b))
        );
        this.closeEditModal();
        this.showToast(
          `Reservation at ${target.restaurantName} (${target.bookingRef}) was updated.`
        );
      }, 300);
    }
  }

  /**
   * Confirm booking cancellation.
   * Real bookings call POST /api/bookings/{id}/cancel without sending cancelReason.
   * Mock bookings fall back to local cancelBooking method for backward compatibility.
   */
  confirmCancellation(): void {
    const target = this.bookingToCancel();
    if (!target) return;

    const backendId =
      target.backendId ??
      (target.bookingRef.startsWith('DV-')
        ? Number(target.bookingRef.replace('DV-', ''))
        : null);

    this.isCancelling.set(true);

    if (backendId && Number.isFinite(backendId) && backendId > 0 && !target.isMockReservation) {
      // Real API cancellation: POST /api/bookings/{id}/cancel
      this.bookingService
        .cancelBookingApi(backendId)
        .pipe(takeUntilDestroyed(this.destroyRef))
        .subscribe({
          next: () => {
            this.isCancelling.set(false);
            this.closeCancelModal();

            // If details modal was open for this booking, update it
            const sel = this.selectedBooking();
            if (sel && (sel.bookingRef === target.bookingRef || sel.backendId === backendId)) {
              this.selectedBooking.set({
                ...sel,
                status: 'cancelled',
                cancelReason: this.cancelReason()
              });
            }

            this.showToast(
              `Reservation at ${target.restaurantName} (${target.bookingRef}) has been cancelled.`
            );
            // Refresh real booking list from backend
            this.loadBookings();
          },
          error: (err) => {
            this.isCancelling.set(false);
            this.showToast(this.extractErrorMessage(err));
          }
        });
    } else {
      // Backward compatibility for mock/offline reservations
      setTimeout(() => {
        this.bookingService.cancelBooking(target.bookingRef, this.cancelReason());
        this.isCancelling.set(false);
        this.closeCancelModal();

        const sel = this.selectedBooking();
        if (sel && sel.bookingRef === target.bookingRef) {
          this.selectedBooking.set({
            ...sel,
            status: 'cancelled',
            cancelReason: this.cancelReason()
          });
        }

        this.allBookings.update(list =>
          list.map(b =>
            b.bookingRef === target.bookingRef
              ? { ...b, status: 'cancelled' as const, cancelReason: this.cancelReason() }
              : b
          )
        );

        this.showToast(
          `Reservation at ${target.restaurantName} (${target.bookingRef}) has been cancelled.`
        );
      }, 300);
    }
  }

  copyRef(ref: string): void {
    if (typeof navigator !== 'undefined' && navigator.clipboard) {
      navigator.clipboard.writeText(ref).then(() => {
        this.showToast(`Booking reference ${ref} copied to clipboard.`);
      }).catch(() => {
        this.showToast(`Reference: ${ref}`);
      });
    } else {
      this.showToast(`Reference: ${ref}`);
    }
  }

  formatDate(dateStr: string): string {
    try {
      const parts = dateStr.split('-');
      if (parts.length === 3) {
        const d = new Date(+parts[0], +parts[1] - 1, +parts[2]);
        return d.toLocaleDateString('en-US', {
          weekday: 'short',
          month: 'short',
          day: 'numeric',
          year: 'numeric'
        });
      }
    } catch {
      return dateStr;
    }
    return dateStr;
  }

  private extractErrorMessage(err: unknown): string {
    if (err && typeof err === 'object' && 'status' in err) {
      const httpErr = err as { status: number; error?: unknown };
      if (httpErr.status === 401) {
        return 'Your session has expired. Please log in again to view your reservations.';
      }
      if (httpErr.status === 403) {
        return 'You are not authorized to view these reservations.';
      }
      if (httpErr.status === 404) {
        return 'The requested booking could not be found.';
      }
      if (httpErr.status === 409) {
        return 'This booking is in a conflicting state and cannot be modified.';
      }
      if (httpErr.status === 400) {
        const body = httpErr.error;
        if (body && typeof body === 'object') {
          const msg =
            (body as Record<string, unknown>)['message'] ??
            (body as Record<string, unknown>)['detail'] ??
            (body as Record<string, unknown>)['title'];
          if (typeof msg === 'string' && msg.trim()) {
            return msg.trim();
          }
        }
        return 'Invalid request details. Please try again.';
      }
      if (httpErr.status === 0) {
        return 'Unable to reach the reservation server. Please check your internet connection.';
      }
    }
    return 'An unexpected error occurred while communicating with the reservation system.';
  }

  /**
   * Completes payment for an existing pending reservation.
   * Uses recoverOrInitiatePayment to recover existing Pending/Failed payment or initiate a new one.
   * If payment has already been completed, refreshes booking history.
   * Otherwise navigates to the payment demo page.
   */
  onCompletePayment(booking: BookingDetails): void {
    if (this.isProcessingPaymentForId() !== null) {
      return; // Prevent duplicate clicks
    }

    const bookingId = booking.backendId ?? (
      booking.bookingRef.startsWith('DV-')
        ? Number(booking.bookingRef.replace('DV-', ''))
        : null
    );

    if (!bookingId || !Number.isFinite(bookingId) || bookingId <= 0) {
      this.showToast('Unable to complete payment: invalid reservation ID.');
      return;
    }

    this.isProcessingPaymentForId.set(bookingId);

    this.paymentService.recoverOrInitiatePayment(bookingId)
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: (paymentRecord) => {
          this.isProcessingPaymentForId.set(null);
          this.paymentService.setActivePayment(paymentRecord);

          if (paymentRecord.status === 'Success') {
            this.showToast('Payment verified successfully. Booking confirmed.');
            this.loadBookings();
          } else {
            this.router.navigate(['/booking/payment', paymentRecord.id]);
          }
        },
        error: (err) => {
          this.isProcessingPaymentForId.set(null);
          const msg = this.extractErrorMessage(err);
          this.showToast(msg || 'Unable to initiate payment guarantee. Please try again.');
        }
      });
  }

  // ---------------------------------------------------------------------------
  // Write a Review Modal Flow (POST /api/reviews)
  // ---------------------------------------------------------------------------

  /**
   * Determines whether a booking can show the "Write a Review" button.
   * Only completed, non-mock bookings with a numeric backend ID are eligible in the UI;
   * the backend remains the final authority for scheduled end time and duplicate validation.
   */
  canReview(b: BookingDetails): boolean {
    if (b.status !== 'completed' || b.isMockReservation) {
      return false;
    }
    const bookingId = this.resolveBookingId(b);
    return bookingId !== null && !this.reviewedBookingIds().has(bookingId);
  }

  hasSubmittedReview(b: BookingDetails): boolean {
    const bookingId = this.resolveBookingId(b);
    return bookingId !== null && this.reviewedBookingIds().has(bookingId);
  }

  openReviewModal(b: BookingDetails): void {
    if (!this.canReview(b)) {
      return;
    }
    if (this.selectedBooking()) {
      this.selectedBooking.set(null);
    }
    this.bookingToReview.set(b);
    this.reviewRating.set(5);
    this.reviewHoverRating.set(0);
    this.reviewComment.set('');
    this.reviewError.set(null);
    this.isSubmittingReview.set(false);
  }

  closeReviewModal(): void {
    if (this.isSubmittingReview()) {
      return;
    }
    this.bookingToReview.set(null);
    this.reviewHoverRating.set(0);
    this.reviewError.set(null);
  }

  selectReviewRating(rating: number): void {
    if (this.isSubmittingReview()) {
      return;
    }
    if (rating >= 1 && rating <= 5) {
      this.reviewRating.set(rating);
      this.reviewError.set(null);
    }
  }

  setReviewHoverRating(rating: number): void {
    this.reviewHoverRating.set(rating);
  }

  getRatingLabel(rating: number): string {
    const labels: Record<number, string> = {
      1: '1 — Poor',
      2: '2 — Fair',
      3: '3 — Good',
      4: '4 — Very Good',
      5: '5 — Extraordinary'
    };
    return labels[rating] ?? 'Select Rating';
  }

  submitReview(): void {
    if (this.isSubmittingReview()) {
      return;
    }

    const target = this.bookingToReview();
    if (!target) {
      return;
    }

    this.reviewError.set(null);

    const bookingId = this.resolveBookingId(target);
    if (!bookingId) {
      this.reviewError.set('Unable to submit review: invalid booking identifier.');
      return;
    }

    const rating = Math.trunc(Number(this.reviewRating()));
    if (!Number.isFinite(rating) || rating < 1 || rating > 5) {
      this.reviewError.set('Please select a star rating between 1 and 5.');
      return;
    }

    const trimmedComment = this.reviewComment().trim();
    if (!trimmedComment) {
      this.reviewError.set('Please share a brief comment about your dining experience.');
      return;
    }

    if (trimmedComment.length > this.maxReviewCommentLength) {
      this.reviewError.set(`Review comment cannot exceed ${this.maxReviewCommentLength} characters.`);
      return;
    }

    this.isSubmittingReview.set(true);

    this.reviewService
      .createReview({
        bookingId,
        rating,
        comment: trimmedComment
      })
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: () => {
          this.isSubmittingReview.set(false);
          const nextSet = new Set(this.reviewedBookingIds());
          nextSet.add(bookingId);
          this.reviewedBookingIds.set(nextSet);
          this.bookingToReview.set(null);
          this.reviewHoverRating.set(0);
          this.reviewError.set(null);
          this.showToast(
            `Thank you! Your review for ${target.restaurantName} has been published.`
          );
        },
        error: (err) => {
          this.isSubmittingReview.set(false);
          this.reviewError.set(this.extractReviewErrorMessage(err));
        }
      });
  }

  private resolveBookingId(b: BookingDetails): number | null {
    const rawId =
      b.backendId ??
      (b.bookingRef.startsWith('DV-')
        ? Number(b.bookingRef.replace('DV-', ''))
        : null);
    if (rawId !== null && Number.isFinite(rawId) && rawId > 0) {
      return Math.trunc(rawId);
    }
    return null;
  }

  private extractReviewErrorMessage(err: unknown): string {
    if (err && typeof err === 'object' && 'status' in err) {
      const httpErr = err as { status: number; error?: unknown };
      const body = httpErr.error;

      if (httpErr.status === 0) {
        return 'Unable to reach the review service. Please check your internet connection.';
      }
      if (httpErr.status === 401) {
        return 'Your session has expired. Please log in again to submit a review.';
      }

      if (body && typeof body === 'object') {
        const record = body as Record<string, unknown>;
        const directMsg = record['message'] ?? record['detail'] ?? record['title'];
        if (typeof directMsg === 'string' && directMsg.trim().length > 0) {
          return directMsg.trim();
        }
        const validationErrors = record['errors'];
        if (validationErrors && typeof validationErrors === 'object') {
          for (const value of Object.values(validationErrors as Record<string, unknown>)) {
            if (Array.isArray(value) && typeof value[0] === 'string' && value[0].trim()) {
              return value[0].trim();
            }
          }
        }
      } else if (typeof body === 'string' && body.trim().length > 0) {
        return body.trim();
      }

      if (httpErr.status === 409) {
        return 'A review has already been submitted for this booking.';
      }
      if (httpErr.status === 403) {
        return 'You are not authorized to review this booking.';
      }
      if (httpErr.status === 404) {
        return 'This booking could not be found.';
      }
      if (httpErr.status === 400 || httpErr.status === 422) {
        return 'This booking cannot be reviewed right now. Please verify your rating and comment.';
      }
    }

    return this.reviewService.extractErrorMessage(
      err,
      'Unable to submit your review right now. Please try again.'
    );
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
