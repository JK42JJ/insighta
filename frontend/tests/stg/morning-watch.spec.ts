import { test, expect, type Page } from '@playwright/test';

// The screens before the edition app (2026-12-18), kept at /morning-cards?view=classic, on the
// deployed staging site (the edition app has its own spec, edition.spec.ts). User-test structure
// (decision 2026-11-14): every signed-in account reads the shared briefs; the experiment UI
// (today's videos, viewing order, judgments) belongs to the main account only. The staging test
// account is a participant. Design v12 (2026-12-05): the app menu under the screen (home, article,
// video, profile); home -> brief -> a sentence docks its video at the top of the article -> closed ->
// the player's full view opens the video screen -> the menu's article returns to the brief at that
// video's line; the brief reaction is saved; the screen never asks a route of the experiment (a new
// account, not on the test list, is refused by those routes on the server).

const EMAIL = process.env.STG_TEST_EMAIL ?? '';
const PASSWORD = process.env.STG_TEST_PASSWORD ?? '';
const API = '/api/v1/morning-feed';
/** watch-design.ts WATCH_ONB_SEEN_KEY */
const ONB_SEEN_KEY = 'mf_watch_onb_seen';
/** The player's docking and the sentence's scroll under it. */
const SHEET_SETTLE_MS = 1200;
const LOAD_TIMEOUT_MS = 25_000;
const TOP = '[data-testid="mf-stack-layer"][data-top]';

async function signIn(page: Page): Promise<void> {
  await page.goto('/login/classic'); // /login now shows the intro landing to signed-out visitors (2026-11-24)
  await page.locator('input#email').fill(EMAIL);
  await page.locator('input#password').fill(PASSWORD);
  await page.locator('form button[type="submit"]').click();
  await expect(page).not.toHaveURL(/\/login/);
}

