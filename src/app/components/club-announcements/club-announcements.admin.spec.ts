import { ComponentFixture, TestBed, fakeAsync, flush } from '@angular/core/testing';
import { FormsModule } from '@angular/forms';
import { Router } from '@angular/router';
import { AlertController, IonicModule } from '@ionic/angular';
import { Subject as RxSubject, of, throwError } from 'rxjs';
import { ClubAnnouncementsComponent } from './club-announcements.component';
import { AnnouncementComposerComponent } from './announcement-composer.component';
import { AnnouncementChange, AnnouncementService } from 'src/app/service/announcement.service';
import { ToastService } from 'src/app/service/utils/toast.service';
import { DialogHistoryService } from 'src/app/service/dialog-history.service';
import { makeAnnouncement, makeFeedPage } from 'src/app/testing/announcement-fixtures';

// Spec 017 Story 2: admins post, edit, pin and delete from the Feed tab.
describe('ClubAnnouncementsComponent admin actions (spec 017)', () => {
  let fixture: ComponentFixture<ClubAnnouncementsComponent>;
  let component: ClubAnnouncementsComponent;
  let service: jasmine.SpyObj<AnnouncementService>;
  let toast: jasmine.SpyObj<ToastService>;
  let alerts: jasmine.SpyObj<AlertController>;
  let dialogs: jasmine.SpyObj<DialogHistoryService>;
  let confirmHandler: (() => void) | undefined;
  const changes = new RxSubject<AnnouncementChange>();

  const render = (isAdmin = true) => {
    fixture = TestBed.createComponent(ClubAnnouncementsComponent);
    component = fixture.componentInstance;
    fixture.componentRef.setInput('clubId', 'c1');
    fixture.componentRef.setInput('isMember', true);
    fixture.componentRef.setInput('isAdmin', isAdmin);
    fixture.detectChanges();
    return fixture.nativeElement as HTMLElement;
  };

  beforeEach(async () => {
    service = jasmine.createSpyObj('AnnouncementService', ['getFeed', 'create', 'update', 'setPinned', 'delete'], {
      changes$: changes.asObservable(),
    });
    toast = jasmine.createSpyObj('ToastService', ['presentToast']);
    dialogs = jasmine.createSpyObj('DialogHistoryService', ['push', 'closed']);
    alerts = jasmine.createSpyObj('AlertController', ['create']);
    alerts.create.and.callFake(async (opts: any) => {
      confirmHandler = opts.buttons.find((b: any) => b.role === 'destructive')?.handler;
      return { present: () => Promise.resolve() } as any;
    });
    service.getFeed.and.returnValue(of(makeFeedPage({
      pinned: [makeAnnouncement('p1', { pinned: true, pinnedAt: '2026-12-05T00:00:00.000Z', canManage: true })],
      announcements: [
        makeAnnouncement('a2', { createdAt: '2026-12-02T00:00:00.000Z', canManage: true }),
        makeAnnouncement('a1', { createdAt: '2026-12-01T00:00:00.000Z', canManage: true }),
      ],
    })));

    await TestBed.configureTestingModule({
      declarations: [ClubAnnouncementsComponent, AnnouncementComposerComponent],
      imports: [IonicModule.forRoot(), FormsModule],
      providers: [
        { provide: AnnouncementService, useValue: service },
        { provide: Router, useValue: jasmine.createSpyObj('Router', ['navigate']) },
        { provide: ToastService, useValue: toast },
        { provide: AlertController, useValue: alerts },
        { provide: DialogHistoryService, useValue: dialogs },
      ],
    }).compileComponents();
  });

  it('offers posting and item actions to admins only (US2 AC6)', () => {
    expect(render(true).querySelector('[data-test="new-announcement"]')).not.toBeNull();
    expect(fixture.nativeElement.querySelectorAll('[data-test="announcement-actions"]').length).toBe(3);

    service.getFeed.and.returnValue(of(makeFeedPage({ announcements: [makeAnnouncement('a1')] })));
    const el = render(false);
    expect(el.querySelector('[data-test="new-announcement"]')).toBeNull();
    expect(el.querySelector('[data-test="announcement-actions"]')).toBeNull();
  });

  it('opens the composer with Back support, and posts to the top of the unpinned list (US2 AC1)', () => {
    render();
    component.openComposer();
    expect(component.showComposer).toBeTrue();
    expect(dialogs.push).toHaveBeenCalledWith(jasmine.objectContaining({ id: 'announcement-composer' }));

    service.create.and.returnValue(of({ announcement: makeAnnouncement('new', { title: 'Ride Sunday' }) }));
    component.form = { title: '  Ride Sunday ', content: ' Meet at 6 ' };
    component.saveComposer();

    expect(service.create).toHaveBeenCalledWith('c1', { title: 'Ride Sunday', content: 'Meet at 6' });
    expect(component.announcements.map((a) => a._id)).toEqual(['new', 'a2', 'a1']);
    expect(component.showComposer).toBeFalse();
    expect(dialogs.closed).toHaveBeenCalledWith('announcement-composer');
  });

  it('checks the form before posting and keeps what was typed (US2 AC2, FR-006)', () => {
    render();
    component.openComposer();
    const cases: [{ title: string; content: string }, string][] = [
      [{ title: '  ', content: 'x' }, 'Add a title.'],
      [{ title: 'x'.repeat(121), content: 'x' }, 'Keep the title to 120 characters.'],
      [{ title: 'x', content: '' }, 'Add the announcement text.'],
      [{ title: 'x', content: 'y'.repeat(2001) }, 'Keep the text to 2000 characters.'],
    ];
    for (const [form, message] of cases) {
      component.form = { ...form };
      component.saveComposer();
      expect(component.composerError).toBe(message);
      expect(component.form).toEqual(form);
    }
    expect(service.create).not.toHaveBeenCalled();
    expect(component.showComposer).toBeTrue();
  });

  it('keeps the composer open with the text and the reason when posting fails', () => {
    render();
    component.openComposer();
    component.form = { title: 'T', content: 'C' };
    service.create.and.returnValue(throwError(() => ({ status: 0 })));

    component.saveComposer();

    expect(component.showComposer).toBeTrue();
    expect(component.form).toEqual({ title: 'T', content: 'C' });
    expect(component.composerError).toContain('offline');
    expect(component.saving).toBeFalse();
  });

  it('edits in place, showing it as edited (US2 AC3)', () => {
    render();
    component.openComposer(component.announcements[1]);
    expect(component.form).toEqual({ title: 'Title a1', content: 'Content a1' });

    service.update.and.returnValue(of({
      announcement: makeAnnouncement('a1', { title: 'Changed', editedAt: '2026-12-06T00:00:00.000Z', canManage: true }),
    }));
    component.form = { title: 'Changed', content: 'Content a1' };
    component.saveComposer();

    expect(service.update).toHaveBeenCalledWith('a1', { title: 'Changed', content: 'Content a1' });
    expect(component.announcements.map((a) => a.title)).toEqual(['Title a2', 'Changed']);
    expect(component.announcements[1].editedAt).not.toBeNull();
  });

  it('pins to the top of the pinned group and unpins back into date order (US2 AC4)', () => {
    render();
    service.setPinned.and.returnValue(of({
      announcement: makeAnnouncement('a1', { pinned: true, pinnedAt: '2026-12-07T00:00:00.000Z', canManage: true, createdAt: '2026-12-01T00:00:00.000Z' }),
    }));
    component.togglePin(component.announcements[1]);
    expect(component.pinned.map((a) => a._id)).toEqual(['a1', 'p1']);
    expect(component.announcements.map((a) => a._id)).toEqual(['a2']);

    service.setPinned.and.returnValue(of({
      announcement: makeAnnouncement('a1', { canManage: true, createdAt: '2026-12-01T00:00:00.000Z' }),
    }));
    component.togglePin(component.pinned[0]);
    expect(component.pinned.map((a) => a._id)).toEqual(['p1']);
    expect(component.announcements.map((a) => a._id)).toEqual(['a2', 'a1']);
  });

  it('deletes only after confirming (US2 AC5)', fakeAsync(() => {
    render();
    service.delete.and.returnValue(of({ success: true }));

    component.confirmDelete(component.announcements[0]);
    flush();
    expect(service.delete).not.toHaveBeenCalled();

    confirmHandler!();
    flush();
    expect(service.delete).toHaveBeenCalledWith('a2');
    expect(component.announcements.map((a) => a._id)).toEqual(['a1']);
  }));

  it('tells the admin when an action fails and changes nothing', () => {
    render();
    service.setPinned.and.returnValue(throwError(() => ({ status: 500 })));

    component.togglePin(component.announcements[0]);

    expect(toast.presentToast).toHaveBeenCalled();
    expect(component.pinned.map((a) => a._id)).toEqual(['p1']);
    expect(component.announcements.map((a) => a._id)).toEqual(['a2', 'a1']);
  });
});
