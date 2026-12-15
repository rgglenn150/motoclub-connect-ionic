import { Inject, Injectable, InjectionToken } from '@angular/core';

/**
 * Keeps a focused form field above the on-screen keyboard (spec 015).
 *
 * Ionic's own scroll assist guesses a 290 px keyboard; iPhone keyboards are taller, so
 * bottom fields stay covered. This measures the real keyboard with the Visual Viewport API,
 * pads the scroll area so the last field (and the button under it) can rise above it, and
 * scrolls only by what is still covered.
 */

/** The parts of `window` the service reads; a token so specs can pass a fake phone. */
export interface KeyboardWindow {
  innerHeight: number;
  visualViewport: VisualViewport | null;
}

export const KEYBOARD_WINDOW = new InjectionToken<KeyboardWindow>('KEYBOARD_WINDOW', {
  providedIn: 'root',
  factory: () => window,
});

/** An ion-content (or anything that scrolls the same way). */
export interface ScrollArea extends HTMLElement {
  scrollByPoint(x: number, y: number, duration: number): Promise<void>;
}

/** Wait this long for the keyboard when no viewport resize arrives. */
const KEYBOARD_WAIT_MS = 350;
/** Extra room under the field and under the last element. */
const FIELD_MARGIN_PX = 12;
const PADDING_EXTRA_PX = 16;
const SCROLL_MS = 200;

/** Padding the scroll area had before any session, and how many sessions are using it. */
interface PaddingState {
  base: string;
  sessions: number;
}

@Injectable({ providedIn: 'root' })
export class KeyboardAssistService {
  private padding = new WeakMap<HTMLElement, PaddingState>();

  constructor(@Inject(KEYBOARD_WINDOW) private win: KeyboardWindow) {}

  /** Height of the layout hidden below the visual viewport (the keyboard), in px. */
  overlap(): number {
    const vv = this.win.visualViewport;
    if (!vv) return 0;
    return Math.max(0, Math.round(this.win.innerHeight - (vv.height + vv.offsetTop)));
  }

  /**
   * Keep `item` visible inside `content` while the keyboard is open.
   * Returns a cleanup that stops listening; the padding goes back to what it was once the
   * last session on `content` is released. Start the next field's session before releasing
   * the previous one, so moving between fields keeps the padding and doesn't jump.
   */
  keepInView(item: HTMLElement, content: ScrollArea): () => void {
    const vv = this.win.visualViewport;
    const state = this.padding.get(content) ?? { base: content.style.getPropertyValue('--padding-bottom'), sessions: 0 };
    state.sessions++;
    this.padding.set(content, state);
    let released = false;

    const adjust = () => {
      if (released) return;
      const overlap = this.overlap();
      if (overlap > 0) {
        content.style.setProperty('--padding-bottom', `${overlap + PADDING_EXTRA_PX}px`);
      } else {
        this.restore(content, state.base);
      }

      const itemRect = item.getBoundingClientRect();
      const contentRect = content.getBoundingClientRect();
      const visibleBottom = Math.min(contentRect.bottom, this.win.innerHeight - overlap);
      let delta = 0;
      if (itemRect.bottom > visibleBottom) {
        delta = itemRect.bottom - visibleBottom + FIELD_MARGIN_PX;
      } else if (itemRect.top < contentRect.top) {
        delta = itemRect.top - contentRect.top - FIELD_MARGIN_PX;
      }
      if (delta !== 0) {
        content.scrollByPoint(0, delta, SCROLL_MS);
      }
    };

    // First adjustment: when the keyboard has opened (resize) or after the fallback wait.
    let firstDone = false;
    const first = () => {
      if (firstDone) return;
      firstDone = true;
      clearTimeout(timer);
      adjust();
    };
    const timer = setTimeout(first, KEYBOARD_WAIT_MS);
    const onResize = () => (firstDone ? adjust() : first());
    vv?.addEventListener('resize', onResize);

    return () => {
      if (released) return;
      released = true;
      clearTimeout(timer);
      vv?.removeEventListener('resize', onResize);
      state.sessions--;
      if (state.sessions === 0) {
        this.restore(content, state.base);
        this.padding.delete(content);
      }
    };
  }

  private restore(content: HTMLElement, originalPadding: string) {
    if (originalPadding) {
      content.style.setProperty('--padding-bottom', originalPadding);
    } else {
      content.style.removeProperty('--padding-bottom');
    }
  }
}
