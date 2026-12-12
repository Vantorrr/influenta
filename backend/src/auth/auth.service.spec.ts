import { UnauthorizedException } from '@nestjs/common';
import { AuthService } from './auth.service';

describe('AuthService ban survives delete and re-login', () => {
  function setup() {
    const usersRepository: any = {
      findOne: jest.fn(),
      save: jest.fn(async (user) => user),
      create: jest.fn((row) => row),
      query: jest.fn(),
    };
    const bans: any = {
      findOne: jest.fn(async () => null),
      create: jest.fn((row) => row),
      save: jest.fn(async (row) => row),
      delete: jest.fn(),
    };
    const jwt: any = { sign: jest.fn(() => 'token') };
    const config: any = { get: jest.fn(() => undefined) };
    const telegram: any = { getUserInfo: jest.fn(), sendMessage: jest.fn() };
    const service = new AuthService(usersRepository, bans, jwt, config, telegram);
    return { service, usersRepository, bans, jwt };
  }

  it('keeps telegramId and the ban when the account is deleted', async () => {
    const { service, usersRepository } = setup();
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
      role: 'advertiser',
    };
    usersRepository.findOne.mockResolvedValue(user);

    await service.deleteAccount('u1');

    expect(user.telegramId).toBe('555');
    expect(user.isBanned).toBe(true);
    expect(user.banReason).toBe('спам');
    expect(user.isActive).toBe(false);
    expect(user.identityUsername).toBe('ivan');
    expect(user.firstName).toBe('Удалённый');
  });

  it('does not restore or recreate a banned telegramId', async () => {
    const { service, usersRepository, bans, jwt } = setup();
    const user: any = {
      id: 'u1',
      telegramId: '555',
      firstName: 'Удалённый',
      lastName: 'аккаунт',
      isBanned: true,
      isActive: false,
      banReason: 'спам',
      deletedAt: new Date(),
      role: 'advertiser',
      onboardingCompleted: false,
    };
    usersRepository.findOne.mockResolvedValue(user);
    bans.findOne.mockResolvedValue({ telegramId: '555', reason: 'спам' });

    await expect(
      service.authenticateWithTelegram({ user: { id: 555, first_name: 'Новый' } }),
    ).rejects.toBeInstanceOf(UnauthorizedException);

    expect(user.isActive).toBe(false);
    expect(user.isBanned).toBe(true);
    expect(user.firstName).toBe('Удалённый');
    expect(jwt.sign).not.toHaveBeenCalled();
    expect(usersRepository.create).not.toHaveBeenCalled();
  });

  it('does not create a new user for a telegramId that is still banned', async () => {
    const { service, usersRepository, bans, jwt } = setup();
    usersRepository.findOne.mockResolvedValue(null);
    bans.findOne.mockResolvedValue({ reason: 'спам' });

    await expect(
      service.authenticateWithTelegram({ user: { id: 555, first_name: 'Новый' } }),
    ).rejects.toBeInstanceOf(UnauthorizedException);

    expect(usersRepository.create).not.toHaveBeenCalled();
    expect(jwt.sign).not.toHaveBeenCalled();
  });

  it('reactivates a soft-deleted account that is not banned', async () => {
    const { service, usersRepository, jwt } = setup();
    const user: any = {
      id: 'u1',
      telegramId: '555',
      firstName: 'Удалённый',
      lastName: 'аккаунт',
      isBanned: false,
      isActive: false,
      deletedAt: new Date(),
      role: 'blogger',
      onboardingCompleted: false,
    };
    usersRepository.findOne.mockResolvedValue(user);

    const result = await service.authenticateWithTelegram({
      user: { id: 555, first_name: 'Иван', username: 'ivan' },
    });

    expect(user.isActive).toBe(true);
    expect(user.deletedAt).toBeNull();
    expect(user.firstName).toBe('Иван');
    expect(user.isBanned).toBe(false);
    expect(jwt.sign).toHaveBeenCalled();
    expect(result.token).toBe('token');
  });
});
