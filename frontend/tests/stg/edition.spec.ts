import { test, expect, type Page } from '@playwright/test';

// The edition app (/morning-cards?view=watch, WO-2026-12-18-edition-app, laid out again in
// WO-2026-12-19-edition-usability) on the deployed staging site with the staging test account (a
// participant): the cover of the first unread field is drawn from the real briefs, headline first,
// with no picture and no layout shift; opening its brief reads nothing again; a source mark docks
// the real YouTube player over the text and its sentence is never left under the player; the video
// view uses that same player; save and the reaction are stored; back, save, share and next are in
// the lower part of the screen; the screen never asks a route of the experiment.

const EMAIL = process.env.STG_TEST_EMAIL ?? '';
const PASSWORD = process.env.STG_TEST_PASSWORD ?? '';
const API = '/api/v1/morning-feed';
/** watch-design.ts WATCH_ONB_SEEN_KEY */
const ONB_SEEN_KEY = 'mf_watch_onb_seen';
/** use-read-record.ts READ_RECORD_KEY */
const READ_RECORD_KEY = 'insighta-edition-read';
const LOAD_TIMEOUT_MS = 25_000;
/** A layout shift under this is rounding (the browser reports no shift as 0). */
const SHIFT_MAX = 0.01;

async function signIn(page: Page): Promise<void> {
  await page.goto('/login/classic');
  await page.locator('input#email').fill(EMAIL);
  await page.locator('input#password').fill(PASSWORD);
  await page.locator('form button[type="submit"]').click();
  await expect(page).not.toHaveURL(/\/login/);
}

const shiftSince = (page: Page): Promise<number> =>
  page.evaluate(() => {
    const w = window as unknown as { __shift: number[] };
    return w.__shift.splice(0).reduce((a, b) => a + b, 0);
  });

