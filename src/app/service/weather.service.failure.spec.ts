import { TestBed, fakeAsync, tick } from '@angular/core/testing';
import { HttpClientTestingModule, HttpTestingController, TestRequest } from '@angular/common/http/testing';
import { WeatherService } from './weather.service';
import { PlacesService } from './places.service';
import { NetworkService } from './network.service';
import { WeatherData, WeatherResponse } from '../models/weather.model';

/**
 * Spec 019: what riders get when the weather service fails.
 * The clock is the fakeAsync one, which also drives Date.now().
 */
describe('WeatherService failures', () => {
  const LAT = 10.72;
  const LNG = 122.56;

  let service: WeatherService;
  let http: HttpTestingController;
  let network: jasmine.SpyObj<NetworkService>;

  const response = (temperature = 30): WeatherResponse => ({
    latitude: LAT,
    longitude: LNG,
    timezone: 'Asia/Manila',
    timezone_abbreviation: 'PST',
    elevation: 10,
    current: {
      time: '2026-12-20T14:00',
      temperature_2m: temperature,
      relative_humidity_2m: 65,
      apparent_temperature: 32,
      weather_code: 1,
      wind_speed_10m: 8,
      wind_direction_10m: 180,
      surface_pressure: 1013,
    },
  });

  /** Subscribes and records how the request ends. */
  function load(lat = LAT, lng = LNG) {
    const result: { data?: WeatherData; error?: Error; completed?: boolean } = {};
    service.getCurrentWeather(lat, lng).subscribe({
      next: (data) => (result.data = data),
      error: (error) => (result.error = error),
      complete: () => (result.completed = true),
    });
    return result;
  }

  const pending = (): TestRequest[] => http.match((r) => r.url.includes('open-meteo')).filter((r) => !r.cancelled);
  const fail = (request: TestRequest) => request.flush('down', { status: 500, statusText: 'Server Error' });

  /** Fails every attempt as soon as it is made, for `seconds`. */
  function failFor(seconds: number) {
    for (let i = 0; i <= seconds; i++) {
      pending().forEach(fail);
      tick(i < seconds ? 1000 : 0);
    }
  }

  beforeEach(() => {
    network = jasmine.createSpyObj('NetworkService', [
      'isOnline',
      'getRecommendedTimeout',
      'getRetryIntervals',
      'getCurrentNetworkStatus',
      'getCurrentConnectionQuality',
    ]);
    network.isOnline.and.returnValue(true);
    network.getRecommendedTimeout.and.returnValue(15000);
    network.getRetryIntervals.and.returnValue([2000, 4000, 8000, 16000]);
    network.getCurrentNetworkStatus.and.returnValue({ online: true });
    network.getCurrentConnectionQuality.and.returnValue({ quality: 'good', description: '', color: '', icon: '' });

    TestBed.configureTestingModule({
      imports: [HttpClientTestingModule],
      providers: [
        WeatherService,
        { provide: PlacesService, useValue: {} },
        { provide: NetworkService, useValue: network },
      ],
    });
    service = TestBed.inject(WeatherService);
    http = TestBed.inject(HttpTestingController);
  });

  describe('US1: error instead of endless loading', () => {
    it('reports an error when every attempt fails', fakeAsync(() => {
      network.getRetryIntervals.and.returnValue([1000, 2000, 4000, 8000]);
      const result = load();

      failFor(14);
      expect(result.error).toBeUndefined();

      failFor(2);
      expect(result.error?.message).toContain('temporarily unavailable');
      expect(result.data).toBeUndefined();
    }));

    for (const [quality, timeout, intervals] of [
      ['good', 15000, [2000, 4000, 8000, 16000]],
      ['poor', 35000, [5000, 10000, 20000, 40000]],
    ] as const) {
      it(`gives up within 30 seconds when the service never answers (${quality} connection)`, fakeAsync(() => {
        network.getRecommendedTimeout.and.returnValue(timeout);
        network.getRetryIntervals.and.returnValue([...intervals]);
        const result = load();

        tick(29000);
        expect(result.error).toBeUndefined();

        tick(1000);
        expect(result.error).toBeDefined();
        expect(pending()).toEqual([]);

        // Nothing is left running afterwards
        tick(120000);
        expect(pending()).toEqual([]);
      }));
    }

    it('gives up within 30 seconds when every attempt fails on a good connection', fakeAsync(() => {
      const result = load();
      failFor(30);
      expect(result.error).toBeDefined();
    }));

    it('returns the weather when a retry succeeds', fakeAsync(() => {
      const result = load();
      pending().forEach(fail);
      tick(2000);
      pending().forEach((request) => request.flush(response()));

      expect(result.data?.temperature.current).toBe(30);
      expect(result.error).toBeUndefined();
      expect(result.completed).toBeTrue();
      tick(60000);
      expect(result.error).toBeUndefined();
    }));

    it('works again on the next call after a failure', fakeAsync(() => {
      expect(load()).toBeDefined();
      failFor(31);

      const retry = load();
      pending().forEach((request) => request.flush(response()));
      expect(retry.data?.temperature.current).toBe(30);
      expect(retry.error).toBeUndefined();
    }));
  });

  describe('US2: recent weather during an outage', () => {
    const MINUTE = 60 * 1000;
    const HOUR = 60 * MINUTE;

    /** Loads weather successfully and returns when that was. */
    function loadWeather(temperature = 30): number {
      load();
      pending().forEach((request) => request.flush(response(temperature)));
      return Date.now();
    }

    it('returns one-hour-old weather with its time when the service fails', fakeAsync(() => {
      const fetchedAt = loadWeather();
      tick(HOUR);

      const result = load();
      expect(result.data).toBeUndefined(); // fresh weather is asked for first
      failFor(31);

      expect(result.data?.temperature.current).toBe(30);
      expect(result.data?.olderWeatherFetchedAt).toBe(fetchedAt);
      expect(result.error).toBeUndefined();
    }));

    it('returns one-hour-old weather with its time when offline', fakeAsync(() => {
      const fetchedAt = loadWeather();
      tick(HOUR);
      network.isOnline.and.returnValue(false);

      const result = load();
      expect(result.data?.olderWeatherFetchedAt).toBe(fetchedAt);
      expect(pending()).toEqual([]);
    }));

    it('does not return four-hour-old weather', fakeAsync(() => {
      loadWeather();
      tick(4 * HOUR);

      const online = load();
      failFor(31);
      expect(online.data).toBeUndefined();
      expect(online.error).toBeDefined();

      network.isOnline.and.returnValue(false);
      const offline = load();
      expect(offline.data).toBeUndefined();
      expect(offline.error?.message).toContain('No internet connection');
    }));

    it('checks the age when the attempt fails, not when it starts', fakeAsync(() => {
      loadWeather();
      tick(3 * HOUR - 10 * 1000);

      const result = load();
      failFor(31);
      expect(result.data).toBeUndefined();
      expect(result.error).toBeDefined();
    }));

    it('does not use weather from a different place', fakeAsync(() => {
      loadWeather();
      tick(HOUR);

      const result = load(14.6, 120.98);
      failFor(31);
      expect(result.data).toBeUndefined();
      expect(result.error).toBeDefined();
    }));

    it('does not mark current weather', fakeAsync(() => {
      loadWeather(30);
      tick(5 * MINUTE);
      const recent = load();
      expect(recent.data).toBeDefined();
      expect(recent.data?.olderWeatherFetchedAt).toBeUndefined();

      // Older weather was shown in between; the next success is unmarked again
      tick(HOUR);
      load();
      failFor(31);
      const back = load();
      pending().forEach((request) => request.flush(response(25)));
      expect(back.data?.temperature.current).toBe(25);
      expect(back.data?.olderWeatherFetchedAt).toBeUndefined();
    }));

    it('still counts weather as cached for 10 minutes only', fakeAsync(() => {
      loadWeather();
      tick(9 * MINUTE);
      expect(service.isCached(LAT, LNG)).toBeTrue();
      tick(MINUTE);
      expect(service.isCached(LAT, LNG)).toBeFalse();
    }));
  });
});
