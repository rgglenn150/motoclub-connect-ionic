import { test, expect, Page } from '@playwright/test';

/**
 * Spec 021: club cards show the number of upcoming events and still fit on a phone.
 * Everything is mocked: no account, backend or network is needed.
 */

const APP = 'http://localhost:8100';
const CARD = 'app-club-list ion-card.asphalt-card';

function fakeToken(): string {
  const payload = Buffer.from(JSON.stringify({ exp: 4000000000, _id: 'u1' })).toString('base64');
  return `x.${payload}.x`;
}

const clubs = [
  { _id: 'c1', clubName: 'Iloilo Weekend Riders Association of Western Visayas', description: 'Rides every weekend.', location: 'Iloilo City', isPrivate: true, memberCount: 2, upcomingEventCount: 1234 },
  { _id: 'c2', clubName: 'Short', description: 'One ride.', location: 'Jaro', isPrivate: false, memberCount: 1, upcomingEventCount: 1 },
  { _id: 'c3', clubName: 'Quiet', description: 'Nothing planned.', location: 'Molo', isPrivate: false, memberCount: 0, upcomingEventCount: 0 },
];

async function openClubs(page: Page, mode: string, width: number): Promise<void> {
  await page.setViewportSize({ width, height: 812 });
  await page.addInitScript((token) => {
    localStorage.setItem('token', token);
    localStorage.setItem('user', JSON.stringify({ _id: 'u1', firstName: 'Test' }));
  }, fakeToken());
  await page.route(
    (url) => url.origin !== APP,
    (route) => {
      const url = route.request().url();
      if (/\/api\/club(\/my)?\?/.test(url)) {
        return route.fulfill({ json: { message: 'ok', clubs, total: clubs.length, page: 1, totalPages: 1 } });
      }
      return url.includes('/api/') ? route.fulfill({ json: {} }) : route.abort();
    }
  );
  await page.goto(`${APP}/tabs/clubs?ionic:mode=${mode}`);
  await expect(page.locator(CARD)).toHaveCount(3);
}

/** Elements that stick out of their card, sideways or below. */
async function outsideCards(page: Page): Promise<string[]> {
  return page.locator(CARD).evaluateAll((cards) =>
    cards.flatMap((card) => {
      const edge = card.getBoundingClientRect();
      return Array.from(card.querySelectorAll('.card-footer *'))
        .filter((el) => {
          const r = el.getBoundingClientRect();
          return r.width > 0 && (r.left < edge.left - 1 || r.right > edge.right + 1 || r.bottom > edge.bottom + 1);
        })
        .map((el) => `${el.tagName}.${el.getAttribute('class')}`);
    })
  );
}

for (const mode of ['ios', 'md']) {
  for (const width of [375, 350]) {
    test(`club cards show upcoming events and fit at ${width} px (${mode})`, async ({ page }) => {
      await openClubs(page, mode, width);
      const cards = page.locator(CARD);

      await expect(cards.nth(0).locator('.upcoming-events')).toHaveText('1234 upcoming events');
      await expect(cards.nth(1).locator('.upcoming-events')).toHaveText('1 upcoming event');
      await expect(cards.nth(2).locator('.upcoming-events')).toHaveCount(0);
      await expect(cards.nth(0)).toContainText('2 Members');
      expect(await outsideCards(page)).toEqual([]);
    });
  }
}
