import { test, expect, Browser, BrowserContext, Page } from '@playwright/test';

/**
 * Spec 018: the home weather card stays compact in every state.
 * Spec 019: it ends in weather or an error when the weather service fails.
 * Everything is mocked: no account, backend or network is needed.
 */

type Mode = 'ios' | 'md';
type State = 'loaded' | 'long' | 'loading' | 'error' | 'prompt' | 'fallback';

const APP = 'http://localhost:8100';
const CARD = 'app-weather-widget2 .weather-card';
const DAY = 24 * 60 * 60 * 1000;

// Card heights of v1.2.0 at 375 px (research R1), and the 30% target (FR-001)
const OLD = { withAge: 531, noLines: 494, withUpdateButton: 587 };
const limit = (oldHeight: number) => Math.floor(oldHeight * 0.7);

const contexts: BrowserContext[] = [];
// Every weather request's URL, for checking which position was used
const weatherRequests: string[] = [];

function fakeToken(): string {
  const payload = Buffer.from(JSON.stringify({ exp: 4000000000, _id: 'u1' })).toString('base64');
  return `x.${payload}.x`;
}

function weather(long: boolean) {
  const days = [0, 1, 2, 3].map((i) => new Date(Date.now() + i * DAY).toISOString().slice(0, 10));
  const each = (value: number) => days.map(() => value);
  return {
    latitude: 10.72,
    longitude: 122.56,
    timezone: 'Asia/Manila',
    current: {
      time: new Date().toISOString().slice(0, 16),
      temperature_2m: long ? -10 : 30,
      relative_humidity_2m: 70,
      apparent_temperature: 32,
      weather_code: long ? 2 : 1,
      wind_speed_10m: long ? 120 : 14,
      wind_direction_10m: 90,
      surface_pressure: 1010,
    },
    daily: {
      time: days,
      weather_code: each(1),
      temperature_2m_max: each(32),
      temperature_2m_min: each(25),
      precipitation_probability_max: each(long ? 100 : 20),
    },
  };
}

/**
 * Opens home with the weather card in the given state. `savedAge` controls the "Location saved" line.
 * With `outage`, the test controls the clock (starting at 2:00 PM) and whether the weather service is down.
 */
async function openCard(
  browser: Browser,
  mode: Mode,
  state: State,
  {
    width = 375,
    savedAge = false,
    outage,
  }: { width?: number; savedAge?: boolean; outage?: { down: boolean } } = {}
): Promise<Page> {
  const gps = state === 'loaded' || state === 'long' || state === 'loading';
  const context = await browser.newContext({
    baseURL: APP,
    viewport: { width, height: 812 },
    serviceWorkers: 'block',
    timezoneId: 'Asia/Manila',
    permissions: gps ? ['geolocation'] : [],
    geolocation: gps ? { latitude: 10.72, longitude: 122.56 } : undefined,
  });
  contexts.push(context);
  const page = await context.newPage();
  if (outage) {
    await page.clock.install({ time: new Date('2026-12-20T14:00:00+08:00') });
    if (gps) {
      // The app ignores old positions, so they must follow the test's clock
      await page.addInitScript(() => {
        // The test sets what the phone answers to precise requests with `phoneAnswers(page, …)`
        const w = window as any;
        w.__preciseAnswer = { latitude: 10.72, accuracy: 5 };
        navigator.geolocation.getCurrentPosition = (success, _error, options) => {
          const answer = options?.enableHighAccuracy ? w.__preciseAnswer : { latitude: 10.72, accuracy: 10 };
          if (answer) {
            success({ coords: { latitude: answer.latitude, longitude: 122.56, accuracy: answer.accuracy }, timestamp: Date.now() } as GeolocationPosition);
          }
        };
        navigator.geolocation.watchPosition = (success) => {
          const answer = w.__preciseAnswer;
          if (answer) {
            setTimeout(() => success({ coords: { latitude: answer.latitude, longitude: 122.56, accuracy: answer.accuracy }, timestamp: Date.now() } as GeolocationPosition), 500);
          }
          return 1;
        };
        navigator.geolocation.clearWatch = () => undefined;
      });
    }
    // Moving the clock triggers the app's own connectivity check, which must not mark it offline
    await page.addInitScript(() => {
      const realFetch = window.fetch;
      window.fetch = (input, init) =>
        String(input).includes('favicon.ico') ? Promise.resolve(new Response('')) : realFetch(input, init);
    });
  }

  await page.addInitScript(
    ({ token, offline }) => {
      localStorage.setItem('token', token);
      localStorage.setItem('user', JSON.stringify({ _id: 'u1', firstName: 'Test', lastName: 'Rider' }));
      if (offline) {
        Object.defineProperty(navigator, 'onLine', { get: () => false });
      }
    },
    { token: fakeToken(), offline: state === 'error' }
  );

  const hasSavedLocation = state === 'fallback' || savedAge;
  await page.route(
    (url) => url.origin !== APP,
    async (route) => {
      const url = route.request().url();
      if (url.includes('open-meteo')) {
        weatherRequests.push(url);
        if (outage?.down) {
          return route.fulfill({ status: 500, json: {} });
        }
        // Left unanswered while loading
        return state === 'loading' ? undefined : route.fulfill({ json: weather(state === 'long') });
      }
      if (url.includes('mapbox')) {
        const city = state === 'long' ? 'Puerto Princesa City Proper District' : 'Iloilo City';
        return route.fulfill({
          json: {
            type: 'FeatureCollection',
            features: [{ place_name: `Street 1, ${city}, Philippines`, place_type: ['address'], text: 'Street 1', context: [] }],
          },
        });
      }
      if (url.includes('/api/user') && url.includes('location')) {
        return hasSavedLocation
          ? route.fulfill({ json: { latitude: 10.7, longitude: 122.56, updatedAt: new Date(Date.now() - 2 * DAY).toISOString() } })
          : route.fulfill({ status: 404, json: {} });
      }
      if (url.includes('/api/')) {
        return route.fulfill({ json: { events: [], clubs: [], notifications: [], count: 0 } });
      }
      return route.abort();
    }
  );

  await page.goto(`/tabs/home?ionic:mode=${mode}`);
  const card = page.locator(CARD);
  if (outage?.down) {
    await waitOutRetries(page);
    return page;
  }
  if (state === 'loading') {
    await expect(card.locator('.loading-container ion-spinner')).toBeVisible();
  } else if (state === 'error') {
    await expect(card.locator('.error-container')).toBeVisible();
  } else {
    await expect(card.locator('.verdict-title')).toBeVisible();
  }
  if (state === 'prompt') {
    // With no saved location and GPS blocked, a refresh asks for location access
    await card.locator('.refresh-button').click();
    await expect(card.locator('.enable-location-container')).toBeVisible();
  }
  // Let Ionic finish sizing its buttons and icons
  await page.waitForTimeout(500);
  return page;
}

