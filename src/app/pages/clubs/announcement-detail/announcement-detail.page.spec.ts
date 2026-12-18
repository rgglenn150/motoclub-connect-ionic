import { ComponentFixture, TestBed } from '@angular/core/testing';
import { FormsModule } from '@angular/forms';
import { ActivatedRoute, Router } from '@angular/router';
import { AlertController, IonicModule, NavController } from '@ionic/angular';
import { of, Subject, throwError } from 'rxjs';
import { AnnouncementDetailPage } from './announcement-detail.page';
import { ClubAnnouncementsModule } from 'src/app/components/club-announcements/club-announcements.module';
import { AnnouncementService } from 'src/app/service/announcement.service';
import { ToastService } from 'src/app/service/utils/toast.service';
import { AnnouncementDetail } from 'src/app/models/announcement.model';
import { makeAnnouncement, makeComment } from 'src/app/testing/announcement-fixtures';

// Spec 017: the announcement page (Story 1 reading; Story 4 opens it from notifications).
describe('AnnouncementDetailPage reading (spec 017)', () => {
  let fixture: ComponentFixture<AnnouncementDetailPage>;
  let page: AnnouncementDetailPage;
  let service: jasmine.SpyObj<AnnouncementService>;

  const detail = (extra: Partial<AnnouncementDetail> = {}): AnnouncementDetail => ({
    announcement: makeAnnouncement('a1', { commentCount: 2 }),
    comments: [makeComment('k1'), makeComment('k2')],
    ...extra,
  });

  const render = () => {
    fixture = TestBed.createComponent(AnnouncementDetailPage);
    page = fixture.componentInstance;
    fixture.detectChanges();
    return fixture.nativeElement as HTMLElement;
  };
  const text = (el: HTMLElement) => el.textContent?.replace(/\s+/g, ' ') ?? '';

  beforeEach(async () => {
    service = jasmine.createSpyObj('AnnouncementService', [
      'getAnnouncement', 'update', 'setPinned', 'delete', 'addComment', 'deleteComment',
    ]);
    await TestBed.configureTestingModule({
      declarations: [AnnouncementDetailPage],
      imports: [IonicModule.forRoot(), FormsModule, ClubAnnouncementsModule],
      providers: [
        { provide: AnnouncementService, useValue: service },
        {
          provide: ActivatedRoute,
          useValue: { snapshot: { paramMap: { get: (k: string) => ({ clubId: 'c1', announcementId: 'a1' } as any)[k] } } },
        },
        { provide: Router, useValue: jasmine.createSpyObj('Router', ['navigate']) },
        { provide: NavController, useValue: jasmine.createSpyObj('NavController', ['back']) },
        { provide: ToastService, useValue: jasmine.createSpyObj('ToastService', ['presentToast']) },
        { provide: AlertController, useValue: jasmine.createSpyObj('AlertController', ['create']) },
      ],
    }).compileComponents();
  });

  it('shows the announcement and all its comments in order (FR-004)', () => {
    service.getAnnouncement.and.returnValue(of(detail()));

    const el = render();

    expect(service.getAnnouncement).toHaveBeenCalledWith('a1');
    expect(text(el)).toContain('Title a1');
    expect(text(el)).toContain('Content a1');
    const comments = Array.from(el.querySelectorAll('[data-test="comment-text"]')).map((c) => c.textContent?.trim());
    expect(comments).toEqual(['Comment k1', 'Comment k2']);
  });

  it('shows a loading state', () => {
    service.getAnnouncement.and.returnValue(new Subject<AnnouncementDetail>());
    expect(render().querySelector('[data-test="detail-loading"]')).not.toBeNull();
  });

  it('says the announcement is no longer available when it is gone or off-limits (FR-008, US4 AC4)', () => {
    for (const status of [404, 403]) {
      service.getAnnouncement.and.returnValue(throwError(() => ({ status })));
      const el = render();
      expect(text(el)).withContext(String(status)).toContain('This announcement is no longer available');
      expect(el.querySelector('[data-test="detail-retry"]')).toBeNull();
    }
  });

  it('offers a retry for other errors', () => {
    service.getAnnouncement.and.returnValues(throwError(() => ({ status: 0 })), of(detail()));
    const el = render();

    (el.querySelector('[data-test="detail-retry"]') as HTMLElement).click();
    fixture.detectChanges();

    expect(service.getAnnouncement).toHaveBeenCalledTimes(2);
    expect(page.announcement?._id).toBe('a1');
  });
});
