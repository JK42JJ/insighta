import {
  fetchMorningCards,
  fetchMorningCardsWithShortage,
  poolDomainLabels,
} from '../../src/modules/morning-cards/source';

// Fixed clock: the upload window starts Jan 1 (UTC) of the clock's year, so these tests must not
// depend on the wall clock (they broke on 2027-01-01 when 2026 rows fell out of the window).
const NOW = new Date('2026-11-07T00:00:00Z');

function row(id: string, score: number) {
  return {
    relevance_score: score,
    source: 'batch_trend',
    video_pool: {
      video_id: id,
      title: `title ${id}`,
      channel_name: 'chan',
      published_at: new Date('2026-03-01T00:00:00Z'),
      thumbnail_url: `https://i.ytimg.com/vi/${id}/hq.jpg`,
    },
  };
}

describe('pool tag mapping (owner decision 2026-11-07)', () => {
  it('maps each PRD domain to the pool tags the cards are read from', () => {
    expect(poolDomainLabels('work_practice')).toEqual(['비즈니스/커리어']);
    expect(poolDomainLabels('startup_gov_support')).toEqual(['startup', 'policy']);
    expect(poolDomainLabels('ai_tools')).toEqual(['기술/개발']);
  });
});

describe('morning-cards source', () => {
  it('returns cards with the required fields and dedupes videos', async () => {
    const findMany = jest.fn().mockResolvedValue([row('a', 0.9), row('a', 0.8), row('b', 0.7)]);
    const cards = await fetchMorningCards(
      { video_pool_domain_tags: { findMany } },
      'ai_tools',
      5,
      NOW
    );
    expect(cards.map((c) => c.video_id)).toEqual(['a', 'b']);
    for (const c of cards) {
      expect(c.title).toBeTruthy();
      expect(c.channel_name).toBe('chan');
      expect(c.published_at).toBeInstanceOf(Date);
      expect(c.thumbnail_url).toContain('ytimg');
      expect(c.reason.length).toBeGreaterThan(0);
    }
  });

  it('queries the pool tags by mapped labels only and respects the limit', async () => {
    const findMany = jest.fn().mockResolvedValue([row('a', 1), row('b', 1), row('c', 1)]);
    const cards = await fetchMorningCards(
      { video_pool_domain_tags: { findMany } },
      'work_practice',
      2,
      NOW
    );
    expect(cards).toHaveLength(2);
    const args = findMany.mock.calls[0][0];
    expect(args.where.domain.in).toEqual(poolDomainLabels('work_practice'));
  });

  it('excludes out-of-window videos and flags shortage without padding', async () => {
    const old = row('old', 1);
    old.video_pool.published_at = new Date('2025-12-31T23:59:59Z');
    const nodate = row('nodate', 1);
    (nodate.video_pool as { published_at: Date | null }).published_at = null;
    const findMany = jest.fn().mockResolvedValue([old, nodate, row('new', 0.5)]);
    const res = await fetchMorningCardsWithShortage(
      { video_pool_domain_tags: { findMany } },
      'ai_tools',
      5,
      NOW
    );
    expect(res.cards.map((c) => c.video_id)).toEqual(['new']);
    expect(res.shortage).toBe(true);
    const where = findMany.mock.calls[0][0].where.video_pool;
    expect(where.published_at.gte).toEqual(new Date('2026-01-01T00:00:00Z'));
  });

  it('returns zero cards and shortage true for an empty domain', async () => {
    const findMany = jest.fn().mockResolvedValue([]);
    const res = await fetchMorningCardsWithShortage(
      { video_pool_domain_tags: { findMany } },
      'ai_tools'
    );
    expect(res).toEqual({ cards: [], shortage: true });
  });

  it('returns no cards for an empty domain', async () => {
    const findMany = jest.fn().mockResolvedValue([]);
    const cards = await fetchMorningCards({ video_pool_domain_tags: { findMany } }, 'ai_tools');
    expect(cards).toEqual([]);
  });
});

describe('morning-cards reason text from the source', () => {
  it('shows the domain label and no internal score, source or date', async () => {
    const db = {
      video_pool_domain_tags: {
        findMany: jest.fn().mockResolvedValue([row('abcdefghijk', 0.99)]),
      },
    };
    const { cards } = await fetchMorningCardsWithShortage(db as never, 'ai_tools', 10, NOW);
    expect(cards[0]!.reason).toContain('AI 도구');
    expect(cards[0]!.reason).not.toMatch(/관련도|출처|batch_trend|0\.99|\d{4}-\d{2}-\d{2}/);
  });
});
