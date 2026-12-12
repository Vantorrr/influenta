import { listingSpamViolation, titlesAreNearDuplicate } from './listing-spam';

describe('listing spam', () => {
  const now = new Date('2026-12-12T12:00:00.000Z');

  it('treats punctuation and spacing as the same title', () => {
    expect(titlesAreNearDuplicate('Реклама бота', 'реклама  бота!')).toBe(true);
    expect(titlesAreNearDuplicate('Реклама бота', 'Реклама бота 2')).toBe(true);
    expect(titlesAreNearDuplicate('Реклама бота', 'Продвижение бота')).toBe(false);
  });

  it('rejects a near-duplicate inside 24h and a daily cap', () => {
    const recent = [
      { title: 'Реклама бота', createdAt: new Date('2026-12-12T10:00:00.000Z') },
    ];
    expect(
      listingSpamViolation({
        title: 'Реклама бота!!!',
        recent,
        now,
        dailyLimit: 5,
        duplicateWindowHours: 24,
      })?.code,
    ).toBe('duplicate');

    const many = Array.from({ length: 5 }, (_, i) => ({
      title: `Кампания ${i}`,
      createdAt: new Date('2026-12-12T08:00:00.000Z'),
    }));
    const capped = listingSpamViolation({
      title: 'Совсем другое',
      recent: many,
      now,
      dailyLimit: 5,
      duplicateWindowHours: 24,
    });
    expect(capped?.code).toBe('daily_limit');
    expect(capped?.message).toMatch(/не больше 5/);

    expect(
      listingSpamViolation({
        title: 'Совсем другое',
        recent: many.slice(0, 4),
        now,
        dailyLimit: 5,
        duplicateWindowHours: 24,
      }),
    ).toBeNull();
  });

  it('ignores titles older than the window', () => {
    expect(
      listingSpamViolation({
        title: 'Реклама бота',
        recent: [{ title: 'Реклама бота', createdAt: new Date('2026-12-10T12:00:00.000Z') }],
        now,
        dailyLimit: 5,
        duplicateWindowHours: 24,
      }),
    ).toBeNull();
  });
});