test('morning watch: a participant reads a brief, opens its evidence and comes back; the reaction is saved (phone 390x844)', async ({
  page,
}, info) => {
  expect(EMAIL, 'STG_TEST_EMAIL is not set').not.toBe('');
  await page.setViewportSize({ width: 390, height: 844 });
  await page.addInitScript((key) => {
    try {
      window.localStorage.setItem(key, '1');
    } catch {
      /* storage blocked: the onboarding would show */
    }
  }, ONB_SEEN_KEY);
  const experimentCalls: string[] = [];
  page.on('request', (r) => {
    if (/\/morning-feed\/(watch\/|judgments|history)/.test(r.url())) experimentCalls.push(r.url());
  });
  const briefReads: Array<{ url: string; status: number }> = [];
  page.on('response', (r) => {
    if (r.url().includes(`${API}/pages?`) && r.request().method() === 'GET')
      briefReads.push({ url: r.url(), status: r.status() });
  });
  await signIn(page);
  briefReads.length = 0;
  await page.goto('/morning-cards?view=classic');

  // the brief home (v12): Insighta and the date (a button to the past briefs) in one row, the
  // domain chips over the headline, always 브리프 읽기; the app menu with home chosen
  const homeEl = page.locator(`${TOP} [data-testid="mf-home"]`);
  await expect(homeEl).toBeVisible({ timeout: LOAD_TIMEOUT_MS });
  await expect(page.getByTestId('mf-home-goal')).toHaveCount(0);
  await expect(page.locator('.mf-home-top').getByLabel('Insighta').first()).toBeVisible();
  await expect(page.getByTestId('mf-home-seen')).toHaveText(/^\d+월 \d+일 [일월화수목금토]요일$/);
  await expect(page.getByTestId('mf-home-enter')).toContainText('브리프 읽기');
  const dateButton = page.getByTestId('mf-home-past');
  await expect(dateButton).toHaveText(/^\d+월 \d+일 [일월화수목금토]요일$/);
  expect((await dateButton.boundingBox())?.height).toBe(44);
  await expect(page.locator('[data-testid="mf-home-chip"][data-on]')).toHaveCount(1);
  await expect(page.getByTestId('mf-nav')).toBeVisible();
  await expect(page.getByTestId('mf-nav-home')).toHaveAttribute('data-on', '');
  await expect(homeEl).not.toContainText('지난 브리프');
  // the date opens the past briefs; the browser's back returns to the same home
  await dateButton.click();
  await expect(page.locator(`${TOP} [data-testid="mf-past"]`)).toBeVisible();
  await page.goBack();
  await expect(homeEl).toBeVisible();
  // textContent: the text may still be hidden while its fonts load (innerText would be empty)
  const headline = ((await page.getByTestId('mf-home-headline').textContent()) ?? '').trim();
  expect(headline).not.toBe('');

  // the shown brief was read ahead when the home was entered (a good answer), so opening it reads
  // nothing again
  const chipCount = await page.getByTestId('mf-home-chip').count();
  await expect
    .poll(() => briefReads.length, { timeout: LOAD_TIMEOUT_MS })
    .toBeGreaterThanOrEqual(chipCount);
  expect(briefReads.map((r) => r.status).filter((x) => x !== 200)).toEqual([]);
  const readsBefore = briefReads.length;
  await page.getByTestId('mf-home-enter').click();
  const brief = page.locator(`${TOP} [data-testid="mf-page"]`);
  await expect(brief).toBeVisible();
  await expect(brief.getByTestId('mf-page-headline')).toHaveText(headline);
  await expect(brief.getByTestId('mf-page-core')).toBeVisible();
  await expect(page.getByTestId('mf-page-skeleton')).toHaveCount(0);
  expect(briefReads.length).toBe(readsBefore);
  await expect(page.getByTestId('mf-nav-article')).toHaveAttribute('data-on', '');
  await expect(brief.getByTestId('mf-page-videos')).toContainText('근거가 된 영상');
  // no experiment UI for a participant
  await expect(brief.getByTestId('mf-page-today')).toHaveCount(0);
  await expect(brief.getByTestId('mf-page-order')).toHaveCount(0);

  // the text carries no source marks; a sentence docks its video at the top of the article (the
  // player plays there, at least 200 x 200), the sentence lit under it; closing it keeps the article
  const scroll = brief.getByTestId('mf-page-scroll');
  await expect(brief.getByTestId('mf-page-cite')).toHaveCount(0);
  const cite = brief.getByTestId('mf-page-core').locator('.mf-page-sent[data-tap]').last();
  await cite.scrollIntoViewIfNeeded();
  const dock = page.getByTestId('mf-dock');
  await cite.click();
  await expect(dock).toBeVisible();
  await expect(dock.locator('iframe')).toHaveCount(1, { timeout: LOAD_TIMEOUT_MS });
  const frame = await dock.locator('iframe').boundingBox();
  expect(frame?.width).toBeGreaterThanOrEqual(200);
  expect(frame?.height).toBeGreaterThanOrEqual(200);
  await expect(brief.locator('.mf-page-sent[data-lit]')).toHaveCount(1);
  await page.waitForTimeout(SHEET_SETTLE_MS);
  await info.attach('dock-player', { body: await page.screenshot(), contentType: 'image/png' });
  // the lit sentence is under the player and over the app menu
  const dockBottom = await dock.evaluate((el) => el.getBoundingClientRect().bottom);
  const lit = (await brief.locator('.mf-page-sent[data-lit]').boundingBox())!;
  expect(lit.y).toBeGreaterThanOrEqual(dockBottom - 1);
  expect(lit.y).toBeLessThan(844);
  await page.getByTestId('mf-dock-close').click();
  await expect(dock).toHaveCount(0);
  await expect(brief.locator('.mf-page-sent[data-lit]')).toHaveCount(0);
  // the browser's back closes the player, not the article
  await cite.click();
  await expect(dock).toBeVisible();
  await page.goBack();
  await expect(dock).toHaveCount(0);
  await expect(brief.getByTestId('mf-page-headline')).toBeVisible();
  await expect(scroll).toBeVisible();

  // the player's full view opens the video screen (the menu dark, video chosen); the menu's
  // article returns to the brief at that video's line with the player docked again
  await cite.click();
  await page.waitForTimeout(SHEET_SETTLE_MS);
  await page.getByTestId('mf-dock-full').click();
  const video = page.locator(`${TOP} [data-testid="mf-video"]`);
  await expect(video).toBeVisible({ timeout: LOAD_TIMEOUT_MS });
  await expect(page.getByTestId('mf-nav-video')).toHaveAttribute('data-on', '');
  await expect(video.locator('iframe')).toHaveCount(1, { timeout: LOAD_TIMEOUT_MS });
  await info.attach('evidence-video', { body: await page.screenshot(), contentType: 'image/png' });
  await page.getByTestId('mf-nav-article').click();
  await expect(page.locator(`${TOP} [data-testid="mf-page"]`)).toBeVisible({ timeout: 5000 });
  await expect(dock).toBeVisible({ timeout: LOAD_TIMEOUT_MS });
  await expect(brief.locator('.mf-page-sent[data-lit]')).toHaveCount(1);
  await page.getByTestId('mf-dock-close').click();
  await expect(dock).toHaveCount(0);

  // the reaction: shown at once, saved with the viewer, domain and date. The account may have
  // answered this brief in an earlier run, so the other answer is pressed (a change is saved).
  const yes = brief.getByTestId('mf-page-feedback-yes');
  const wasYes = (await yes.getAttribute('data-on')) !== null;
  const press = wasYes ? brief.getByTestId('mf-page-feedback-no') : yes;
  const saved = page.waitForResponse(
    (r) => r.url().includes(`${API}/pages/feedback`) && r.request().method() === 'POST'
  );
  await press.click();
  const res = await saved;
  expect(res.status()).toBe(200);
  const sent = res.request().postDataJSON() as { cell: string; date: string; value: string };
  expect(sent.value).toBe(wasYes ? 'not_useful' : 'useful');
  expect(sent.date).toMatch(/^\d{4}-\d{2}-\d{2}$/);
  await expect(press).toHaveAttribute('data-on', '');

  // a participant never asked a route of the experiment
  expect(experimentCalls).toEqual([]);
});
