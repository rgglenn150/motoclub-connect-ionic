import { TestBed, fakeAsync, tick } from '@angular/core/testing';
import { KeyboardAssistService, KEYBOARD_WINDOW, KeyboardWindow } from './keyboard-assist.service';

/** A window whose visual viewport the spec controls, like a phone opening its keyboard. */
class FakeViewport extends EventTarget {
  height = 800;
  offsetTop = 0;
  /** The keyboard opens (or closes): the visual viewport shrinks (or grows) and fires resize. */
  keyboard(px: number) {
    this.height = 800 - px;
    this.dispatchEvent(new Event('resize'));
  }
}

/** Box helpers: a stand-in for an ion-item and its ion-content. */
function box(top: number, bottom: number): HTMLElement {
  const el = document.createElement('div');
  el.getBoundingClientRect = () => ({ top, bottom, left: 0, right: 0, width: 0, height: bottom - top, x: 0, y: top, toJSON: () => ({}) });
  return el;
}

function content(top: number, bottom: number) {
  const el = box(top, bottom) as HTMLElement & { scrollByPoint: jasmine.Spy };
  el.scrollByPoint = jasmine.createSpy('scrollByPoint').and.returnValue(Promise.resolve());
  return el;
}

describe('KeyboardAssistService (spec 015)', () => {
  let vv: FakeViewport;
  let win: KeyboardWindow;
  let service: KeyboardAssistService;

  function setup(withViewport = true) {
    vv = new FakeViewport();
    win = { innerHeight: 800, visualViewport: withViewport ? (vv as unknown as VisualViewport) : null };
    TestBed.configureTestingModule({ providers: [{ provide: KEYBOARD_WINDOW, useValue: win }] });
    service = TestBed.inject(KeyboardAssistService);
  }

  describe('overlap()', () => {
    it('is the part of the layout below the visual viewport', () => {
      setup();
      vv.height = 450;
      vv.offsetTop = 50;
      expect(service.overlap()).toBe(300);
    });

    it('is never negative', () => {
      setup();
      vv.height = 900;
      expect(service.overlap()).toBe(0);
    });

    it('is 0 when the browser has no visual viewport', () => {
      setup(false);
      expect(service.overlap()).toBe(0);
    });
  });

  describe('keepInView()', () => {
    it('waits for the keyboard, pads the content and lifts a covered field above it (FR-001, FR-003)', fakeAsync(() => {
      setup();
      const scroller = content(40, 760);
      const item = box(600, 660); // a bottom field

      service.keepInView(item, scroller);
      expect(scroller.scrollByPoint).not.toHaveBeenCalled(); // nothing before the keyboard opens

      vv.keyboard(350); // visible bottom is now 450
      tick();

      expect(scroller.style.getPropertyValue('--padding-bottom')).toBe('366px'); // overlap 350 + 16
      expect(scroller.scrollByPoint).toHaveBeenCalledOnceWith(0, 660 - 450 + 12, 200);
    }));

    it('falls back to 350 ms when no resize comes', fakeAsync(() => {
      setup();
      const scroller = content(40, 760);
      vv.height = 450; // keyboard already open, no further resize
      service.keepInView(box(600, 660), scroller);

      tick(349);
      expect(scroller.scrollByPoint).not.toHaveBeenCalled();
      tick(1);
      expect(scroller.scrollByPoint).toHaveBeenCalledOnceWith(0, 222, 200);
    }));

    it('does not move a field that is already visible (FR-006, US1 AC3)', fakeAsync(() => {
      setup();
      const scroller = content(40, 760);
      service.keepInView(box(120, 180), scroller); // a top field
      vv.keyboard(350);
      tick();

      expect(scroller.scrollByPoint).not.toHaveBeenCalled();
    }));

    it('changes nothing on a device without an on-screen keyboard (FR-006)', fakeAsync(() => {
      setup();
      const scroller = content(40, 760);
      service.keepInView(box(600, 660), scroller);
      tick(350);

      expect(scroller.scrollByPoint).not.toHaveBeenCalled();
      expect(scroller.style.getPropertyValue('--padding-bottom')).toBe('');
    }));

    it('brings a field above the content top back into view', fakeAsync(() => {
      setup();
      const scroller = content(40, 760);
      service.keepInView(box(10, 70), scroller);
      vv.keyboard(350);
      tick();

      expect(scroller.scrollByPoint).toHaveBeenCalledOnceWith(0, 10 - 40 - 12, 200);
    }));

    it('runs again when the viewport changes later, e.g. rotation (edge case)', fakeAsync(() => {
      setup();
      const scroller = content(40, 760);
      service.keepInView(box(600, 660), scroller);
      vv.keyboard(350);
      tick();
      vv.keyboard(400);
      tick();

      expect(scroller.scrollByPoint).toHaveBeenCalledTimes(2);
      expect(scroller.style.getPropertyValue('--padding-bottom')).toBe('416px');
    }));
  });

  describe('cleanup (plan risk F3)', () => {
    it('restores the original padding and stops listening', fakeAsync(() => {
      setup();
      const scroller = content(40, 760);
      scroller.style.setProperty('--padding-bottom', '8px');
      const release = service.keepInView(box(600, 660), scroller);
      vv.keyboard(350);
      tick();

      release();
      expect(scroller.style.getPropertyValue('--padding-bottom')).toBe('8px');

      vv.keyboard(300);
      tick(400);
      expect(scroller.scrollByPoint).toHaveBeenCalledTimes(1);
    }));

    it('removes the padding it added when there was none before', fakeAsync(() => {
      setup();
      const scroller = content(40, 760);
      const release = service.keepInView(box(600, 660), scroller);
      vv.keyboard(350);
      tick();
      release();

      expect(scroller.style.getPropertyValue('--padding-bottom')).toBe('');
    }));

    it('keeps the padding while moving to the next field, restores it after the last (US1 AC4)', fakeAsync(() => {
      setup();
      const scroller = content(40, 760);
      const releaseFirst = service.keepInView(box(600, 660), scroller);
      vv.keyboard(350);
      tick();

      const releaseNext = service.keepInView(box(500, 560), scroller); // next field, before the first is released
      releaseFirst();
      expect(scroller.style.getPropertyValue('--padding-bottom')).toBe('366px');

      tick(350);
      releaseNext();
      expect(scroller.style.getPropertyValue('--padding-bottom')).toBe('');
    }));

    it('released before the keyboard opens: never pads or scrolls', fakeAsync(() => {
      setup();
      const scroller = content(40, 760);
      const release = service.keepInView(box(600, 660), scroller);
      release();
      vv.keyboard(350);
      tick(400);

      expect(scroller.scrollByPoint).not.toHaveBeenCalled();
      expect(scroller.style.getPropertyValue('--padding-bottom')).toBe('');
    }));
  });
});
