import { ComponentFixture, TestBed, fakeAsync, flush } from '@angular/core/testing';
import { FormsModule } from '@angular/forms';
import { Router } from '@angular/router';
import { AlertController, IonicModule } from '@ionic/angular';
import { of, Subject, throwError } from 'rxjs';
import { ClubAnnouncementsComponent } from './club-announcements.component';
import { AnnouncementComposerComponent } from './announcement-composer.component';
import { AnnouncementChange, AnnouncementService } from 'src/app/service/announcement.service';
import { ToastService } from 'src/app/service/utils/toast.service';
import { DialogHistoryService } from 'src/app/service/dialog-history.service';
import { AnnouncementFeedPage } from 'src/app/models/announcement.model';
import { makeAnnouncement, makeFeedPage as page } from 'src/app/testing/announcement-fixtures';

// Spec 017 Story 1: members read their club's announcements on the Feed tab.
describe('ClubAnnouncementsComponent reading (spec 017)', () => {
  let fixture: ComponentFixture<ClubAnnouncementsComponent>;
  let component: ClubAnnouncementsComponent;
  let service: jasmine.SpyObj<AnnouncementService>;
  let router: jasmine.SpyObj<Router>;
  let changes: Subject<AnnouncementChange>;

  const render = (inputs: { isMember?: boolean; isAdmin?: boolean } = {}) => {
    fixture = TestBed.createComponent(ClubAnnouncementsComponent);
    component = fixture.componentInstance;
    fixture.componentRef.setInput('clubId', 'c1');
    fixture.componentRef.setInput('isMember', inputs.isMember ?? true);
    fixture.componentRef.setInput('isAdmin', inputs.isAdmin ?? false);
    fixture.detectChanges();
    return fixture.nativeElement as HTMLElement;
  };
  const text = (el: HTMLElement) => el.textContent?.replace(/\s+/g, ' ') ?? '';

  beforeEach(async () => {
    changes = new Subject<AnnouncementChange>();
    service = jasmine.createSpyObj('AnnouncementService', [
      'getFeed', 'create', 'update', 'setPinned', 'delete',
    ], { changes$: changes.asObservable() });
    router = jasmine.createSpyObj('Router', ['navigate']);
    await TestBed.configureTestingModule({
      declarations: [ClubAnnouncementsComponent, AnnouncementComposerComponent],
      imports: [IonicModule.forRoot(), FormsModule],
      providers: [
        { provide: AnnouncementService, useValue: service },
        { provide: Router, useValue: router },
        { provide: ToastService, useValue: jasmine.createSpyObj('ToastService', ['presentToast']) },
        { provide: AlertController, useValue: jasmine.createSpyObj('AlertController', ['create']) },
        { provide: DialogHistoryService, useValue: jasmine.createSpyObj('DialogHistoryService', ['push', 'closed']) },
      ],
    }).compileComponents();
  });

  it('shows pinned announcements first, marked as pinned, then the rest (US1 AC1)', () => {
    service.getFeed.and.returnValue(of(page({
      pinned: [makeAnnouncement('p1', { pinned: true, pinnedAt: '2026-12-02T00:00:00.000Z' })],
      announcements: [makeAnnouncement('a1'), makeAnnouncement('a2')],
    })));

    const el = render();

    const titles = Array.from(el.querySelectorAll('[data-test="announcement-title"]')).map((t) => t.textContent?.trim());
    expect(titles).toEqual(['Title p1', 'Title a1', 'Title a2']);
    expect(el.querySelectorAll('[data-test="pinned-badge"]').length).toBe(1);
  });

  it('shows the poster, the edited mark and the comment count (US1 AC2)', () => {
    service.getFeed.and.returnValue(of(page({
      announcements: [makeAnnouncement('a1', { editedAt: '2026-12-03T00:00:00.000Z', commentCount: 4 })],
    })));

    const item = render().querySelector('[data-test="announcement"]') as HTMLElement;

    expect(text(item)).toContain('alice');
    expect(text(item)).toContain('edited');
    expect(text(item)).toContain('4 comments');
  });

  it('shows the latest comments it was given', () => {
    service.getFeed.and.returnValue(of(page({
      announcements: [makeAnnouncement('a1', {
        commentCount: 1,
        latestComments: [{
          _id: 'k1', announcement: 'a1', user: { _id: 'u2', username: 'bob' }, text: 'Count me in',
          createdAt: '2026-12-01T11:00:00.000Z', canDelete: false,
        }],
      })],
    })));

    expect(text(render())).toContain('Count me in');
  });

  it('loads older announcements, skipping any it already shows (US1 AC3, risk F3)', () => {
    service.getFeed.and.returnValues(
      of(page({ pinned: [makeAnnouncement('p1', { pinned: true })], announcements: [makeAnnouncement('a1')], nextCursor: 'cur1' })),
      of(page({ announcements: [makeAnnouncement('a1'), makeAnnouncement('p1'), makeAnnouncement('a2')], nextCursor: null })),
    );
    render();

    component.loadMore();
    fixture.detectChanges();

    expect(service.getFeed.calls.mostRecent().args).toEqual(['c1', 'cur1']);
    expect(component.announcements.map((a) => a._id)).toEqual(['a1', 'a2']);
    expect(component.nextCursor).toBeNull();
  });

  it('opens an announcement when it is tapped', () => {
    service.getFeed.and.returnValue(of(page({ announcements: [makeAnnouncement('a1')] })));
    const el = render();

    (el.querySelector('[data-test="announcement-open"]') as HTMLElement).click();

    expect(router.navigate).toHaveBeenCalledWith(['/clubs', 'c1', 'announcement', 'a1']);
  });

  it('shows an empty state (US1 AC4)', () => {
    service.getFeed.and.returnValue(of(page()));
    expect(text(render())).toContain('No announcements yet');
  });

  it('shows a loading state while the feed loads (US1 AC6)', () => {
    service.getFeed.and.returnValue(new Subject<AnnouncementFeedPage>());
    expect(render().querySelector('[data-test="feed-loading"]')).not.toBeNull();
  });

  it('shows an error with a retry when the feed fails (US1 AC6)', fakeAsync(() => {
    service.getFeed.and.returnValues(throwError(() => ({ status: 0 })), of(page({ announcements: [makeAnnouncement('a1')] })));
    const el = render();
    expect(el.querySelector('[data-test="feed-error"]')).not.toBeNull();

    (el.querySelector('[data-test="feed-retry"]') as HTMLElement).click();
    fixture.detectChanges();
    flush();

    expect(service.getFeed).toHaveBeenCalledTimes(2);
    expect(component.announcements.length).toBe(1);
  }));

  it('fetches nothing for someone who is not a member (FR-001, risk F4)', () => {
    service.getFeed.and.returnValue(of(page()));
    render({ isMember: false });
    expect(service.getFeed).not.toHaveBeenCalled();
  });

  it('applies changes made on the announcement page when it comes back into view', () => {
    service.getFeed.and.returnValue(of(page({
      pinned: [makeAnnouncement('p1', { pinned: true, pinnedAt: '2026-12-05T00:00:00.000Z' })],
      announcements: [
        makeAnnouncement('a2', { createdAt: '2026-12-02T00:00:00.000Z' }),
        makeAnnouncement('a1', { createdAt: '2026-12-01T00:00:00.000Z' }),
      ],
    })));
    render();

    changes.next({ type: 'saved', announcement: makeAnnouncement('a1', { pinned: true, pinnedAt: '2026-12-09T00:00:00.000Z', createdAt: '2026-12-01T00:00:00.000Z' }) });
    expect(component.pinned.map((a) => a._id)).toEqual(['a1', 'p1']);

    const comment = { _id: 'k9', announcement: 'a2', user: { _id: 'u2', username: 'bob' }, text: 'yo', createdAt: '2026-12-02T01:00:00.000Z', canDelete: true };
    changes.next({ type: 'commentAdded', announcementId: 'a2', comment, commentCount: 1 });
    changes.next({ type: 'commentAdded', announcementId: 'a2', comment, commentCount: 1 }); // applied twice: same result
    expect(component.announcements[0].commentCount).toBe(1);
    expect(component.announcements[0].latestComments.map((c) => c._id)).toEqual(['k9']);

    changes.next({ type: 'commentDeleted', announcementId: 'a2', commentId: 'k9', commentCount: 0 });
    expect(component.announcements[0].latestComments).toEqual([]);

    changes.next({ type: 'deleted', announcementId: 'a2' });
    expect(component.announcements.map((a) => a._id)).toEqual([]);

    changes.next({ type: 'saved', announcement: makeAnnouncement('elsewhere') });
    expect(component.announcements.length + component.pinned.length).toBe(2);
  });
});
