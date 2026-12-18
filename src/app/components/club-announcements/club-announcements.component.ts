import { Component, Input, OnChanges, OnDestroy, OnInit, SimpleChanges } from '@angular/core';
import { Subscription } from 'rxjs';
import { Router } from '@angular/router';
import { AlertController } from '@ionic/angular';
import { AnnouncementChange, AnnouncementService } from 'src/app/service/announcement.service';
import { ToastService } from 'src/app/service/utils/toast.service';
import { DialogHistoryService } from 'src/app/service/dialog-history.service';
import { Announcement, AnnouncementInput } from 'src/app/models/announcement.model';
import { announcementFormError, requestErrorMessage } from './announcement-composer.component';

const COMPOSER_ID = 'announcement-composer';

/** Long announcements are trimmed in the feed with a "more" link (spec edge case). */
export const FEED_PREVIEW_CHARS = 280;

/**
 * The club Feed tab's announcements (spec 017): pinned first, then the rest,
 * paged. Renders nothing and fetches nothing for non-members (risk F4).
 */
@Component({
  selector: 'app-club-announcements',
  templateUrl: './club-announcements.component.html',
  styleUrls: ['./club-announcements.component.scss'],
})
export class ClubAnnouncementsComponent implements OnInit, OnChanges, OnDestroy {
  @Input() clubId = '';
  @Input() isMember = false;
  @Input() isAdmin = false;

  pinned: Announcement[] = [];
  announcements: Announcement[] = [];
  nextCursor: string | null = null;
  loading = false;
  loadingMore = false;
  error: string | null = null;
  loadMoreError = false;
  expanded = new Set<string>();

  // Composer (admins, Story 2)
  showComposer = false;
  editingId: string | null = null;
  form: AnnouncementInput = { title: '', content: '' };
  composerError: string | null = null;
  saving = false;

  private changesSub?: Subscription;

  constructor(
    private announcementService: AnnouncementService,
    private router: Router,
    private alertController: AlertController,
    private toastService: ToastService,
    private dialogHistory: DialogHistoryService,
  ) {}

  ngOnInit() {
    // Edits, pins, deletes and comments made on the announcement page (Ionic keeps this view alive).
    this.changesSub = this.announcementService.changes$.subscribe((change) => this.applyChange(change));
  }

  ngOnDestroy() {
    this.changesSub?.unsubscribe();
  }

  ngOnChanges(changes: SimpleChanges) {
    if ((changes['clubId'] || changes['isMember']) && this.clubId && this.isMember) {
      this.load();
    }
  }

  get isEmpty(): boolean {
    return !this.loading && !this.error && this.pinned.length === 0 && this.announcements.length === 0;
  }

  load() {
    this.loading = true;
    this.error = null;
    this.announcementService.getFeed(this.clubId).subscribe({
      next: (page) => {
        this.pinned = page.pinned;
        this.announcements = page.announcements;
        this.nextCursor = page.nextCursor;
        this.loading = false;
      },
      error: (err) => {
        this.loading = false;
        this.error = err?.status === 0 ? "You're offline. Check your connection." : "Couldn't load announcements.";
      },
    });
  }

  loadMore() {
    if (!this.nextCursor || this.loadingMore) return;
    this.loadingMore = true;
    this.loadMoreError = false;
    this.announcementService.getFeed(this.clubId, this.nextCursor).subscribe({
      next: (page) => {
        // Pinning while someone scrolls can move an item between pages (risk F3).
        const shown = new Set([...this.pinned, ...this.announcements].map((a) => a._id));
        this.announcements = [...this.announcements, ...page.announcements.filter((a) => !shown.has(a._id))];
        this.nextCursor = page.nextCursor;
        this.loadingMore = false;
      },
      error: () => {
        this.loadingMore = false;
        this.loadMoreError = true;
      },
    });
  }

  open(announcement: Announcement) {
    this.router.navigate(['/clubs', this.clubId, 'announcement', announcement._id]);
  }

  isLong(announcement: Announcement): boolean {
    return announcement.content.length > FEED_PREVIEW_CHARS;
  }

  preview(announcement: Announcement): string {
    if (!this.isLong(announcement) || this.expanded.has(announcement._id)) return announcement.content;
    return `${announcement.content.slice(0, FEED_PREVIEW_CHARS).trimEnd()}…`;
  }

  expand(announcement: Announcement, event: Event) {
    event.stopPropagation();
    this.expanded.add(announcement._id);
  }

  // --- Admin actions (Story 2). The backend checks every one (constitution VI). ---

  openComposer(announcement?: Announcement) {
    this.editingId = announcement?._id ?? null;
    this.form = announcement ? { title: announcement.title, content: announcement.content } : { title: '', content: '' };
    this.composerError = null;
    this.showComposer = true;
    // Back closes the composer instead of leaving the club page (spec 008 pattern).
    this.dialogHistory.push({
      id: COMPOSER_ID,
      onBack: () => {
        this.showComposer = false;
        return true;
      },
    });
  }

