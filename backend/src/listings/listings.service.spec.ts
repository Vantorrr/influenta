import { ListingsService } from './listings.service';
import { ListingStatus } from '@/types';

function chain(rows: any[]) {
  const qb: any = {
    innerJoin: () => qb,
    where: () => qb,
    andWhere: () => qb,
    orderBy: () => qb,
    getMany: async () => rows,
  };
  return qb;
}

describe('ListingsService create guards', () => {
  const user = {
    id: 'u1',
    role: 'advertiser',
    isBanned: false,
    telegramId: '111',
    firstName: 'Иван',
    companyName: 'Acme',
  };

  function setup(recent: any[] = []) {
    const listingsRepository: any = {
      createQueryBuilder: jest.fn(() => chain(recent)),
      save: jest.fn(async (listing) => listing),
      query: jest.fn(),
    };
    const advertisersRepository: any = {
      findOne: jest.fn(async () => ({ id: 'adv1', userId: 'u1' })),
      create: jest.fn((row) => row),
      save: jest.fn(async (row) => row),
    };
    const usersRepository: any = {
      findOne: jest.fn(async () => ({ ...user })),
    };
    const telegram: any = {
      sendMessage: jest.fn(),
      sendMessageWithButton: jest.fn(),
    };
    const config: any = {
      get: (key: string) => {
        if (key === 'app.listings.dailyLimit') return 5;
        if (key === 'app.listings.duplicateWindowHours') return 24;
        if (key === 'app.moderation.enabled') return true;
        if (key === 'app.moderation.extraStopWords') return [];
        if (key === 'app.admins.telegramIds') return [];
        return undefined;
      },
    };
    const bans: any = { findOne: jest.fn(async () => null) };
    const service = new ListingsService(
      listingsRepository,
      advertisersRepository,
      usersRepository,
      telegram,
      config,
      bans,
    );
    const notify = jest.spyOn(service as any, 'notifyBloggersAboutListing').mockResolvedValue(undefined);
    jest.spyOn(service as any, 'notifyAdminsAboutModeration').mockResolvedValue(undefined);
    jest.spyOn(service as any, 'notifyAuthor').mockResolvedValue(undefined);
    return { service, listingsRepository, notify, usersRepository };
  }

  it('does not save or notify when the title repeats within 24h', async () => {
    const { service, listingsRepository, notify } = setup([
      { title: 'Реклама бота', createdAt: new Date() },
    ]);
    await expect(
      service.create({ title: 'Реклама бота!', description: 'текст' } as any, user as any),
    ).rejects.toThrow(/Похожее объявление/);
    expect(listingsRepository.save).not.toHaveBeenCalled();
    expect(notify).not.toHaveBeenCalled();
  });

  it('does not notify bloggers when stop-words hold the listing', async () => {
    const { service, listingsRepository, notify } = setup();
    const created = await service.create(
      { title: 'Купить VPN', description: 'быстрый доступ' } as any,
      user as any,
    );
    expect(listingsRepository.save).toHaveBeenCalled();
    const saved = listingsRepository.save.mock.calls[0][0];
    expect(saved.status).toBe(ListingStatus.PENDING_MODERATION);
    expect(notify).not.toHaveBeenCalled();
    expect(created.onModeration).toBe(true);
    expect((created as any).moderationHits).toBeUndefined();
  });

  it('notifies bloggers only after a clean listing is saved', async () => {
    const { service, notify } = setup();
    const created = await service.create(
      { title: 'Реклама кофейни', description: 'нужен обзор' } as any,
      user as any,
    );
    expect(created.status).toBe(ListingStatus.ACTIVE);
    expect(notify).toHaveBeenCalledTimes(1);
  });

  it('refuses a banned author before save and notify', async () => {
    const { service, listingsRepository, notify, usersRepository } = setup();
    usersRepository.findOne.mockResolvedValue({ ...user, isBanned: true });
    await expect(
      service.create({ title: 'Реклама кофейни', description: 'текст' } as any, user as any),
    ).rejects.toThrow(/заблокирован/i);
    expect(listingsRepository.save).not.toHaveBeenCalled();
    expect(notify).not.toHaveBeenCalled();
  });
});
