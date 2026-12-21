import { TestBed, fakeAsync, flushMicrotasks, tick } from '@angular/core/testing';
import { EnhancedLocation, PlacesService } from './places.service';

/**
 * Spec 020: a precise location request ends within 15 seconds and uses the best usable position.
 * The phone is a fake that sends chosen positions at chosen times.
 */
describe('PlacesService precise location', () => {
  let service: PlacesService;
  let watching: { success: PositionCallback; error?: PositionErrorCallback | null } | null;
  let watchCount: number;
  let stopped: number[];

  const position = (accuracy: number, latitude = 10.72, age = 0) =>
    ({
      coords: { latitude, longitude: 122.56, accuracy, altitude: null, altitudeAccuracy: null, heading: null, speed: null },
      timestamp: Date.now() - age,
    }) as GeolocationPosition;

  /** The phone reports a position to whoever is watching. */
  const send = (accuracy: number, latitude?: number, age?: number) => watching?.success(position(accuracy, latitude, age));

  function locate() {
    const result: { location?: EnhancedLocation | null; done: boolean } = { done: false };
    service.getHighAccuracyLocation().then((location) => {
      result.location = location;
      result.done = true;
    });
    flushMicrotasks();
    return result;
  }

  beforeEach(() => {
    watching = null;
    watchCount = 0;
    stopped = [];
    spyOn(navigator.geolocation, 'watchPosition').and.callFake((success, error) => {
      watching = { success, error };
      watchCount++;
      return 7;
    });
    spyOn(navigator.geolocation, 'clearWatch').and.callFake((id) => {
      stopped.push(id);
      watching = null;
    });
    // A single request never gets an answer, as with a phone that has no fix
    spyOn(navigator.geolocation, 'getCurrentPosition');

    TestBed.configureTestingModule({});
    service = TestBed.inject(PlacesService);
  });

  it('gives up within 15 seconds when the phone never answers', fakeAsync(() => {
    const result = locate();

    tick(14900);
    flushMicrotasks();
    expect(result.done).toBeFalse();

    tick(100);
    flushMicrotasks();
    expect(result.done).toBeTrue();
    expect(result.location).toBeNull();
    expect(stopped).toEqual([7]);
  }));

  it('uses a precise position at once', fakeAsync(() => {
    const result = locate();
    send(8);
    flushMicrotasks();

    expect(result.location?.accuracy).toBe(8);
    expect(stopped).toEqual([7]);
  }));

  it('waits for a better position, and takes it when it comes', fakeAsync(() => {
    const result = locate();
    send(40, 10.1);
    tick(3000);
    flushMicrotasks();
    expect(result.done).toBeFalse();

    send(8, 10.2);
    flushMicrotasks();
    expect(result.location?.lat).toBe(10.2);
    expect(result.location?.accuracy).toBe(8);
  }));

  it('uses the most precise position received when none meets the target', fakeAsync(() => {
    const result = locate();
    send(120, 10.1);
    send(40, 10.2);
    send(90, 10.3);
    tick(15000);
    flushMicrotasks();

    expect(result.location?.lat).toBe(10.2);
    expect(result.location?.accuracy).toBe(40);
    expect(stopped).toEqual([7]);
  }));

  it('does not use positions less precise than 200 m', fakeAsync(() => {
    const result = locate();
    send(2000);
    tick(15000);
    flushMicrotasks();

    expect(result.location).toBeNull();
  }));

  it('does not use positions older than 5 minutes', fakeAsync(() => {
    const result = locate();
    send(8, 10.1, 6 * 60 * 1000);
    tick(15000);
    flushMicrotasks();

    expect(result.location).toBeNull();
  }));

  it('stops at once when location permission is denied', fakeAsync(() => {
    const result = locate();
    watching?.error?.({ code: 1, message: 'denied', PERMISSION_DENIED: 1 } as GeolocationPositionError);
    flushMicrotasks();

    expect(result.done).toBeTrue();
    expect(result.location).toBeNull();
    expect(stopped).toEqual([7]);
  }));

  it('keeps watching after a lost signal, until the limit', fakeAsync(() => {
    const result = locate();
    watching?.error?.({ code: 2, message: 'unavailable', POSITION_UNAVAILABLE: 2 } as GeolocationPositionError);
    tick(5000);
    send(30);
    tick(10000);
    flushMicrotasks();

    expect(result.location?.accuracy).toBe(30);
  }));

  it('uses a location remembered from the last 5 minutes without watching', fakeAsync(() => {
    const first = locate();
    send(8);
    flushMicrotasks();
    expect(first.location?.accuracy).toBe(8);

    tick(60 * 1000);
    const second = locate();
    expect(second.location?.source).toBe('cached');
    expect(watchCount).toBe(1);
  }));

  it('falls back to an older remembered location when nothing usable arrives', fakeAsync(() => {
    locate();
    send(8, 10.1);
    flushMicrotasks();
    tick(6 * 60 * 1000);

    const result = locate();
    tick(15000);
    flushMicrotasks();
    expect(result.location?.lat).toBe(10.1);
    expect(result.location?.source).toBe('cached');
  }));

  it('leaves the quick location as a single request', fakeAsync(() => {
    let done = false;
    service.getFastLocation().then(() => (done = true));
    flushMicrotasks();

    expect(navigator.geolocation.getCurrentPosition).toHaveBeenCalledTimes(1);
    expect(navigator.geolocation.watchPosition).not.toHaveBeenCalled();
    const [, fail] = (navigator.geolocation.getCurrentPosition as jasmine.Spy).calls.mostRecent().args;
    fail({ code: 3, message: 'timeout', TIMEOUT: 3 });
    flushMicrotasks();
    expect(done).toBeTrue();
  }));
});
