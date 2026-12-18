import { ComponentFixture, TestBed, fakeAsync, flush } from '@angular/core/testing';
import { FormsModule } from '@angular/forms';
import { ActivatedRoute, Router } from '@angular/router';
import { AlertController, IonicModule, NavController } from '@ionic/angular';
import { of, throwError } from 'rxjs';
import { AnnouncementDetailPage } from './announcement-detail.page';
import { AnnouncementService } from 'src/app/service/announcement.service';
import { ToastService } from 'src/app/service/utils/toast.service';
import { DialogHistoryService } from 'src/app/service/dialog-history.service';
import { ClubAnnouncementsModule } from 'src/app/components/club-announcements/club-announcements.module';
import { AnnouncementDetail } from 'src/app/models/announcement.model';
import { makeAnnouncement, makeComment } from 'src/app/testing/announcement-fixtures';

// Spec 017: admin actions (Story 2) and comments (Story 3) on the announcement page.
describe('AnnouncementDetailPage actions (spec 017)', () => {
  let fixture: ComponentFixture<AnnouncementDetailPage>;
  let page: AnnouncementDetailPage;
  let service: jasmine.SpyObj<AnnouncementService>;
  let navCtrl: jasmine.SpyObj<NavController>;
  let dialogs: jasmine.SpyObj<DialogHistoryService>;
  let confirmHandler: (() => void) | undefined;

  const render = (d: Partial<AnnouncementDetail> = {}) => {
    service.getAnnouncement.and.returnValue(of({
      announcement: makeAnnouncement('a1', { commentCount: 2 }),
      comments: [makeComment('k1', { canDelete: true }), makeComment('k2')],
      ...d,
    }));
    fixture = TestBed.createComponent(AnnouncementDetailPage);
    page = fixture.componentInstance;
    fixture.detectChanges();
    return fixture.nativeElement as HTMLElement;
  };

  beforeEach(async () => {
    service = jasmine.createSpyObj('AnnouncementService', [
      'getAnnouncement', 'update', 'setPinned', 'delete', 'addComment', 'deleteComment',
    ]);
    navCtrl = jasmine.createSpyObj('NavController', ['back']);
    dialogs = jasmine.createSpyObj('DialogHistoryService', ['push', 'closed']);
    const alerts = jasmine.createSpyObj('AlertController', ['create']);
    alerts.create.and.callFake(async (opts: any) => {
      confirmHandler = opts.buttons.find((b: any) => b.role === 'destructive')?.handler;
      return { present: () => Promise.resolve() } as any;
    });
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
        { provide: NavController, useValue: navCtrl },
        { provide: ToastService, useValue: jasmine.createSpyObj('ToastService', ['presentToast']) },
        { provide: AlertController, useValue: alerts },
        { provide: DialogHistoryService, useValue: dialogs },
      ],
    }).compileComponents();
  });

  describe('admin actions (Story 2)', () => {
    it('shows edit, pin and delete only when the viewer may manage it (US2 AC6)', () => {
      expect(render().querySelector('[data-test="detail-actions"]')).toBeNull();
      const el = render({ announcement: makeAnnouncement('a1', { canManage: true }) });
      expect(el.querySelector('[data-test="detail-actions"]')).not.toBeNull();
    });

    it('edits through the composer and shows the result (US2 AC3)', () => {
      render({ announcement: makeAnnouncement('a1', { canManage: true, commentCount: 2 }) });
      page.openComposer();
      expect(page.form).toEqual({ title: 'Title a1', content: 'Content a1' });
      expect(dialogs.push).toHaveBeenCalled();

      service.update.and.returnValue(of({
        announcement: makeAnnouncement('a1', { title: 'New', editedAt: '2026-12-09T00:00:00.000Z', canManage: true, commentCount: 2 }),
      }));
      page.form = { title: 'New', content: 'Content a1' };
      page.saveComposer();

      expect(page.announcement?.title).toBe('New');
      expect(page.announcement?.editedAt).not.toBeNull();
      expect(page.showComposer).toBeFalse();
    });

    it('pins and unpins', () => {
      render({ announcement: makeAnnouncement('a1', { canManage: true }) });
      service.setPinned.and.returnValue(of({ announcement: makeAnnouncement('a1', { pinned: true, pinnedAt: '2026-12-09T00:00:00.000Z', canManage: true }) }));
      page.togglePin();
      expect(service.setPinned).toHaveBeenCalledWith('a1', true);
      expect(page.announcement?.pinned).toBeTrue();
    });

    it('deletes after confirming and goes back (US2 AC5)', fakeAsync(() => {
      render({ announcement: makeAnnouncement('a1', { canManage: true }) });
      service.delete.and.returnValue(of({ success: true }));

      page.confirmDelete();
      flush();
      expect(service.delete).not.toHaveBeenCalled();
      confirmHandler!();
      flush();

      expect(service.delete).toHaveBeenCalledWith('a1');
      expect(navCtrl.back).toHaveBeenCalled();
    }));
  });

  describe('comments (Story 3)', () => {
    it('adds a comment at the end and updates the count (US3 AC2)', () => {
      render();
      service.addComment.and.returnValue(of({ comment: makeComment('k3', { text: 'In!', canDelete: true }), commentCount: 3 }));
      page.commentText = '  In!  ';

      page.sendComment();

      expect(service.addComment).toHaveBeenCalledWith('a1', 'In!');
      expect(page.comments.map((c) => c._id)).toEqual(['k1', 'k2', 'k3']);
      expect(page.announcement?.commentCount).toBe(3);
      expect(page.commentText).toBe('');
    });

    it('refuses an empty or too-long comment and keeps the text (US3 AC3)', () => {
      render();
      page.commentText = '   ';
      page.sendComment();
      expect(page.commentError).toBe('Write a comment first.');

      page.commentText = 'x'.repeat(501);
      page.sendComment();
      expect(page.commentError).toBe('Keep comments to 500 characters.');
      expect(page.commentText.length).toBe(501);
      expect(service.addComment).not.toHaveBeenCalled();
    });

    it('keeps the text and says why when sending fails (offline edge case)', () => {
      render();
      service.addComment.and.returnValue(throwError(() => ({ status: 0 })));
      page.commentText = 'hello';

      page.sendComment();

      expect(page.commentText).toBe('hello');
      expect(page.commentError).toContain('offline');
      expect(page.sendingComment).toBeFalse();
    });

    it('offers delete only on comments the viewer may delete (US3 AC4)', () => {
      const el = render();
      const buttons = Array.from(el.querySelectorAll('[data-test="comment"]')).map(
        (c) => !!c.querySelector('[data-test="comment-delete"]')
      );
      expect(buttons).toEqual([true, false]);
    });

    it('deletes a comment after confirming and updates the count (US3 AC4)', fakeAsync(() => {
      render();
      service.deleteComment.and.returnValue(of({ success: true, commentCount: 1 }));

      page.confirmDeleteComment(page.comments[0]);
      flush();
      confirmHandler!();
      flush();

      expect(service.deleteComment).toHaveBeenCalledWith('a1', 'k1');
      expect(page.comments.map((c) => c._id)).toEqual(['k2']);
      expect(page.announcement?.commentCount).toBe(1);
    }));
  });
});
