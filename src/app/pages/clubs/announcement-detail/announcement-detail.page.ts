import { Component, OnInit, Optional } from '@angular/core';
import { ActivatedRoute, Router } from '@angular/router';
import { AlertController, IonRouterOutlet, NavController } from '@ionic/angular';
import { AnnouncementService } from 'src/app/service/announcement.service';
import { ToastService } from 'src/app/service/utils/toast.service';
import { DialogHistoryService } from 'src/app/service/dialog-history.service';
import { KeyboardAssistService, ScrollArea } from 'src/app/service/keyboard-assist.service';
import {
  ANNOUNCEMENT_COMMENT_MAX,
  Announcement,
  AnnouncementComment,
  AnnouncementInput,
} from 'src/app/models/announcement.model';
import {
  announcementFormError,
  requestErrorMessage,
} from 'src/app/components/club-announcements/announcement-composer.component';
import { DialogHost } from 'src/app/guards/close-dialogs.guard';

const COMPOSER_ID = 'announcement-detail-composer';

/**
 * One club announcement with all its comments (spec 017). Opened from the
 * club Feed tab and from announcement notifications (FR-011).
 */
@Component({
  selector: 'app-announcement-detail',
  templateUrl: './announcement-detail.page.html',
  styleUrls: ['./announcement-detail.page.scss'],
})
export class AnnouncementDetailPage implements OnInit, DialogHost {
  clubId = '';
  announcementId = '';
  announcement: Announcement | null = null;
  comments: AnnouncementComment[] = [];
  loading = false;
  /** Deleted, or the viewer is no longer a member (FR-008, US4 AC4). */
  unavailable = false;
  error: string | null = null;

  // Comments (Story 3)
  readonly commentMax = ANNOUNCEMENT_COMMENT_MAX;
  commentText = '';
  commentError: string | null = null;
  sendingComment = false;

  // Edit composer (admins, Story 2)
  showComposer = false;
  form: AnnouncementInput = { title: '', content: '' };
  composerError: string | null = null;
  saving = false;

  private releaseKeyboard: (() => void) | null = null;

  constructor(
    private route: ActivatedRoute,
    private router: Router,
    private navCtrl: NavController,
    private announcementService: AnnouncementService,
    private alertController: AlertController,
    private toastService: ToastService,
    private dialogHistory: DialogHistoryService,
    private keyboardAssist: KeyboardAssistService,
    @Optional() private routerOutlet: IonRouterOutlet | null = null,
  ) {}

  ngOnInit() {
    this.clubId = this.route.snapshot.paramMap.get('clubId') || '';
    this.announcementId = this.route.snapshot.paramMap.get('announcementId') || '';
    this.load();
  }

  load() {
    this.loading = true;
    this.error = null;
    this.unavailable = false;
    this.announcementService.getAnnouncement(this.announcementId).subscribe({
      next: ({ announcement, comments }) => {
        this.announcement = announcement;
        this.comments = comments;
        this.loading = false;
      },
      error: (err) => {
        this.loading = false;
        this.announcement = null;
        if (err?.status === 404 || err?.status === 403) {
          this.unavailable = true;
        } else {
          this.error = err?.status === 0 ? "You're offline. Check your connection." : "Couldn't load this announcement.";
        }
      },
    });
  }

  /** Back to where the viewer came from, or the club when opened directly (e.g. from a notification). */
  goBack() {
    if (!this.routerOutlet || this.routerOutlet.canGoBack()) {
      this.navCtrl.back();
      return;
    }
    this.router.navigate(['/clubs', this.clubId], { replaceUrl: true });
  }

  // --- Comments (Story 3) ---

  sendComment() {
    if (this.sendingComment || !this.announcement) return;
    const text = this.commentText.trim();
    if (!text) {
      this.commentError = 'Write a comment first.';
      return;
    }
    if (text.length > ANNOUNCEMENT_COMMENT_MAX) {
      this.commentError = `Keep comments to ${ANNOUNCEMENT_COMMENT_MAX} characters.`;
      return;
    }
    this.commentError = null;
    this.sendingComment = true;
    this.announcementService.addComment(this.announcement._id, text).subscribe({
      next: ({ comment, commentCount }) => {
        this.sendingComment = false;
        this.comments = [...this.comments, comment];
        this.setCommentCount(commentCount);
        this.commentText = '';
      },
      error: (err) => {
        this.sendingComment = false;
        this.commentError = requestErrorMessage(err, "Couldn't send your comment. Try again.");
      },
    });
  }

