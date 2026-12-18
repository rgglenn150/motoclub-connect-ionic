import { fakeAsync, flush } from '@angular/core/testing';
import { FormControl, FormGroup } from '@angular/forms';
import { of, throwError } from 'rxjs';
import { CreateEventPage } from './create-event.page';

/**
 * Spec 016 US2: after an event is created, open it.
 * Built without TestBed (research R4); the form is a minimal valid stand-in.
 */
describe('CreateEventPage after creating (spec 016)', () => {
  let page: CreateEventPage;
  let router: jasmine.SpyObj<any>;
  let eventService: jasmine.SpyObj<any>;
  let toastService: jasmine.SpyObj<any>;
  let toastController: jasmine.SpyObj<any>;

  const created = { _id: 'ev1', name: 'Sunday ride' } as any;

  beforeEach(() => {
    router = jasmine.createSpyObj('Router', ['navigate']);
    eventService = jasmine.createSpyObj('EventService', ['createEvent', 'uploadEventImage']);
    toastService = jasmine.createSpyObj('ToastService', ['presentToast']);
    toastController = jasmine.createSpyObj('ToastController', ['create']);
    toastController.create.and.resolveTo({ present: () => Promise.resolve() });
    const stub = {} as any;
    page = new CreateEventPage(stub, eventService, toastService, router, stub, toastController, stub);

    page.clubId = 'club1';
    page.scope = 'club';
    page.adminCheck = 'ok';
    page.createEventForm = new FormGroup({
      name: new FormControl('Sunday ride'),
      description: new FormControl('A ride'),
      location: new FormControl('Iloilo'),
      eventType: new FormControl('meetup'),
      isPrivate: new FormControl(false),
      distanceKm: new FormControl(null),
      maxAttendees: new FormControl(null),
    });
    page.startDateTime = new Date(Date.now() + 48 * 3600 * 1000).toISOString();
  });

  const withImage = () => ((page as any).selectedImageFile = new File(['x'], 'pic.jpg'));

  it('opens the new event when there is no image (FR-003, FR-006)', fakeAsync(() => {
    eventService.createEvent.and.returnValue(of(created));

    page.createEvent();
    flush();

    expect(toastController.create).toHaveBeenCalled();
    expect(router.navigate).toHaveBeenCalledOnceWith(['/event', 'ev1'], { replaceUrl: true });
  }));

  it('opens the new event after its image uploads (FR-003)', fakeAsync(() => {
    withImage();
    eventService.createEvent.and.returnValue(of(created));
    eventService.uploadEventImage.and.returnValue(of(created));

    page.createEvent();
    flush();

    expect(eventService.uploadEventImage).toHaveBeenCalledWith('ev1', jasmine.any(File));
    expect(router.navigate).toHaveBeenCalledOnceWith(['/event', 'ev1'], { replaceUrl: true });
  }));

  it('still opens the new event when the image upload fails, with the existing message (FR-005)', fakeAsync(() => {
    withImage();
    eventService.createEvent.and.returnValue(of(created));
    eventService.uploadEventImage.and.returnValue(throwError(() => new Error('upload failed')));

    page.createEvent();
    flush();

    expect(toastService.presentToast).toHaveBeenCalledWith(
      jasmine.stringContaining('image upload failed'), 'top', 4000
    );
    expect(router.navigate).toHaveBeenCalledOnceWith(['/event', 'ev1'], { replaceUrl: true });
  }));

  it('opens a new global event the same way (US2 AC2)', fakeAsync(() => {
    page.scope = 'global';
    eventService.createEvent.and.returnValue(of(created));

    page.createEvent();
    flush();

    expect(router.navigate).toHaveBeenCalledOnceWith(['/event', 'ev1'], { replaceUrl: true });
  }));

  it('falls back to the club page when the response has no id (FR-008)', fakeAsync(() => {
    eventService.createEvent.and.returnValue(of({ name: 'Sunday ride' }));

    page.createEvent();
    flush();

    expect(router.navigate).toHaveBeenCalledOnceWith(
      ['/clubs', 'club1'],
      { queryParams: { tab: 'events' }, replaceUrl: true }
    );
  }));

  it('stays on the form when creating fails (FR-007)', fakeAsync(() => {
    eventService.createEvent.and.returnValue(throwError(() => ({ status: 500 })));

    page.createEvent();
    flush();

    expect(router.navigate).not.toHaveBeenCalled();
    expect(toastService.presentToast).toHaveBeenCalled();
    expect(page.createEventForm.get('name')?.value).toBe('Sunday ride');
  }));
});
