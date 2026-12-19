import { test, expect, Browser, BrowserContext, Page } from '@playwright/test';

/**
 * Spec 018: the home weather card stays compact in every state.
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

/** Opens home with the weather card in the given state. `savedAge` controls the "Location saved" line. */
async function openCard(
  browser: Browser,
  mode: Mode,
  state: State,
  { width = 375, savedAge = false }: { width?: number; savedAge?: boolean } = {}
): Promise<Page> {
  const gps = state === 'loaded' || state === 'long' || state === 'loading';
  const context = await browser.newContext({
    baseURL: APP,
    viewport: { width, height: 812 },
    serviceWorkers: 'block',
    permissions: gps ? ['geolocation'] : [],
    geolocation: gps ? { latitude: 10.72, longitude: 122.56 } : undefined,
  });
  contexts.push(context);
  const page = await context.newPage();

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
}
