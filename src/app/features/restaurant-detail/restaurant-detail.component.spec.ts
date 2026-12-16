import { ComponentFixture, TestBed } from '@angular/core/testing';
import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { ActivatedRoute, ParamMap, convertToParamMap, provideRouter, Router } from '@angular/router';
import { BehaviorSubject, of } from 'rxjs';
import { RestaurantDetailComponent } from './restaurant-detail.component';
import { BookingService } from '../../core/services/booking.service';
import { RestaurantMediaService } from '../../core/services/restaurant-media.service';
import { environment } from '../../../environments/environment';
import { ApiRestaurantDto } from '../../core/models/restaurant.model';
import { ApiResponse } from '../../core/models/cuisine.model';
import { ApiRestaurantTableDto } from '../../core/models/booking.model';
import { PublicReview, RestaurantReviewSummary } from '../../core/models/review.model';

describe('RestaurantDetailComponent Phase 2 Details & Real Availability', () => {
  let fixture: ComponentFixture<RestaurantDetailComponent>;
  let component: RestaurantDetailComponent;
  let httpTesting: HttpTestingController;
  let bookingService: BookingService;
  let paramMap$: BehaviorSubject<ParamMap>;

  const mockRestaurantsListResponse: ApiResponse<ApiRestaurantDto[]> = {
    statusCode: 200,
    message: 'Restaurants fetched successfully.',
    data: [
      {
        id: 1,
        name: 'Osteria Alba',
        address: '8 Via Torino',
        city: 'Milan',
        priceRange: '$$$$',
        rating: 0,
        reviewCount: 0,
        isActive: true,
        restaurantCuisines: [{ cuisineId: 1, cuisine: { id: 1, name: 'Italian' } }]
      }
    ]
  };

  const mockDetailResponse: ApiResponse<ApiRestaurantDto> = {
    statusCode: 200,
    message: 'Restaurant fetched successfully.',
    data: {
      id: 1,
      ownerUserId: 7,
      name: 'Osteria Alba',
      address: '8 Via Torino',
      city: 'Milan',
      phone: '+39 02 123456',
      email: 'info@osteriaalba.it',
      description: 'Seasonal Piedmontese cellar and wood-fired dining.',
      coverImagePath: '/uploads/alba.jpg',
      isActive: true
    }
  };

  const mockTablesResponse: ApiResponse<ApiRestaurantTableDto[]> = {
    statusCode: 200,
    message: 'Available tables fetched successfully.',
    data: [
      { id: 10, restaurantId: 1, tableNumber: 4, capacity: 4, status: 'Available' },
      { id: 11, restaurantId: 1, tableNumber: 2, capacity: 6, status: 'Reserved' },
      { id: 12, restaurantId: 2, tableNumber: 9, capacity: 6, status: 'Available' },
      { id: 13, restaurantId: 1, tableNumber: 1, capacity: 2, status: 'Available' }
    ]
  };

  beforeEach(async () => {
    paramMap$ = new BehaviorSubject<ParamMap>(convertToParamMap({ id: '1' }));

    await TestBed.configureTestingModule({
      imports: [RestaurantDetailComponent],
      providers: [
        provideRouter([]),
        provideHttpClient(),
        provideHttpClientTesting(),
        {
          provide: RestaurantMediaService,
          useValue: {
            getGalleryImages: () => of([]),
            getMenuImages: () => of([])
          }
        },
        {
          provide: ActivatedRoute,
          useValue: {
            paramMap: paramMap$.asObservable()
          }
        }
      ]
    }).compileComponents();

    fixture = TestBed.createComponent(RestaurantDetailComponent);
    component = fixture.componentInstance;
    httpTesting = TestBed.inject(HttpTestingController);
    bookingService = TestBed.inject(BookingService);

    // Flush Phase 1 restaurant list & Phase 2 GET /api/restaurants/1
    const restListReq = httpTesting.expectOne(`${environment.apiUrl}/restaurants`);
    restListReq.flush(mockRestaurantsListResponse);

    fixture.detectChanges();

    const detailReq = httpTesting.expectOne(`${environment.apiUrl}/restaurants/1`);
    expect(detailReq.request.method).toBe('GET');
    detailReq.flush(mockDetailResponse);

    // Initial availability request triggered upon restaurant resolution
    const availReq = httpTesting.expectOne(
      r => r.url === `${environment.apiUrl}/bookings/availability`
    );
    expect(availReq.request.params.has('RestaurantId')).toBe(false);
    expect(availReq.request.params.get('StartTime')).toBe('18:30:00');
    expect(availReq.request.params.get('EndTime')).toBe('20:00:00');
    expect(availReq.request.params.get('NumberOfGuests')).toBe('2');
    availReq.flush(mockTablesResponse);

    const emptySummary: RestaurantReviewSummary = {
      restaurantId: 1,
      averageRating: 0,
      totalReviews: 0,
      fiveStarCount: 0,
      fourStarCount: 0,
      threeStarCount: 0,
      twoStarCount: 0,
      oneStarCount: 0
    };

    const reviewsReq = httpTesting.expectOne(`${environment.apiUrl}/reviews/restaurant/1`);
    reviewsReq.flush({ statusCode: 200, message: 'OK', data: [] });
    const summaryReq = httpTesting.expectOne(`${environment.apiUrl}/reviews/restaurant/1/summary`);
    summaryReq.flush({ statusCode: 200, message: 'OK', data: emptySummary });

    fixture.detectChanges();
  });

  function flushReviewsRequests(
    restaurantId: number | string,
    reviews: PublicReview[] = [],
    summary?: RestaurantReviewSummary
  ): void {
    const numId = Number(restaurantId);
    const defaultSummary: RestaurantReviewSummary = summary ?? {
      restaurantId: numId,
      averageRating: 0,
      totalReviews: 0,
      fiveStarCount: 0,
      fourStarCount: 0,
      threeStarCount: 0,
      twoStarCount: 0,
      oneStarCount: 0
    };
    httpTesting
      .expectOne(`${environment.apiUrl}/reviews/restaurant/${restaurantId}`)
      .flush({ statusCode: 200, message: 'OK', data: reviews });
    httpTesting
      .expectOne(`${environment.apiUrl}/reviews/restaurant/${restaurantId}/summary`)
      .flush({ statusCode: 200, message: 'OK', data: defaultSummary });
  }

  afterEach(() => {
    httpTesting.verify();
  });

  it('should load GET /api/restaurants/{id}, enrich Phase 1 cuisine, and filter available tables by restaurant, status and capacity', () => {
    const rest = component.restaurant()!;
    expect(rest.name).toBe('Osteria Alba');
    expect(rest.cuisine).toBe('Italian');
    expect(rest.phone).toBe('+39 02 123456');
    expect(rest.email).toBe('info@osteriaalba.it');
    expect(rest.availableSlots).toEqual([]);

    // Default guests = 2 -> Tables #1 (id 13, cap 2) and #4 (id 10, cap 4); excludes Reserved & other restaurant
    expect(component.availableTables().map(t => t.id)).toEqual([13, 10]);

    const pageText = fixture.nativeElement.textContent || '';
    expect(pageText).toContain('Table #1 (2 seats)');
    expect(pageText).toContain('Table #4 (4 seats)');
    expect(pageText).not.toContain('Table #2');
    expect(pageText).not.toContain('Table #9');
  });

  it('should refresh availability on date/time/guests changes, prevent duplicate calls, and ignore stale responses', () => {
    // 1. Same inputs should not re-fetch
    component.requestAvailabilityRefresh(false);
    httpTesting.expectNone(r => r.url === `${environment.apiUrl}/bookings/availability`);

    // 2. Rapid changes: change guests to 4, then before response arrives change endTime to 21:00
    component.onPartySizeChange(4);
    const staleReq = httpTesting.expectOne(
      r =>
        r.url === `${environment.apiUrl}/bookings/availability` &&
        r.params.get('NumberOfGuests') === '4' &&
        r.params.get('EndTime') === '20:00:00'
    );

    component.onEndTimeChange('21:00');
    expect(staleReq.cancelled).toBe(true);

    const latestReq = httpTesting.expectOne(
      r =>
        r.url === `${environment.apiUrl}/bookings/availability` &&
        r.params.get('NumberOfGuests') === '4' &&
        r.params.get('EndTime') === '21:00:00'
    );

    latestReq.flush({
      statusCode: 200,
      message: 'OK',
      data: [
        { id: 10, restaurantId: 1, tableNumber: 4, capacity: 4, status: 'Available' },
        { id: 13, restaurantId: 1, tableNumber: 1, capacity: 2, status: 'Available' }
      ]
    });

    // Only Table #4 satisfies guests=4
    expect(component.availableTables().map(t => t.id)).toEqual([10]);
  });

  it('should navigate to /book/:id with selected parameters when Reserve Table is submitted', () => {
    const router = TestBed.inject(Router);
    const navSpy = vi.spyOn(router, 'navigate');
    const firstTable = component.availableTables()[0];
    component.selectTable(firstTable);
    fixture.detectChanges();

    expect(component.selectedTableId()).toBe(firstTable.id);
    component.submitBooking();
    fixture.detectChanges();

    expect(navSpy).toHaveBeenCalledWith(['/book', '1'], expect.objectContaining({
      queryParams: expect.objectContaining({
        guests: 2,
        tableId: firstTable.id
      })
    }));

    const submitBtn: HTMLButtonElement | null = fixture.nativeElement.querySelector('.reserve-submit-btn');
    expect(submitBtn?.disabled).toBe(false);
  });

  it('should expose 404 not-found and retryable error states for GET /api/restaurants/{id}', () => {
    paramMap$.next(convertToParamMap({ id: '999' }));
    const notFoundReq = httpTesting.expectOne(`${environment.apiUrl}/restaurants/999`);
    notFoundReq.flush({ statusCode: 404, message: 'Not found.' }, { status: 404, statusText: 'Not Found' });
    fixture.detectChanges();

    expect(component.isNotFound()).toBe(true);
    expect(fixture.nativeElement.querySelector('.not-found-card')).toBeTruthy();

    paramMap$.next(convertToParamMap({ id: '5' }));
    const failReq = httpTesting.expectOne(`${environment.apiUrl}/restaurants/5`);
    failReq.flush('Error', { status: 500, statusText: 'Internal Server Error' });
    fixture.detectChanges();

    expect(component.loadError()).toBeTruthy();
    expect(fixture.nativeElement.querySelector('.restaurants-error-card')).toBeTruthy();
    expect(fixture.nativeElement.querySelector('.not-found-card')).toBeNull();

    component.retryLoad();
    const retryDetailReq = httpTesting.expectOne(`${environment.apiUrl}/restaurants/5`);
    retryDetailReq.flush({
      statusCode: 200,
      message: 'OK',
      data: { id: 5, name: 'Recovered Bistro', address: '1 Rue Neuve', city: 'Lyon', isActive: true }
    });
    const retryAvailReq = httpTesting.expectOne(
      r => r.url === `${environment.apiUrl}/bookings/availability`
    );
    retryAvailReq.flush({ statusCode: 200, message: 'OK', data: [] });
    flushReviewsRequests(5);
    fixture.detectChanges();

    expect(component.restaurant()?.name).toBe('Recovered Bistro');
    expect(component.loadError()).toBeNull();
  });

  it('should omit fake menu pairings, fake weekly schedule, fake highlights and price tier badges when not returned by API', () => {
    paramMap$.next(convertToParamMap({ id: '7' }));
    httpTesting.expectOne(`${environment.apiUrl}/restaurants/7`).flush({
      statusCode: 200,
      message: 'OK',
      data: {
        id: 7,
        name: 'Atelier Blanc',
        address: '10 Rue Saint-Honoré',
        city: 'Paris',
        priceRange: '$$$$',
        isActive: true
      }
    } as ApiResponse<ApiRestaurantDto>);

    httpTesting.expectOne(r => r.url === `${environment.apiUrl}/bookings/availability`).flush({
      statusCode: 200,
      message: 'OK',
      data: []
    });
    flushReviewsRequests(7);
    fixture.detectChanges();

    const text = fixture.nativeElement.textContent || '';
    expect(text).toContain('Atelier Blanc');
    expect(text).not.toContain('$$$$');
    expect(text).not.toContain('Grand Cru Sommelier Pairing');
    expect(text).not.toContain('Sommelier Pairing Selection');
    expect(fixture.nativeElement.querySelector('#hoursSection')).toBeNull();
    expect(fixture.nativeElement.querySelector('.menu-curation-empty')).toBeTruthy();
  });

  // --------------------------------------------------------------------------
  // Public Reviews & Rating Summary Integration Tests
  // --------------------------------------------------------------------------
  describe('Public Reviews & Rating Summary Integration', () => {
    function navigateAndFlushRestaurant(id: number, name = 'La Pergola') {
      paramMap$.next(convertToParamMap({ id: String(id) }));
      httpTesting.expectOne(`${environment.apiUrl}/restaurants/${id}`).flush({
        statusCode: 200,
        message: 'OK',
        data: {
          id,
          name,
          address: '12 Via Cadlolo',
          city: 'Rome',
          isActive: true
        }
      });
      httpTesting.expectOne(r => r.url === `${environment.apiUrl}/bookings/availability`).flush({
        statusCode: 200,
        message: 'OK',
        data: []
      });
    }

    it('should render public reviews and confirmed rating distribution without fabricated percentages or names', () => {
      navigateAndFlushRestaurant(15, 'Saffron Courtyard');

      const mockReviews: PublicReview[] = [
        {
          id: 101,
          restaurantId: 15,
          customerName: 'Ishika',
          rating: 5,
          comment: 'Exquisite saffron risotto and warm candlelit service.',
          createdAt: '2026-12-10T18:30:00Z',
          ownerReply: {
            reply: 'Thank you for celebrating your evening with us!',
            createdAt: '2026-12-11T09:00:00Z',
            updatedAt: null
          }
        },
        {
          id: 102,
          restaurantId: 15,
          customerName: null,
          rating: 4,
          comment: 'Lovely courtyard seating and thoughtful wine pairing.',
          createdAt: '2026-12-12T20:15:00Z',
          ownerReply: null
        },
        {
          id: 103,
          restaurantId: 15,
          customerName: '   ',
          rating: 5,
          comment: 'Memorable dessert course.',
          createdAt: '2026-12-13T21:00:00Z',
          ownerReply: null
        }
      ];

      const mockSummary: RestaurantReviewSummary = {
        restaurantId: 15,
        averageRating: 4.7,
        totalReviews: 3,
        fiveStarCount: 2,
        fourStarCount: 1,
        threeStarCount: 0,
        twoStarCount: 0,
        oneStarCount: 0
      };

      flushReviewsRequests(15, mockReviews, mockSummary);
      fixture.detectChanges();

      const el: HTMLElement = fixture.nativeElement;
      const text = el.textContent || '';

      // Summary metrics & star distribution
      expect(el.querySelector('.matrix-score')?.textContent?.trim()).toBe('4.7');
      expect(text).toContain('Based on 3 verified reviews');
      expect(text).toContain('5 Stars');
      expect(text).toContain('1 Star');
      expect(component.ratingDistribution().map(d => d.percentage)).toEqual([67, 33, 0, 0, 0]);

      // No fabricated metrics
      expect(text).not.toContain('98%');
      expect(text).not.toContain('99% of diners recommend');
      expect(text).not.toContain('Food Quality');

      // Reviews content & actual customerName vs neutral fallback
      const cards = el.querySelectorAll('.review-entry-card');
      expect(cards.length).toBe(3);
      expect(cards[0].querySelector('.reviewer-name')?.textContent?.trim()).toBe('Ishika');
      expect(cards[0].querySelector('.reviewer-avatar-box')?.textContent?.trim()).toBe('I');
      expect(cards[1].querySelector('.reviewer-name')?.textContent?.trim()).toBe('Customer');
      expect(cards[1].querySelector('.reviewer-avatar-box')?.textContent?.trim()).toBe('C');
      expect(cards[2].querySelector('.reviewer-name')?.textContent?.trim()).toBe('Customer');
      expect(text).toContain('Exquisite saffron risotto and warm candlelit service.');
      expect(text).toContain('Lovely courtyard seating and thoughtful wine pairing.');

      // Owner reply present on first card, absent on second card
      const firstReply = cards[0].querySelector('.owner-reply-box');
      expect(firstReply).toBeTruthy();
      expect(firstReply?.textContent).toContain('Response from Saffron Courtyard');
      expect(firstReply?.textContent).toContain('Thank you for celebrating your evening with us!');

      const secondReply = cards[1].querySelector('.owner-reply-box');
      expect(secondReply).toBeNull();
    });

    it('should format updatedAt when ownerReply has been edited', () => {
      navigateAndFlushRestaurant(18, 'Atelier Rose');

      flushReviewsRequests(
        18,
        [
          {
            id: 201,
            restaurantId: 18,
            rating: 5,
            comment: 'Superb tasting menu.',
            createdAt: '2026-12-01T18:00:00Z',
            ownerReply: {
              reply: 'Updated thank-you note from our chef.',
              createdAt: '2026-12-02T10:00:00Z',
              updatedAt: '2026-12-05T14:00:00Z'
            }
          }
        ],
        {
          restaurantId: 18,
          averageRating: 5,
          totalReviews: 1,
          fiveStarCount: 1,
          fourStarCount: 0,
          threeStarCount: 0,
          twoStarCount: 0,
          oneStarCount: 0
        }
      );
      fixture.detectChanges();

      const replyDateText = fixture.nativeElement.querySelector('.owner-reply-date')?.textContent || '';
      expect(replyDateText).toContain('Updated');
      expect(replyDateText).toContain('2026');
    });

    it('should render clean empty state when restaurant has zero reviews', () => {
      navigateAndFlushRestaurant(22, 'Quiet Bistro');
      flushReviewsRequests(22, [], {
        restaurantId: 22,
        averageRating: 0,
        totalReviews: 0,
        fiveStarCount: 0,
        fourStarCount: 0,
        threeStarCount: 0,
        twoStarCount: 0,
        oneStarCount: 0
      });
      fixture.detectChanges();

      const el: HTMLElement = fixture.nativeElement;
      expect(el.querySelector('.reviews-empty-state')).toBeTruthy();
      expect(el.textContent).toContain('No Guest Reviews Yet');
      expect(el.querySelector('.matrix-score')?.textContent?.trim()).toBe('New');
      expect(el.querySelectorAll('.review-entry-card').length).toBe(0);
    });

    it('should show loading state while fetching reviews and recover via retry on API error', () => {
      navigateAndFlushRestaurant(30, 'Vespera');

      expect(component.isLoadingReviews()).toBe(true);
      fixture.detectChanges();
      expect(fixture.nativeElement.querySelector('.reviews-loading-wrap')).toBeTruthy();

      // Simulate API failure
      httpTesting
        .expectOne(`${environment.apiUrl}/reviews/restaurant/30`)
        .flush({ message: 'Reviews service unavailable.' }, { status: 500, statusText: 'Server Error' });
      httpTesting
        .expectOne(`${environment.apiUrl}/reviews/restaurant/30/summary`)
        .flush({ statusCode: 200, message: 'OK', data: { restaurantId: 30, averageRating: 0, totalReviews: 0, fiveStarCount: 0, fourStarCount: 0, threeStarCount: 0, twoStarCount: 0, oneStarCount: 0 } });
      fixture.detectChanges();

      expect(component.isLoadingReviews()).toBe(false);
      expect(component.reviewsError()).toBe('Reviews service unavailable.');
      expect(fixture.nativeElement.querySelector('#reviewsSection app-error-alert')).toBeTruthy();

      // Trigger retry and succeed
      component.retryReviewsLoad();
      flushReviewsRequests(
        30,
        [
          {
            id: 301,
            restaurantId: 30,
            rating: 5,
            comment: 'Recovered seamlessly.',
            createdAt: '2026-12-14T19:00:00Z',
            ownerReply: null
          }
        ],
        {
          restaurantId: 30,
          averageRating: 5,
          totalReviews: 1,
          fiveStarCount: 1,
          fourStarCount: 0,
          threeStarCount: 0,
          twoStarCount: 0,
          oneStarCount: 0
        }
      );
      fixture.detectChanges();

      expect(component.reviewsError()).toBeNull();
      expect(fixture.nativeElement.querySelector('#reviewsSection app-error-alert')).toBeNull();
      expect(fixture.nativeElement.textContent).toContain('Recovered seamlessly.');
    });
  });
});
