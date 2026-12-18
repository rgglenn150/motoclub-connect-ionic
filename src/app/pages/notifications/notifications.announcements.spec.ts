import { TestBed } from '@angular/core/testing';
import { Router } from '@angular/router';
import { AlertController, ToastController } from '@ionic/angular';
import { of } from 'rxjs';
import { Notification, NotificationService } from '../../service/notification.service';
import { NotificationsPage } from './notifications.page';

// Spec 017 Story 4: announcement notifications open the announcement (FR-011).
describe('NotificationsPage announcement notifications (spec 017)', () => {
  let page: NotificationsPage;
  let router: jasmine.SpyObj<Router>;

  const note = (overrides: Partial<Notification>): Notification => ({
    _id: 'n1',
    type: 'announcement_posted',
    message: 'Demo Riders: Sunday ride',
    club: { _id: 'club1', name: 'Demo Riders' },
    read: true,
    createdAt: '2026-12-18T03:10:00Z',
    data: { announcementId: 'a1' },
    ...overrides,
  });

  beforeEach(() => {
    router = jasmine.createSpyObj('Router', ['navigate']);
    const service = jasmine.createSpyObj('NotificationService', ['markAsRead']);
    service.markAsRead.and.returnValue(of({} as any));
    TestBed.configureTestingModule({
      providers: [
        NotificationsPage,
        { provide: Router, useValue: router },
        { provide: NotificationService, useValue: service },
        { provide: AlertController, useValue: {} },
        { provide: ToastController, useValue: {} },
      ],
    });
    page = TestBed.inject(NotificationsPage);
  });

  for (const type of ['announcement_posted', 'announcement_comment'] as const) {
    it(`opens the announcement from ${type}`, () => {
      page.onNotificationClick(note({ type }));
      expect(router.navigate).toHaveBeenCalledOnceWith(['/clubs', 'club1', 'announcement', 'a1']);
    });
  }

  it('falls back to the club when the announcement id is missing', () => {
    page.onNotificationClick(note({ data: {} }));
    expect(router.navigate).toHaveBeenCalledOnceWith(['/clubs', 'club1']);
  });

  it('shows the server message with its own icon for both types', () => {
    const real = Object.create(NotificationService.prototype) as NotificationService;
    for (const type of ['announcement_posted', 'announcement_comment'] as const) {
      expect(real.formatNotificationMessage(note({ type, message: 'server text' }))).toBe('server text');
    }
    expect(real.getNotificationIcon('announcement_posted')).toBe('megaphone-outline');
    expect(real.getNotificationIcon('announcement_comment')).toBe('chatbubble-outline');
    expect(real.getNotificationColor('announcement_posted')).toBe('tertiary');
  });
});