/** Moves the clock past the 30 second limit, letting each automatic retry get its answer. */
async function waitOutRetries(page: Page): Promise<void> {
  for (let second = 0; second < 32; second++) {
    await page.clock.runFor(1000);
    await page.waitForTimeout(20);
  }
}

/** The states on screen. There must always be exactly one. */
async function shownStates(page: Page): Promise<string[]> {
  const states = ['.loading-container', '.error-container', '.enable-location-container', '.verdict-section'];
  const counts = await Promise.all(states.map((state) => page.locator(`${CARD} ${state}`).count()));
  return states.filter((_, i) => counts[i] > 0);
}

/** What the phone answers to a precise location request: a position, or nothing (`null`). */
async function phoneAnswers(page: Page, answer: { latitude: number; accuracy: number } | null): Promise<void> {
  await page.evaluate((a) => ((window as any).__preciseAnswer = a), answer);
}

async function height(page: Page, selector = CARD): Promise<number> {
  const box = await page.locator(selector).first().boundingBox();
  return box!.height;
}

/** Elements that stick out of the card, sideways or below. */
async function outsideCard(page: Page): Promise<string[]> {
  return page.locator(CARD).evaluate((card) => {
    const edge = card.getBoundingClientRect();
    return Array.from(card.querySelectorAll('*'))
      .filter((el) => {
        const r = el.getBoundingClientRect();
        return r.width > 0 && (r.left < edge.left - 1 || r.right > edge.right + 1 || r.bottom > edge.bottom + 1);
      })
      .map((el) => `${el.tagName}.${el.getAttribute('class')}`);
  });
}

async function metricRows(page: Page): Promise<number> {
  const tops = await page
    .locator(`${CARD} .metric-value`)
    .evaluateAll((els) => els.map((el) => Math.round(el.getBoundingClientRect().top)));
  expect(tops).toHaveLength(3);
  return new Set(tops).size;
}

test.afterEach(async () => {
  await Promise.all(contexts.splice(0).map((context) => context.close()));
});

