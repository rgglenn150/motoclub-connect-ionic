import { CUSTOM_ELEMENTS_SCHEMA } from '@angular/core';
import { ComponentFixture, TestBed, fakeAsync, flushMicrotasks, tick, waitForAsync } from '@angular/core/testing';
import { IonicModule } from '@ionic/angular';
import { NEVER, Subject, of, throwError } from 'rxjs';
import { GeolocationService } from 'src/app/service/geolocation.service';
import { LocationPreferencesService } from 'src/app/service/location-preferences.service';
import { WeatherData } from 'src/app/models/weather.model';
import { EnhancedLocation, PlacesService } from 'src/app/service/places.service';
import { UserService } from 'src/app/service/user.service';
import { WeatherService } from 'src/app/service/weather.service';

import { WeatherWidget2Component } from './weather-widget2.component';

describe('WeatherWidget2Component', () => {
  let component: WeatherWidget2Component;
  let fixture: ComponentFixture<WeatherWidget2Component>;
  let placesService: jasmine.SpyObj<PlacesService>;
  let userService: jasmine.SpyObj<UserService>;
  let weatherService: jasmine.SpyObj<WeatherService>;
  let geolocationService: jasmine.SpyObj<GeolocationService>;

  beforeEach(waitForAsync(() => {
    placesService = jasmine.createSpyObj('PlacesService', [
      'isLocationServiceAvailable',
      'getLocationPermissionStatus',
      'getFastLocation',
      'getHighAccuracyLocation',
    ]);
    placesService.isLocationServiceAvailable.and.resolveTo(true);
    placesService.getLocationPermissionStatus.and.resolveTo('prompt');
    placesService.getFastLocation.and.resolveTo(null);

    userService = jasmine.createSpyObj('UserService', ['getUserLocation', 'updateUserLocation']);
    userService.getUserLocation.and.returnValue(of({ latitude: 10.7, longitude: 122.56 }));

    // Weather requests never emit, so these specs stop at which location was used
    weatherService = jasmine.createSpyObj('WeatherService', [
      'getCurrentWeather',
      'getDefaultLocationWeather',
      'getCurrentWeatherForCurrentLocation',
    ]);
    weatherService.getCurrentWeather.and.returnValue(NEVER);
    weatherService.getDefaultLocationWeather.and.returnValue(NEVER);

    geolocationService = jasmine.createSpyObj('GeolocationService', ['reverseGeocode']);
    geolocationService.reverseGeocode.and.returnValue(of('Street 1, Iloilo City, Philippines'));

    const preferencesService = jasmine.createSpyObj('LocationPreferencesService', ['getCurrentPreferences'], {
      preferences$: NEVER,
    });
    preferencesService.getCurrentPreferences.and.returnValue({ useGps: true });

    TestBed.configureTestingModule({
      declarations: [ WeatherWidget2Component ],
      imports: [IonicModule.forRoot()],
      providers: [
        { provide: PlacesService, useValue: placesService },
        { provide: UserService, useValue: userService },
        { provide: WeatherService, useValue: weatherService },
        { provide: LocationPreferencesService, useValue: preferencesService },
        { provide: GeolocationService, useValue: geolocationService },
      ],
      schemas: [CUSTOM_ELEMENTS_SCHEMA],
    }).compileComponents();

    fixture = TestBed.createComponent(WeatherWidget2Component);
    component = fixture.componentInstance;
  }));

  it('should create', () => {
    expect(component).toBeTruthy();
  });

  it('does not read GPS on load when permission has not been granted', async () => {
    await component.ngOnInit();

    expect(placesService.getFastLocation).not.toHaveBeenCalled();
    expect(placesService.getHighAccuracyLocation).not.toHaveBeenCalled();
    expect(weatherService.getCurrentWeatherForCurrentLocation).not.toHaveBeenCalled();
    expect(weatherService.getCurrentWeather).toHaveBeenCalledWith(10.7, 122.56);
    expect(component.usingFallbackLocation).toBeTrue();
  });

  it('uses the default location without the enable prompt when nothing is saved', async () => {
    userService.getUserLocation.and.returnValue(throwError(() => new Error('404')));

    await component.ngOnInit();

    expect(placesService.getFastLocation).not.toHaveBeenCalled();
    expect(weatherService.getDefaultLocationWeather).toHaveBeenCalled();
    expect(component.showEnableLocationPrompt).toBeFalse();
  });

  it('reads GPS on load when permission is already granted', async () => {
    placesService.getLocationPermissionStatus.and.resolveTo('granted');

    await component.ngOnInit();

    expect(placesService.getFastLocation).toHaveBeenCalled();
  });

  it('reads GPS when the user taps "Update current location"', async () => {
    await component.ngOnInit();

    component.refreshWithFastLocation();

    expect(placesService.getFastLocation).toHaveBeenCalled();
  });

  describe('when weather fails (spec 019)', () => {
    const weather = (current: number): WeatherData => ({
      location: { latitude: 10.7, longitude: 122.56, timezone: 'Asia/Manila' },
      temperature: { current },
      conditions: { description: 'Mainly clear', code: 1, iconName: 'sunny' },
      metrics: { humidity: 60, windSpeed: 10 },
      timestamps: { lastUpdated: '2026-12-20T14:00' },
    });
    const gps: EnhancedLocation = {
      lat: 14.6, lng: 120.98, accuracy: 10, timestamp: 0, source: 'browser', confidence: 'high',
    };

    /** Which of the card's states are on screen. */
    function shown(): string[] {
      fixture.changeDetectorRef.markForCheck();
      fixture.detectChanges();
      const card: HTMLElement = fixture.nativeElement;
      return ['.loading-container', '.error-container', '.enable-location-container', '.verdict-section'].filter(
        (selector) => card.querySelector(selector)
      );
    }

    it('keeps the weather when an older load fails later', async () => {
      const older = new Subject<WeatherData>();
      const newer = new Subject<WeatherData>();
      weatherService.getCurrentWeather.and.returnValues(older, newer);
      component.savedLocation = { latitude: 10.7, longitude: 122.56 };

      await component.fetchWeatherData(false, false);
      await component.fetchWeatherData(false, false);
      newer.next(weather(30));
      older.error(new Error('down'));

      expect(component.hasError).toBeFalse();
      expect(component.currentWeather?.temperature.current).toBe(30);
    });

    it('ignores an older load that was still waiting for GPS', async () => {
      let answerGps!: (location: EnhancedLocation) => void;
      placesService.getFastLocation.and.returnValue(new Promise((resolve) => (answerGps = resolve)));
      weatherService.getCurrentWeather.and.returnValue(of(weather(30)));
      component.savedLocation = { latitude: 10.7, longitude: 122.56, updatedAt: new Date() };

      const older = component.fetchWeatherData(false, true);
      await component.fetchWeatherData(false, false);
      weatherService.getCurrentWeather.calls.reset();
      answerGps(gps);
      await older;

      expect(weatherService.getCurrentWeather).not.toHaveBeenCalled();
      expect(component.usingFallbackLocation).toBeTrue();
      expect(component.isGettingLocation).toBeFalse();
      expect(component.isLoading).toBeFalse();
    });

    it('shows the error, not a blank card, when location and weather both fail', async () => {
      userService.getUserLocation.and.returnValue(throwError(() => new Error('404')));
      const result = new Subject<WeatherData>();
      fixture.detectChanges();
      await fixture.whenStable();
      weatherService.getDefaultLocationWeather.and.returnValue(result);

      await component.fetchWeatherData();
      expect(shown()).toEqual(['.enable-location-container']);

      result.error(new Error('down'));
      expect(shown()).toEqual(['.error-container']);
    });

    it('stops loading when the page is left', async () => {
      const result = new Subject<WeatherData>();
      weatherService.getCurrentWeather.and.returnValue(result);
      component.savedLocation = { latitude: 10.7, longitude: 122.56 };
      await component.fetchWeatherData(false, false);

      component.ngOnDestroy();

      expect(result.observed).toBeFalse();
    });

    it('asks for weather after 5 seconds when the saved location never arrives', fakeAsync(() => {
      userService.getUserLocation.and.returnValue(NEVER);
      component.ngOnInit();

      tick(4900);
      expect(weatherService.getDefaultLocationWeather).not.toHaveBeenCalled();

      tick(100);
      flushMicrotasks();
      expect(weatherService.getDefaultLocationWeather).toHaveBeenCalled();
      expect(component.showEnableLocationPrompt).toBeFalse();
    }));
  });

  describe('Retry after a precise refresh (spec 020)', () => {
    beforeEach(() => {
      placesService.getHighAccuracyLocation.and.resolveTo(null);
      weatherService.getCurrentWeather.and.returnValue(throwError(() => new Error('down')));
      weatherService.getDefaultLocationWeather.and.returnValue(throwError(() => new Error('down')));
    });

    it('uses the quick location', async () => {
      component.refreshWithHighAccuracy();
      await fixture.whenStable();
      expect(placesService.getHighAccuracyLocation).toHaveBeenCalledTimes(1);
      expect(component.hasError).toBeTrue();

      component.refreshWeatherWithLocation();
      await fixture.whenStable();

      expect(placesService.getFastLocation).toHaveBeenCalledTimes(1);
      expect(placesService.getHighAccuracyLocation).toHaveBeenCalledTimes(1);
    });

    it('leaves the arrow button precise', async () => {
      component.refreshWithHighAccuracy();
      await fixture.whenStable();
      component.refreshWeatherWithLocation();
      await fixture.whenStable();

      component.refreshWithHighAccuracy();
      await fixture.whenStable();

      expect(placesService.getHighAccuracyLocation).toHaveBeenCalledTimes(2);
    });
  });
});
