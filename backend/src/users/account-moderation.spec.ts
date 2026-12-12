import {
  applyAccountDeletion,
  banBlockReason,
  isAnonymizedIdentity,
  presentListingAuthor,
} from './account-moderation';

describe('account moderation', () => {
  it('does not let a ban disappear on delete or re-login', () => {
    const user: any = {
      id: 'u1',
      telegramId: '555',
      firstName: 'Иван',
      lastName: 'Петров',
      username: 'ivan',
      companyName: 'Acme',
      isBanned: true,
      isActive: true,
      banReason: 'спам',
      bannedAt: new Date('2026-12-01T00:00:00.000Z'),
    };

    applyAccountDeletion(user, new Date('2026-12-12T00:00:00.000Z'));

    expect(user.telegramId).toBe('555');
    expect(user.isBanned).toBe(true);
    expect(user.banReason).toBe('спам');
    expect(user.isActive).toBe(false);
    expect(user.identityUsername).toBe('ivan');
    expect(user.identityFirstName).toBe('Иван');
    expect(user.firstName).toBe('Удалённый');
    expect(user.username).toBeUndefined();
    expect(user.deletedAt).toBeInstanceOf(Date);

    applyAccountDeletion(user, new Date('2026-12-13T00:00:00.000Z'));
    expect(user.identityFirstName).toBe('Иван');
    expect(user.identityUsername).toBe('ivan');

    expect(banBlockReason(user, null)).toMatch(/спам/);
    expect(banBlockReason(null, { reason: 'спам' })).toMatch(/спам/);
    expect(banBlockReason({ isBanned: false }, null)).toBeNull();
  });

  it('still names a deleted author', () => {
    expect(isAnonymizedIdentity('Удалённый', 'аккаунт')).toBe(true);
    const author = presentListingAuthor({
      id: 'adv',
      companyName: 'Удалённый аккаунт',
      user: {
        id: 'u1',
        telegramId: '555',
        firstName: 'Удалённый',
        lastName: 'аккаунт',
        username: null,
        identityFirstName: 'Иван',
        identityLastName: 'Петров',
        identityUsername: 'ivan',
        isBanned: true,
        banReason: 'спам',
        deletedAt: new Date('2026-12-12T00:00:00.000Z'),
        role: 'advertiser',
      },
    });
    expect(author).toMatchObject({
      userId: 'u1',
      name: 'Иван Петров',
      username: 'ivan',
      telegramId: '555',
      isBanned: true,
      isDeleted: true,
    });
  });
});