  async confirmDeleteComment(comment: AnnouncementComment) {
    const alert = await this.alertController.create({
      header: 'Delete comment?',
      buttons: [
        { text: 'Cancel', role: 'cancel' },
        { text: 'Delete', role: 'destructive', handler: () => this.deleteComment(comment) },
      ],
    });
    await alert.present();
  }

  private deleteComment(comment: AnnouncementComment) {
    if (!this.announcement) return;
    this.announcementService.deleteComment(this.announcement._id, comment._id).subscribe({
      next: ({ commentCount }) => {
        this.comments = this.comments.filter((c) => c._id !== comment._id);
        this.setCommentCount(commentCount);
      },
      error: (err) => this.toastService.presentToast(requestErrorMessage(err, "Couldn't delete the comment."), 'top', 3000),
    });
  }

  private setCommentCount(commentCount: number) {
    if (this.announcement) this.announcement = { ...this.announcement, commentCount };
  }

  /** Keeps the comment box above the keyboard (spec 015 service). */
  onCommentFocus(ev: Event) {
    const target = ev.target as HTMLElement | null;
    const item = target?.closest('ion-item') as HTMLElement | null;
    const content = target?.closest('ion-content') as ScrollArea | null;
    if (!item || !content) return;
    this.releaseKeyboard?.();
    this.releaseKeyboard = this.keyboardAssist.keepInView(item, content);
  }

  onCommentBlur() {
    this.releaseKeyboard?.();
    this.releaseKeyboard = null;
  }

  // --- Admin actions (Story 2). The backend checks every one (constitution VI). ---

  openComposer() {
    if (!this.announcement) return;
    this.form = { title: this.announcement.title, content: this.announcement.content };
    this.composerError = null;
    this.showComposer = true;
    this.dialogHistory.push({
      id: COMPOSER_ID,
      onBack: () => {
        this.showComposer = false;
        return true;
      },
    });
  }

  closeComposer() {
    if (!this.showComposer) return;
    this.showComposer = false;
    this.dialogHistory.closed(COMPOSER_ID);
  }

  saveComposer() {
    if (this.saving || !this.announcement) return;
    this.composerError = announcementFormError(this.form);
    if (this.composerError) return;
    this.saving = true;
    this.announcementService
      .update(this.announcement._id, { title: this.form.title.trim(), content: this.form.content.trim() })
      .subscribe({
        next: ({ announcement }) => {
          this.saving = false;
          this.announcement = announcement;
          this.closeComposer();
        },
        error: (err) => {
          this.saving = false;
          this.composerError = requestErrorMessage(err, "Couldn't save the announcement. Try again.");
        },
      });
  }

  togglePin() {
    if (!this.announcement) return;
    this.announcementService.setPinned(this.announcement._id, !this.announcement.pinned).subscribe({
      next: ({ announcement }) => (this.announcement = announcement),
      error: (err) => this.toastService.presentToast(requestErrorMessage(err, "Couldn't change the pin."), 'top', 3000),
    });
  }

  async confirmDelete() {
    const alert = await this.alertController.create({
      header: 'Delete announcement?',
      message: 'It and its comments will be gone for everyone.',
      buttons: [
        { text: 'Cancel', role: 'cancel' },
        { text: 'Delete', role: 'destructive', handler: () => this.deleteAnnouncement() },
      ],
    });
    await alert.present();
  }

  private deleteAnnouncement() {
    if (!this.announcement) return;
    this.announcementService.delete(this.announcement._id).subscribe({
      next: () => this.goBack(),
      error: (err) =>
        this.toastService.presentToast(requestErrorMessage(err, "Couldn't delete the announcement."), 'top', 3000),
    });
  }

  /** closeDialogsGuard: no composer left behind when the page is left (spec 008 R7). */
  async closeDialogs() {
    this.showComposer = false;
    this.dialogHistory.reset();
    return this.dialogHistory.dismissPrompts();
  }

  trackById(_: number, item: { _id: string }) {
    return item._id;
  }
}