  /** Closed by its close button, by dismissing, or after saving. */
  closeComposer() {
    if (!this.showComposer) return;
    this.showComposer = false;
    this.dialogHistory.closed(COMPOSER_ID);
  }

  saveComposer() {
    if (this.saving) return;
    this.composerError = announcementFormError(this.form);
    if (this.composerError) return;

    const input = { title: this.form.title.trim(), content: this.form.content.trim() };
    const request = this.editingId
      ? this.announcementService.update(this.editingId, input)
      : this.announcementService.create(this.clubId, input);

    this.saving = true;
    request.subscribe({
      next: ({ announcement }) => {
        this.saving = false;
        if (this.editingId) {
          this.replace(announcement);
        } else {
          this.announcements = [announcement, ...this.announcements];
        }
        this.closeComposer();
      },
      error: (err) => {
        this.saving = false;
        this.composerError = requestErrorMessage(err, "Couldn't save the announcement. Try again.");
      },
    });
  }

  togglePin(announcement: Announcement) {
    this.announcementService.setPinned(announcement._id, !announcement.pinned).subscribe({
      next: ({ announcement: updated }) => {
        this.place(updated);
      },
      error: (err) => this.toastService.presentToast(requestErrorMessage(err, "Couldn't change the pin."), 'top', 3000),
    });
  }

  async confirmDelete(announcement: Announcement) {
    const alert = await this.alertController.create({
      header: 'Delete announcement?',
      message: 'It and its comments will be gone for everyone.',
      buttons: [
        { text: 'Cancel', role: 'cancel' },
        { text: 'Delete', role: 'destructive', handler: () => this.delete(announcement) },
      ],
    });
    await alert.present();
  }

  private delete(announcement: Announcement) {
    this.announcementService.delete(announcement._id).subscribe({
      next: () => this.remove(announcement._id),
      error: (err) =>
        this.toastService.presentToast(requestErrorMessage(err, "Couldn't delete the announcement."), 'top', 3000),
    });
  }

  /** Applying the same change twice gives the same result (the feed's own actions also emit one). */
  applyChange(change: AnnouncementChange) {
    switch (change.type) {
      case 'saved':
        if (this.find(change.announcement._id)) this.place(change.announcement);
        break;
      case 'deleted':
        this.remove(change.announcementId);
        break;
      case 'commentAdded':
        this.patch(change.announcementId, (a) => ({
          ...a,
          commentCount: change.commentCount,
          latestComments: [...a.latestComments.filter((c) => c._id !== change.comment._id), change.comment].slice(-3),
        }));
        break;
      case 'commentDeleted':
        this.patch(change.announcementId, (a) => ({
          ...a,
          commentCount: change.commentCount,
          latestComments: a.latestComments.filter((c) => c._id !== change.commentId),
        }));
        break;
    }
  }

  private find(id: string): Announcement | undefined {
    return [...this.pinned, ...this.announcements].find((a) => a._id === id);
  }

  private patch(id: string, update: (a: Announcement) => Announcement) {
    const apply = (list: Announcement[]) => list.map((a) => (a._id === id ? update(a) : a));
    this.pinned = apply(this.pinned);
    this.announcements = apply(this.announcements);
  }

  /** Puts an announcement where it belongs after a pin change or an edit. */
  private place(updated: Announcement) {
    this.remove(updated._id);
    if (updated.pinned) {
      const index = this.pinned.findIndex((a) => (a.pinnedAt ?? '') < (updated.pinnedAt ?? ''));
      const at = index < 0 ? this.pinned.length : index;
      this.pinned = [...this.pinned.slice(0, at), updated, ...this.pinned.slice(at)];
    } else {
      this.insertUnpinned(updated);
    }
  }

  private replace(updated: Announcement) {
    const swap = (list: Announcement[]) => list.map((a) => (a._id === updated._id ? updated : a));
    this.pinned = swap(this.pinned);
    this.announcements = swap(this.announcements);
  }

  private remove(id: string) {
    this.pinned = this.pinned.filter((a) => a._id !== id);
    this.announcements = this.announcements.filter((a) => a._id !== id);
  }

  /** Back into date order; if it's older than everything loaded so far, a later page brings it. */
  private insertUnpinned(announcement: Announcement) {
    const index = this.announcements.findIndex((a) => a.createdAt < announcement.createdAt);
    if (index < 0 && this.nextCursor) return;
    const at = index < 0 ? this.announcements.length : index;
    this.announcements = [...this.announcements.slice(0, at), announcement, ...this.announcements.slice(at)];
  }

  trackById(_: number, announcement: Announcement) {
    return announcement._id;
  }
}
