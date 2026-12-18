import { Component, EventEmitter, Input, OnDestroy, Output } from '@angular/core';
import { KeyboardAssistService, ScrollArea } from 'src/app/service/keyboard-assist.service';
import {
  ANNOUNCEMENT_CONTENT_MAX,
  ANNOUNCEMENT_TITLE_MAX,
  AnnouncementInput,
} from 'src/app/models/announcement.model';

/** The message for an invalid announcement form, or null (spec 017 FR-006). */
export function announcementFormError(form: AnnouncementInput): string | null {
  const title = form.title.trim();
  const content = form.content.trim();
  if (!title) return 'Add a title.';
  if (title.length > ANNOUNCEMENT_TITLE_MAX) return `Keep the title to ${ANNOUNCEMENT_TITLE_MAX} characters.`;
  if (!content) return 'Add the announcement text.';
  if (content.length > ANNOUNCEMENT_CONTENT_MAX) return `Keep the text to ${ANNOUNCEMENT_CONTENT_MAX} characters.`;
  return null;
}

/** A user-facing reason for a failed request. */
export function requestErrorMessage(err: any, fallback: string): string {
  if (err?.status === 0) return "You're offline. Your text is kept: try again when you're back online.";
  return err?.error?.message || fallback;
}

/**
 * The post / edit dialog for an announcement (spec 017 Story 2). The host owns
 * the form, saving and Back handling; this keeps the focused field above the
 * keyboard (spec 015 service).
 */
@Component({
  selector: 'app-announcement-composer',
  templateUrl: './announcement-composer.component.html',
  styleUrls: ['./announcement-composer.component.scss'],
})
export class AnnouncementComposerComponent implements OnDestroy {
  @Input() isOpen = false;
  @Input() editing = false;
  @Input() form: AnnouncementInput = { title: '', content: '' };
  @Input() error: string | null = null;
  @Input() saving = false;
  @Output() save = new EventEmitter<void>();
  @Output() dismiss = new EventEmitter<void>();

  readonly titleMax = ANNOUNCEMENT_TITLE_MAX;
  readonly contentMax = ANNOUNCEMENT_CONTENT_MAX;
  private releaseKeyboard: (() => void) | null = null;
  private blurTimer: ReturnType<typeof setTimeout> | null = null;

  constructor(private keyboardAssist: KeyboardAssistService) {}

  onFieldFocus(ev: Event) {
    const target = ev.target as HTMLElement | null;
    const item = target?.closest('ion-item') as HTMLElement | null;
    const content = target?.closest('ion-content') as ScrollArea | null;
    if (!item || !content) return;
    this.clearBlurTimer();
    const previous = this.releaseKeyboard;
    this.releaseKeyboard = this.keyboardAssist.keepInView(item, content);
    previous?.();
  }

  onFieldBlur() {
    this.clearBlurTimer();
    this.blurTimer = setTimeout(() => this.endKeyboardAssist(), 150);
  }

  ngOnDestroy() {
    this.endKeyboardAssist();
  }

  private endKeyboardAssist() {
    this.clearBlurTimer();
    this.releaseKeyboard?.();
    this.releaseKeyboard = null;
  }

  private clearBlurTimer() {
    if (this.blurTimer) clearTimeout(this.blurTimer);
    this.blurTimer = null;
  }
}