test('edition: a participant reads a brief from its cover, plays a source and reacts (phone 390x844)', async ({
  page,
}, info) => {
  expect(EMAIL, 'STG_TEST_EMAIL is not set').not.toBe('');
  await page.setViewportSize({ width: 390, height: 844 });
  await page.addInitScript(
    ([onb, read]) => {
      try {
        window.localStorage.setItem(onb!, '1');
        // every run starts with nothing read: the edition opens at its first field
        window.localStorage.removeItem(read!);
      } catch {
        /* storage blocked */
      }
      const w = window as unknown as { __shift: number[] };
      w.__shift = [];
      new PerformanceObserver((list) => {
        for (const e of list.getEntries()) {
          const s = e as unknown as { value: number; hadRecentInput: boolean };
          if (!s.hadRecentInput) w.__shift.push(s.value);
        }
      }).observe({ type: 'layout-shift', buffered: true });
    },
    [ONB_SEEN_KEY, READ_RECORD_KEY]
  );
  const experimentCalls: string[] = [];
  page.on('request', (r) => {
    if (/\/morning-feed\/(watch\/|judgments|history)/.test(r.url())) experimentCalls.push(r.url());
  });
  const briefReads: Array<{ url: string; status: number }> = [];
  page.on('response', (r) => {
    if (r.url().includes(`${API}/pages?`) && r.request().method() === 'GET')
      briefReads.push({ url: r.url(), status: r.status() });
  });
  const pageErrors: string[] = [];
  page.on('pageerror', (e) => pageErrors.push(String(e)));

  await signIn(page);
  briefReads.length = 0;
  await page.goto('/morning-cards?view=watch');

  // the cover: the menu with 오늘 chosen, one cover per field with a brief, no picture, no shift
  const root = page.getByTestId('ed-root');
  await expect(root).toBeVisible({ timeout: LOAD_TIMEOUT_MS });
  await expect(page.getByTestId('mf-watch-root')).toHaveCount(0);
  await expect(page.getByTestId('ed-nav-cover')).toHaveAttribute('aria-current', 'page');
  const covers = page.getByTestId('ed-cover');
  const fieldCount = await covers.count();
  expect(fieldCount).toBeGreaterThan(0);
  await expect(page.getByTestId('ed-tab-cover').locator('img')).toHaveCount(0);
  const cover = covers.first();
  await expect(cover).toBeInViewport();
  const headline = ((await cover.getByTestId('ed-headline').textContent()) ?? '').trim();
  expect(headline).not.toBe('');
  await expect(cover.getByTestId('ed-facts')).toContainText(/영상 \d+편.*\d+분에 읽습니다/);
  await expect(cover.getByTestId('ed-facts')).toContainText('영상 출처');
  // the headline is the first and the largest thing of the cover
  const sizes = await cover.evaluate((el) =>
    [...el.querySelectorAll<HTMLElement>('.ed-page-in *')]
      .filter((x) => x.children.length === 0 && (x.textContent ?? '').trim() !== '')
      .map((x) => parseFloat(getComputedStyle(x).fontSize))
  );
  const headlinePx = await cover
    .locator('h2')
    .evaluate((el) => parseFloat(getComputedStyle(el).fontSize));
  expect(Math.max(...sizes)).toBe(headlinePx);
  expect((await cover.locator('h2').boundingBox())!.y).toBeLessThan(844 * 0.25);
  // every field's brief is read once when the edition opens, each with a good answer
  await expect
    .poll(() => briefReads.length, { timeout: LOAD_TIMEOUT_MS })
    .toBeGreaterThanOrEqual(fieldCount - 1);
  expect(briefReads.map((r) => r.status).filter((x) => x !== 200)).toEqual([]);
  await page.waitForTimeout(500);
  expect(await shiftSince(page)).toBeLessThan(SHIFT_MAX);
  await info.attach('cover', { body: await page.screenshot(), contentType: 'image/png' });
  // the read button is the seal colour and 56 px high (the reset must not undo it)
  const read = cover.getByTestId('ed-read');
  expect((await read.boundingBox())?.height).toBe(52);
  await expect(read).toHaveCSS('background-color', 'rgb(42, 46, 53)');
  expect((await read.boundingBox())!.y).toBeGreaterThan(844 * 0.55);

  // the brief: the same headline, nothing read again, small stills already drawn, no shift
  const readsBefore = briefReads.length;
  await read.click();
  const article = page.getByTestId('ed-article');
  await expect(article).toBeVisible();
  await expect(article.locator('h2')).toHaveText(headline);
  await expect(article.getByTestId('ed-ref').first()).toBeVisible();
  // the text starts in the first screen
  expect((await article.locator('.ed-para').first().boundingBox())!.y).toBeLessThan(844 * 0.5);
  expect(briefReads.length).toBe(readsBefore);
  await page.waitForTimeout(700);
  const stills = await article
    .locator('.ed-src-pic img')
    .evaluateAll((imgs) =>
      (imgs as HTMLImageElement[]).map((i) => i.complete && i.naturalWidth > 0)
    );
  expect(stills.length).toBeGreaterThan(0);
  expect(stills).not.toContain(false);
  await shiftSince(page);
  await page.waitForTimeout(800);
  expect(await shiftSince(page)).toBeLessThan(SHIFT_MAX);

  // a source mark is the video's number at note size; touching it docks the real player (at least
  // 200 x 200) over the text, and its sentence is lit and wholly under the player
  const mark = article.getByTestId('ed-ref').first();
  await expect(mark).toHaveCSS('font-size', '11px');
  await expect(mark).toHaveText(/^\d+$/);
  await mark.click();
  const dock = page.getByTestId('ed-dock');
  await expect(dock).toBeVisible();
  await expect(dock.locator('.ed-dock-video img')).toHaveCount(1);
  await expect(dock.locator('iframe')).toHaveCount(1, { timeout: LOAD_TIMEOUT_MS });
  const frame = await dock.locator('iframe').boundingBox();
  expect(frame?.width).toBeGreaterThanOrEqual(200);
  expect(frame?.height).toBeGreaterThanOrEqual(200);
  await expect(article.locator('.ed-sent[data-on]')).toHaveCount(1);
  await expect(page.getByTestId('ed-dock-at')).toHaveText(/^영상 \d+ · \d+:\d\d/);
  const dockBottom = await dock.evaluate((el) => el.getBoundingClientRect().bottom);
  const lit = (await article.locator('.ed-sent[data-on]').boundingBox())!;
  expect(lit.y).toBeGreaterThanOrEqual(dockBottom - 1);
  expect(lit.y).toBeLessThan(844 - 56);
  await info.attach('dock-player', { body: await page.screenshot(), contentType: 'image/png' });

  // the video view is the same player with the used parts under it; back to the text; closed
  await page.getByTestId('ed-dock-mode').click();
  const video = page.getByTestId('ed-video');
  await expect(video).toBeVisible();
  await expect(dock.locator('iframe')).toHaveCount(1);
  expect(await video.locator('.ed-part').count()).toBeGreaterThan(0);
  await info.attach('video-view', { body: await page.screenshot(), contentType: 'image/png' });
  await page.getByTestId('ed-dock-mode').click();
  await expect(video).not.toBeVisible();
  await expect(dock.locator('iframe')).toHaveCount(1);
  await page.getByTestId('ed-dock-close').click();
  await expect(dock).toHaveCount(0);
  await expect(article.locator('.ed-sent[data-on]')).toHaveCount(0);

  // back, save, share and the next brief are in the bar at the bottom; a save is stored, and
  // taken back so the account is left as it was
  const bar = page.getByTestId('ed-bar');
  expect((await bar.boundingBox())!.y).toBeGreaterThan(844 * 0.55);
  await expect(bar.locator('button')).toHaveCount(4);
  const save = bar.getByTestId('ed-art-save');
  const wasSaved = (await save.getAttribute('aria-pressed')) === 'true';
  for (const to of [!wasSaved, wasSaved]) {
    const stored = page.waitForResponse(
      (r) => r.url().includes(`${API}/pages/save`) && r.request().method() === 'POST'
    );
    await save.click();
    expect((await stored).status()).toBe(200);
    await expect(save).toHaveAttribute('aria-pressed', String(to));
  }

  // the reaction: shown at once, saved with the domain and date. The account may have answered
  // this brief in an earlier run, so the other answer is pressed (a change is saved).
  const yes = article.getByTestId('ed-react-yes');
  await yes.scrollIntoViewIfNeeded();
  const wasYes = (await yes.getAttribute('aria-pressed')) === 'true';
  const press = wasYes ? article.getByTestId('ed-react-no') : yes;
  const saved = page.waitForResponse(
    (r) => r.url().includes(`${API}/pages/feedback`) && r.request().method() === 'POST'
  );
  await press.click();
  const res = await saved;
  expect(res.status()).toBe(200);
  const sent = res.request().postDataJSON() as { cell: string; date: string; value: string };
  expect(sent.value).toBe(wasYes ? 'not_useful' : 'useful');
  expect(sent.date).toMatch(/^\d{4}-\d{2}-\d{2}$/);
  await expect(press).toHaveAttribute('aria-pressed', 'true');

  // the browser's back closes the brief; the cover is the same one; the index marks nothing read
  // that was not read to its end, and its count is of the fields with a brief
  await page.goBack();
  await expect(page.getByTestId('ed-push')).toHaveCount(0);
  await expect(cover).toBeInViewport();
  await page.getByTestId('ed-nav-index').click();
  await expect(page.getByTestId('ed-index').locator('.ed-item')).toHaveCount(8);
  await expect(page.locator('button.ed-head-meta')).toHaveText(
    new RegExp('^\\d+ / ' + fieldCount + ' 읽음$')
  );

  expect(pageErrors).toEqual([]);
  // a participant never asked a route of the experiment
  expect(experimentCalls).toEqual([]);
});
