import { test, expect, type Page } from '@playwright/test';

// The edition app (/morning-cards?view=watch, WO-2026-12-18-edition-app; one page per field since
// WO-2026-12-19-edition-usability) on the deployed staging site with the staging test account (a
// participant): the first unread field's page is drawn from the real briefs with its headline,
// the stills of its videos and the start of its text on the first screen, with no empty band and
// no layout shift; nothing is opened to read; the next field is one touch in the lower part and
// keeps the place of the one before; a source mark docks the real YouTube player over the text
// and its sentence is never left under the player; a sentence can be kept and is listed under
// saved; save and the reaction are stored; the screen never asks a route of the experiment.

const EMAIL = process.env.STG_TEST_EMAIL ?? '';
const PASSWORD = process.env.STG_TEST_PASSWORD ?? '';
const API = '/api/v1/morning-feed';
/** watch-design.ts WATCH_ONB_SEEN_KEY */
const ONB_SEEN_KEY = 'mf_watch_onb_seen';
/** use-read-record.ts READ_RECORD_KEY */
const READ_RECORD_KEY = 'insighta-edition-read';
/** use-saved-lines.ts SAVED_LINES_KEY */
const SAVED_LINES_KEY = 'insighta-edition-lines';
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

test('edition: a participant reads a field, goes on to the next, plays a source, keeps a sentence and reacts (phone 390x844)', async ({
  page,
}, info) => {
  expect(EMAIL, 'STG_TEST_EMAIL is not set').not.toBe('');
  await page.setViewportSize({ width: 390, height: 844 });
  await page.addInitScript(
    ([onb, read, lines]) => {
      try {
        window.localStorage.setItem(onb!, '1');
        // every run starts with nothing read or kept: the edition opens at its first field
        if (!window.sessionStorage.getItem('e2e-started')) {
          window.localStorage.removeItem(read!);
          window.localStorage.removeItem(lines!);
          window.sessionStorage.setItem('e2e-started', '1');
        }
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
    [ONB_SEEN_KEY, READ_RECORD_KEY, SAVED_LINES_KEY]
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

  // today: the menu with 오늘 chosen, one page per field with a brief, no shift
  const root = page.getByTestId('ed-root');
  await expect(root).toBeVisible({ timeout: LOAD_TIMEOUT_MS });
  await expect(page.getByTestId('mf-watch-root')).toHaveCount(0);
  await expect(page.getByTestId('ed-nav-cover')).toHaveAttribute('aria-current', 'page');
  const pages = page.getByTestId('ed-cover');
  const fieldCount = await pages.count();
  expect(fieldCount).toBeGreaterThan(1);
  const first = pages.first();
  await expect(first).toBeInViewport();
  const article = first.getByTestId('ed-article');
  const headline = ((await first.getByTestId('ed-headline').textContent()) ?? '').trim();
  expect(headline).not.toBe('');
  await expect(first.getByTestId('ed-facts')).toContainText(/영상 \d+편.*\d+분에 읽습니다/);
  // nothing is opened to read: there is no read button, and the text starts on the first screen
  await expect(page.getByTestId('ed-read')).toHaveCount(0);
  // what stays under the text is the menu only
  const chrome = page.getByTestId('ed-chrome');
  const barTop = (await chrome.boundingBox())!.y;
  expect(barTop).toBeGreaterThan(844 * 0.9);
  await expect(page.getByTestId('ed-next')).toHaveCount(0);
  // one row names the fields and marks the one on screen; the page does not say its field again
  const tabs = page.getByTestId('ed-ftabs').getByRole('tab');
  expect(await tabs.count()).toBe(fieldCount);
  await expect(tabs.first()).toHaveAttribute('aria-selected', 'true');
  await expect(first.locator('.ed-badge')).toHaveCount(0);
  const firstPara = (await article.locator('.ed-para').first().boundingBox())!;
  expect(firstPara.y).toBeLessThan(barTop - 60);
  // the headline is the largest text of the page and in the upper part
  const headlinePx = await first
    .getByTestId('ed-headline')
    .evaluate((el) => parseFloat(getComputedStyle(el).fontSize));
  const sizes = await article.evaluate((el) =>
    [...el.querySelectorAll<HTMLElement>('*')]
      .filter((x) => x.children.length === 0 && (x.textContent ?? '').trim() !== '')
      .map((x) => parseFloat(getComputedStyle(x).fontSize))
  );
  expect(Math.max(...sizes)).toBe(headlinePx);
  // the stills of the brief are above it, and it starts in the upper half
  const headTop = (await first.getByTestId('ed-headline').boundingBox())!.y;
  expect(headTop).toBeLessThan(844 * 0.5);
  expect((await first.getByTestId('ed-art-hint').boundingBox())!.y).toBeLessThan(headTop);
  // no band of the first screen taller than 15 % is empty above the bar
  const blank = await first.evaluate((el, top) => {
    const rows = new Uint8Array(Math.round(top));
    const mark = (r: DOMRect): void => {
      for (
        let y = Math.max(0, Math.floor(r.top));
        y < Math.min(rows.length, Math.ceil(r.bottom));
        y++
      )
        rows[y] = 1;
    };
    const w = document.createTreeWalker(el, NodeFilter.SHOW_TEXT);
    const range = document.createRange();
    while (w.nextNode()) {
      if (!(w.currentNode.textContent ?? '').trim()) continue;
      range.selectNodeContents(w.currentNode);
      for (const r of range.getClientRects()) mark(r);
    }
    for (const im of el.querySelectorAll('img')) mark(im.getBoundingClientRect());
    // the top and the row of fields stand above the pages
    for (const x of document.querySelectorAll(
      '[data-testid=ed-topbar] > *, [data-testid=ed-ftabs] button'
    ))
      mark(x.getBoundingClientRect());
    let worst = 0;
    let run = 0;
    for (let y = 0; y < rows.length; y++) {
      run = rows[y] ? 0 : run + 1;
      worst = Math.max(worst, run);
    }
    return worst;
  }, barTop);
  expect(blank).toBeLessThan(844 * 0.15);
  // every field's brief is read once when the edition opens, each with a good answer
  await expect
    .poll(() => briefReads.length, { timeout: LOAD_TIMEOUT_MS })
    .toBeGreaterThanOrEqual(fieldCount - 1);
  expect(briefReads.map((r) => r.status).filter((x) => x !== 200)).toEqual([]);
  // the stills of what the brief was made from are drawn, in frames that had their size
  await page.waitForTimeout(700);
  const stills = await first
    .locator('.ed-hero img')
    .evaluateAll((imgs) =>
      (imgs as HTMLImageElement[]).map((i) => i.complete && i.naturalWidth > 0)
    );
  expect(stills.length).toBeGreaterThan(0);
  expect(stills).not.toContain(false);
  expect(await shiftSince(page)).toBeLessThan(SHIFT_MAX);
  await info.attach('first-screen', { body: await page.screenshot(), contentType: 'image/png' });

  // reading on: the menu gives its room to the text; nothing is read again
  const readsBefore = briefReads.length;
  await article.evaluate((el) => el.scrollTo({ top: 420 }));
  await expect(page.getByTestId('ed-chrome')).toHaveAttribute('data-slim', '');
  // the logo row and the row of fields go with it, and a short move up brings both back
  await expect(page.getByTestId('ed-top')).toHaveAttribute('data-slim', '');
  await expect(page.getByTestId('ed-top')).not.toBeInViewport();
  expect(briefReads.length).toBe(readsBefore);
  await article.evaluate((el) => el.scrollTo({ top: 340 }));
  await expect(page.getByTestId('ed-top')).not.toHaveAttribute('data-slim', '');
  await expect(page.getByTestId('ed-ftabs')).toBeInViewport();

  // the next field: one touch on its name in the row shows its page from its top; going back
  // shows the first field where it was left
  await tabs.nth(1).click();
  const second = pages.nth(1);
  await expect(second).toBeInViewport({ ratio: 0.99 });
  await expect(tabs.nth(1)).toHaveAttribute('aria-selected', 'true');
  expect(await second.getByTestId('ed-article').evaluate((el) => el.scrollTop)).toBe(0);
  expect(((await second.getByTestId('ed-headline').textContent()) ?? '').trim()).not.toBe(headline);
  await page.getByTestId('ed-pager').evaluate((el) => el.scrollTo({ left: 0 }));
  await expect(first).toBeInViewport({ ratio: 0.99 });
  expect(await article.evaluate((el) => el.scrollTop)).toBeGreaterThan(300);
  await shiftSince(page);

  // a source mark is the video's number at note size; touching it docks the real player (at least
  // 200 x 200) over the text, and its sentence is lit and wholly under the player
  const mark = article.getByTestId('ed-ref').first();
  await expect(mark).toHaveCSS('font-size', '11px');
  await expect(mark).toHaveText(/^\d+$/);
  await mark.scrollIntoViewIfNeeded();
  await mark.click();
  const dock = first.getByTestId('ed-dock');
  await expect(dock).toBeVisible();
  await expect(dock.locator('.ed-dock-video img')).toHaveCount(1);
  await expect(dock.locator('iframe')).toHaveCount(1, { timeout: LOAD_TIMEOUT_MS });
  const frame = await dock.locator('iframe').boundingBox();
  expect(frame?.width).toBeGreaterThanOrEqual(200);
  expect(frame?.height).toBeGreaterThanOrEqual(200);
  await expect(article.locator('.ed-sent[data-on]')).toHaveCount(1);
  await expect(first.getByTestId('ed-dock-at')).toHaveText(/^영상 \d+ · \d+:\d\d/);
  const dockBottom = await dock.evaluate((el) => el.getBoundingClientRect().bottom);
  const lit = (await article.locator('.ed-sent[data-on]').boundingBox())!;
  expect(lit.y).toBeGreaterThanOrEqual(dockBottom - 1);
  expect(lit.y).toBeLessThan(844);
  await info.attach('dock-player', { body: await page.screenshot(), contentType: 'image/png' });

  // the video view is the same player with the used parts under it; back to the text; closed
  await first.getByTestId('ed-dock-mode').click();
  const video = first.getByTestId('ed-video');
  await expect(video).toBeVisible();
  await expect(dock.locator('iframe')).toHaveCount(1);
  expect(await video.locator('.ed-part').count()).toBeGreaterThan(0);
  await info.attach('video-view', { body: await page.screenshot(), contentType: 'image/png' });
  await first.getByTestId('ed-dock-mode').click();
  await expect(video).not.toBeVisible();
  await first.getByTestId('ed-dock-close').click();
  await expect(dock).toHaveCount(0);
  await expect(article.locator('.ed-sent[data-on]')).toHaveCount(0);

  // a sentence is kept by touching it: marked in the text and listed under saved (on the device)
  const sentence = article.locator('.ed-sent').nth(1);
  await sentence.scrollIntoViewIfNeeded();
  // a sentence runs over several lines: the touch lands on the middle of its first line
  const line = await sentence.evaluate((el) => {
    const r = el.getClientRects()[0]!;
    return { x: r.left + r.width / 2, y: r.top + r.height / 2 };
  });
  await page.mouse.click(line.x, line.y);
  const pill = first.getByTestId('ed-pill');
  await expect(pill).toBeVisible();
  expect((await pill.boundingBox())!.y).toBeGreaterThan(844 * 0.55);
  await pill.getByTestId('ed-line-keep').click();
  await expect(article.locator('.ed-sent[data-kept]')).toHaveCount(1);
  await pill.getByTestId('ed-line-close').click();
  await info.attach('kept-sentence', { body: await page.screenshot(), contentType: 'image/png' });

  // the headline is kept from the end of the text; a save is stored, and taken back so the
  // account is left as it was
  const save = first.getByTestId('ed-save-end');
  await save.scrollIntoViewIfNeeded();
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

  // saved: the kept sentence is there and is let go, so the next run starts clean; the index
  // lists the eight fields and its count is of the fields with a brief
  // (the menu gave its room to the text on the way down: a small move up brings it back)
  await article.evaluate((el) => el.scrollBy(0, -60));
  await expect(page.getByTestId('ed-chrome')).not.toHaveAttribute('data-slim', '');
  await page.getByTestId('ed-nav-saved').click();
  await expect(page.getByTestId('ed-line')).toHaveCount(1);
  await expect(page.getByTestId('ed-lines-copy')).toBeVisible();
  await page.getByTestId('ed-line').getByLabel('문장 저장 취소').click();
  await expect(page.getByTestId('ed-line')).toHaveCount(0);
  await page.getByTestId('ed-nav-index').click();
  await expect(page.getByTestId('ed-index').locator('.ed-item')).toHaveCount(8);
  await expect(page.locator('button.ed-head-meta')).toHaveText(
    new RegExp('^\\d+ / ' + fieldCount + ' 읽음$')
  );
  // an index row shows its field on today's screen
  await page.getByTestId('ed-index').locator('.ed-item:not([disabled])').nth(1).click();
  await expect(page.getByTestId('ed-nav-cover')).toHaveAttribute('aria-current', 'page');
  await expect(pages.nth(1)).toBeInViewport({ ratio: 0.99 });

  expect(pageErrors).toEqual([]);
  // a participant never asked a route of the experiment
  expect(experimentCalls).toEqual([]);
});