// iPhones get Ionic's iOS styling, everything else Material
for (const mode of ['ios', 'md'] as const) {
  test.describe(`US1: loaded weather card (${mode})`, () => {
    test('is at least 30% shorter than v1.2.0', async ({ browser }) => {
      const noLines = await openCard(browser, mode, 'loaded');
      await expect(noLines.locator(`${CARD} .last-updated-section`)).toHaveCount(0);
      expect.soft(await height(noLines)).toBeLessThanOrEqual(limit(OLD.noLines));

      const withAge = await openCard(browser, mode, 'loaded', { savedAge: true });
      await expect(withAge.locator(`${CARD} .last-updated-section`)).toBeVisible();
      expect.soft(await height(withAge)).toBeLessThanOrEqual(limit(OLD.withAge));

      const withUpdateButton = await openCard(browser, mode, 'fallback');
      await expect(withUpdateButton.locator(`${CARD} .last-updated-section`)).toBeVisible();
      expect.soft(await height(withUpdateButton)).toBeLessThanOrEqual(limit(OLD.withUpdateButton));
      expect.soft(await height(withUpdateButton, `${CARD} .update-location-button`)).toBeGreaterThanOrEqual(44);
    });

    test('keeps all its content, with the metrics on one row', async ({ browser }) => {
      const page = await openCard(browser, mode, 'loaded');
      const card = page.locator(CARD);
      for (const text of ['Iloilo City', 'Great Day for a Ride!', 'Enjoy the open road!', 'Temperature', 'Rain Chance', 'Wind']) {
        await expect.soft(card.getByText(text)).toBeVisible();
      }
      expect(await metricRows(page)).toBe(1);
    });

    for (const width of [375, 350]) {
      test(`fits long names and extreme values at ${width} px`, async ({ browser }) => {
        const page = await openCard(browser, mode, 'long', { width });
        expect.soft(await outsideCard(page)).toEqual([]);
        expect.soft(await metricRows(page)).toBe(1);

        const badge = await page
          .locator(`${CARD} .location-badge`)
          .evaluate((el) => ({ text: el.scrollWidth, shown: el.clientWidth }));
        expect.soft(badge.shown).toBeGreaterThanOrEqual(badge.text);

        for (const button of ['.refresh-button', '.accurate-refresh-button']) {
          const box = await page.locator(`${CARD} ${button}`).boundingBox();
          expect.soft(Math.min(box!.width, box!.height)).toBeGreaterThanOrEqual(28);
        }
      });
    }

    test('opens the location details in full and closes them', async ({ browser }) => {
      const page = await openCard(browser, mode, 'loaded');
      const closed = await height(page);

      await page.locator(`${CARD} .location`).click();
      await expect(page.locator(`${CARD} .location-details`)).toBeVisible();
      await page.waitForTimeout(400); // opening animation
      expect.soft(await outsideCard(page)).toEqual([]);
      await expect.soft(page.locator(`${CARD}`).getByText('Clear Cache')).toBeVisible();
      expect.soft(await height(page, `${CARD} .location-action-button`)).toBeGreaterThanOrEqual(32);

      await page.locator(`${CARD} .location`).click();
      await expect(page.locator(`${CARD} .location-details`)).toHaveCount(0);
      expect(await height(page)).toBe(closed);
    });
  });

  test.describe(`US2: other weather card states (${mode})`, () => {
    test('loading is about as tall as the loaded card', async ({ browser }) => {
      const loaded = await height(await openCard(browser, mode, 'loaded'));
      const loading = await height(await openCard(browser, mode, 'loading'));
      expect(Math.abs(loading - loaded)).toBeLessThanOrEqual(24);
    });

    test('error is no taller than the loaded card and keeps its actions', async ({ browser }) => {
      const loaded = await height(await openCard(browser, mode, 'loaded'));
      const page = await openCard(browser, mode, 'error');
      expect.soft(await height(page)).toBeLessThanOrEqual(loaded);

      const buttons = page.locator(`${CARD} .retry-button`);
      await expect(buttons).toHaveText([/Retry/, /Enable Location/]);
      for (const button of await buttons.all()) {
        expect.soft((await button.boundingBox())!.height).toBeGreaterThanOrEqual(44);
      }
    });

    test('enable-location is no taller than the loaded card and keeps its actions', async ({ browser }) => {
      const loaded = await height(await openCard(browser, mode, 'loaded'));
      const page = await openCard(browser, mode, 'prompt');
      expect.soft(await height(page)).toBeLessThanOrEqual(loaded);

      const buttons = page.locator(`${CARD} ion-button`);
      await expect(buttons).toHaveText([/Open Settings/, /Try Again/]);
      for (const button of await buttons.all()) {
        expect.soft((await button.boundingBox())!.height).toBeGreaterThanOrEqual(44);
      }
    });

    for (const state of ['loading', 'error', 'prompt'] as const) {
      test(`${state} fits at 375 and 350 px`, async ({ browser }) => {
        for (const width of [375, 350]) {
          expect.soft(await outsideCard(await openCard(browser, mode, state, { width })), `${width} px`).toEqual([]);
        }
      });
    }
  });

  test.describe(`Weather service outage (${mode})`, () => {
    test('ends in an error, and Retry works once the service is back', async ({ browser }) => {
      const loaded = await height(await openCard(browser, mode, 'loaded'));
      const outage = { down: true };
      const page = await openCard(browser, mode, 'loaded', { outage });
      expect(await shownStates(page)).toEqual(['.error-container']);
      expect.soft(await height(page)).toBeLessThanOrEqual(loaded);
      const retry = page.locator(`${CARD} .retry-button`).first();

      await retry.click();
      await expect(page.locator(`${CARD} .loading-container`)).toBeVisible();
      await waitOutRetries(page);
      expect(await shownStates(page)).toEqual(['.error-container']);

      outage.down = false;
      await retry.click();
      await expect(page.locator(`${CARD} .verdict-title`)).toBeVisible();
      expect(await shownStates(page)).toEqual(['.verdict-section']);
      await expect(page.locator(`${CARD} .older-weather`)).toHaveCount(0);
    });

    test('shows the error when the location is unavailable too', async ({ browser }) => {
      const page = await openCard(browser, mode, 'prompt', { outage: { down: true } });
      expect(await shownStates(page)).toEqual(['.error-container']);

      await page.locator(`${CARD} .retry-button`).first().click();
      await waitOutRetries(page);
      expect(await shownStates(page)).toEqual(['.error-container']);
    });

    test('keeps one-hour-old weather, with its time, until the service is back', async ({ browser }) => {
      const outage = { down: false };
      const page = await openCard(browser, mode, 'loaded', { outage });
      const older = page.locator(`${CARD} .older-weather`);
      await expect(older).toHaveCount(0);

      outage.down = true;
      await page.clock.fastForward('01:00:00');
      await page.locator(`${CARD} .refresh-button`).click();
      await waitOutRetries(page);
      expect(await shownStates(page)).toEqual(['.verdict-section']);
      await expect(older).toHaveText(/Weather from 2:00 PM/);
      expect.soft(await height(page)).toBeLessThanOrEqual(limit(OLD.noLines));
      expect.soft(await outsideCard(page)).toEqual([]);

      outage.down = false;
      await page.locator(`${CARD} .refresh-button`).click();
      await expect(older).toHaveCount(0);
      await expect(page.locator(`${CARD} .verdict-title`)).toBeVisible();
    });

    test('does not show four-hour-old weather', async ({ browser }) => {
      const outage = { down: false };
      const page = await openCard(browser, mode, 'loaded', { outage });

      outage.down = true;
      await page.clock.fastForward('04:00:00');
      await page.locator(`${CARD} .refresh-button`).click();
      await waitOutRetries(page);
      expect(await shownStates(page)).toEqual(['.error-container']);
    });
  });

  test.describe(`Precise location refresh (${mode})`, () => {
    /** Opens the loaded card, then lets the remembered location expire (it lasts 5 minutes). */
    async function openWithoutRememberedLocation(browser: Browser): Promise<Page> {
      const page = await openCard(browser, mode, 'loaded', { outage: { down: false } });
      await page.clock.fastForward('00:06:00');
      return page;
    }

    test('stops waiting for location within 15 seconds', async ({ browser }) => {
      const page = await openWithoutRememberedLocation(browser);
      await phoneAnswers(page, null);
      await page.locator(`${CARD} .accurate-refresh-button`).click();
      const waiting = page.locator(CARD).getByText('Getting your location...');
      await expect(waiting).toBeVisible();

      for (let second = 0; second < 14; second++) {
        await page.clock.runFor(1000);
        await page.waitForTimeout(20);
      }
      await expect(waiting).toBeVisible();

      await page.clock.runFor(1500);
      await expect(waiting).toHaveCount(0);
      await expect(page.locator(`${CARD} .verdict-title`)).toBeVisible();
    });

    test('uses a 40 m position when nothing more precise comes', async ({ browser }) => {
      const page = await openWithoutRememberedLocation(browser);
      await phoneAnswers(page, { latitude: 10.91, accuracy: 40 });
      weatherRequests.length = 0;
      await page.locator(`${CARD} .accurate-refresh-button`).click();

      for (let second = 0; second < 16; second++) {
        await page.clock.runFor(1000);
        await page.waitForTimeout(20);
      }
      await expect(page.locator(`${CARD} .verdict-title`)).toBeVisible();
      expect(weatherRequests.filter((url) => url.includes('latitude=10.91'))).toHaveLength(1);
    });
  });
}
