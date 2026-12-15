import { ComponentFixture, TestBed } from '@angular/core/testing';
import { NO_ERRORS_SCHEMA } from '@angular/core';
import { ActivatedRoute, Router } from '@angular/router';
import { AlertController, NavController, ToastController } from '@ionic/angular';
import { of, throwError } from 'rxjs';
import { EventDetailPage } from './event-detail.page';
import { EventService, Event as AppEvent } from 'src/app/service/event.service';

// Spec 011: the join block on club events (FR-014).
describe('EventDetailPage', () => {
  let fixture: ComponentFixture<EventDetailPage>;
  let page: EventDetailPage;
  let eventService: jasmine.SpyObj<EventService>;
  let toastCtrl: jasmine.SpyObj<ToastController>;

  const HOUR = 3600 * 1000;
  const clubRide = (extra: Partial<AppEvent> = {}): AppEvent => ({
    _id: 'e1',
    name: 'Sunday ride',
    description: 'A ride',
    startTime: new Date(Date.now() + 48 * HOUR).toISOString(),
    endTime: new Date(Date.now() + 50 * HOUR).toISOString(),
    eventType: 'ride',
    scope: 'club',
    club: { _id: 'c1', clubName: 'Club X' },
    attendeeCount: 1,
    attendees: [],
    isJoined: false,
    isCreator: false,
    isClubMember: false,
    ...extra,
  });

  const render = (event: AppEvent) => {
    eventService.getEventById.and.returnValue(of(event));
    fixture = TestBed.createComponent(EventDetailPage);
    page = fixture.componentInstance;
    fixture.detectChanges();
    return fixture.nativeElement as HTMLElement;
  };

  beforeEach(async () => {
    eventService = jasmine.createSpyObj('EventService', [
      'getEventById',
      'joinEvent',
      'leaveEvent',
      'deleteEvent',
      'updateEventDistance',
    ]);
    toastCtrl = jasmine.createSpyObj('ToastController', ['create']);
    toastCtrl.create.and.resolveTo({ present: () => Promise.resolve() } as any);

    await TestBed.configureTestingModule({
      declarations: [EventDetailPage],
      providers: [
        { provide: EventService, useValue: eventService },
        { provide: ActivatedRoute, useValue: { snapshot: { paramMap: { get: () => 'e1' } } } },
        { provide: NavController, useValue: jasmine.createSpyObj('NavController', ['back']) },
        { provide: Router, useValue: jasmine.createSpyObj('Router', ['navigate']) },
        { provide: AlertController, useValue: jasmine.createSpyObj('AlertController', ['create']) },
        { provide: ToastController, useValue: toastCtrl },
      ],
      schemas: [NO_ERRORS_SCHEMA],
    }).compileComponents();
  });

  it('shows Join to a member of the club', () => {
    const el = render(clubRide({ isClubMember: true }));
    expect(el.querySelector('.join-btn')).not.toBeNull();
  });

  it('shows no join block to someone outside the club', () => {
    const el = render(clubRide({ isClubMember: false }));
    expect(el.querySelector('.join-block')).toBeNull();
    expect(el.querySelector('.join-btn')).toBeNull();
  });

  it('shows the creator they are hosting, with the count, and no Join', () => {
    const el = render(clubRide({ isClubMember: true, isCreator: true, isJoined: true }));
    expect(el.querySelector('.hosting-pill')).not.toBeNull();
    expect(el.querySelector('.join-btn')).toBeNull();
    expect(el.querySelector('.going-line')?.textContent).toContain('1 going');
  });

  it('shows Joined and Leave to a member who joined', () => {
    const el = render(clubRide({ isClubMember: true, isJoined: true, attendeeCount: 2 }));
    expect(el.querySelector('.joined-btn')).not.toBeNull();
    expect(el.querySelector('.leave-btn')).not.toBeNull();
  });

  it('still offers Leave to an attendee who is no longer in the club', () => {
    const el = render(clubRide({ isClubMember: false, isJoined: true, attendeeCount: 2 }));
    expect(el.querySelector('.leave-btn')).not.toBeNull();
    expect(el.querySelector('.join-btn')).toBeNull();
  });

  // Spec 011 FR-009, FR-010: a ride's distance
  describe('distance', () => {
    it('shows the distance of a ride that has one', () => {
      const el = render(clubRide({ distanceKm: 85.5 }));
      expect(el.querySelector('.distance-card')?.textContent).toContain('85.5 km');
      expect(el.querySelector('.distance-edit-btn')).toBeNull();
    });

    it('shows no distance row on a ride without one that the viewer cannot edit', () => {
      const el = render(clubRide({ distanceKm: null }));
      expect(el.querySelector('.distance-card')).toBeNull();
    });

    it('offers the edit button only with canEditDistance', () => {
      const el = render(clubRide({ distanceKm: null, canEditDistance: true }));
      expect(el.querySelector('.distance-card')?.textContent).toContain('Not set');
      expect(el.querySelector('.distance-edit-btn')).not.toBeNull();
    });

    it('updates the distance in place after a save', () => {
      render(clubRide({ distanceKm: 85.5, canEditDistance: true }));
      eventService.updateEventDistance.and.returnValue(of({ _id: 'e1', distanceKm: 120 }));
      page.saveDistance(120);
      expect(eventService.updateEventDistance).toHaveBeenCalledWith('e1', 120);
      expect(page.event?.distanceKm).toBe(120);
    });

    it('keeps the old distance and shows the server message when a save fails', () => {
      render(clubRide({ distanceKm: 85.5, canEditDistance: true }));
      eventService.updateEventDistance.and.returnValue(
        throwError(() => ({ error: { message: "Only club admins can change this ride's distance" } }))
      );
      page.saveDistance(120);
      expect(page.event?.distanceKm).toBe(85.5);
      expect(toastCtrl.create).toHaveBeenCalledWith(
        jasmine.objectContaining({ message: "Only club admins can change this ride's distance" })
      );
    });

    it('refuses a bad value before sending it', () => {
      render(clubRide({ distanceKm: 85.5, canEditDistance: true }));
      expect(page.saveDistance('12.25')).toBeFalse();
      expect(page.saveDistance('-1')).toBeFalse();
      expect(eventService.updateEventDistance).not.toHaveBeenCalled();
    });

    it('treats an empty value as clearing the distance', () => {
      render(clubRide({ distanceKm: 85.5, canEditDistance: true }));
      eventService.updateEventDistance.and.returnValue(of({ _id: 'e1', distanceKm: null }));
      page.saveDistance('');
      expect(eventService.updateEventDistance).toHaveBeenCalledWith('e1', null);
      expect(page.event?.distanceKm).toBeNull();
    });
  });

  it('rolls back and shows the server message when a join is refused', async () => {
    render(clubRide({ isClubMember: true }));
    eventService.joinEvent.and.returnValue(
      throwError(() => ({ error: { message: 'Only members of this club can join its events' } }))
    );
    await page.joinEvent();
    expect(page.event?.isJoined).toBeFalse();
    expect(page.event?.attendeeCount).toBe(1);
    expect(toastCtrl.create).toHaveBeenCalledWith(
      jasmine.objectContaining({ message: 'Only members of this club can join its events' })
    );
  });

  // Spec 012: delete is offered by the server's canDelete, not by isCreator.
  describe('delete', () => {
    const hasDelete = (el: HTMLElement) => !!el.querySelector('.danger-zone');

    it('shows the delete section when canDelete is true', () => {
      expect(hasDelete(render(clubRide({ canDelete: true })))).toBeTrue();
    });

    it('hides it from a creator who may not delete', () => {
      expect(hasDelete(render(clubRide({ isCreator: true, canDelete: false })))).toBeFalse();
    });

    it("goes to the club's events after deleting a club event", () => {
      render(clubRide({ canDelete: true }));
      eventService.deleteEvent.and.returnValue(of({ success: true }));
      (page as any).deleteEvent();
      const router = TestBed.inject(Router) as jasmine.SpyObj<Router>;
      expect(router.navigate).toHaveBeenCalledWith(
        ['/clubs', 'c1'],
        jasmine.objectContaining({ queryParams: { tab: 'events' } })
      );
    });

    it('shows the server message when a delete is refused', () => {
      render(clubRide({ canDelete: true }));
      eventService.deleteEvent.and.returnValue(
        throwError(() => ({ error: { message: 'Only club admins can delete club events' } }))
      );
      (page as any).deleteEvent();
      expect(toastCtrl.create).toHaveBeenCalledWith(
        jasmine.objectContaining({ message: 'Only club admins can delete club events' })
      );
    });
  });
});
