import { Repository } from 'typeorm';
import { TelegramBan } from './entities/telegram-ban.entity';

export interface IdentityFields {
  firstName?: string | null;
  lastName?: string | null;
  username?: string | null;
  companyName?: string | null;
  identityFirstName?: string | null;
  identityLastName?: string | null;
  identityUsername?: string | null;
  identityCompanyName?: string | null;
  telegramId?: string | null;
  isBanned?: boolean;
  isActive?: boolean;
  banReason?: string | null;
  bannedAt?: Date | null;
  deletedAt?: Date | null;
  photoUrl?: string | null;
  email?: string | null;
  bio?: string | null;
  phone?: string | null;
  website?: string | null;
  telegramLink?: string | null;
  instagramLink?: string | null;
  description?: string | null;
  telegramData?: Record<string, any> | null;
  verificationData?: Record<string, any> | null;
  isVerified?: boolean;
  onboardingCompleted?: boolean;
  role?: string | null;
  id?: string;
}

/** Имя, которое DELETE /auth/account записывает вместо настоящего. */
export function isAnonymizedIdentity(firstName?: string | null, lastName?: string | null): boolean {
  const first = (firstName || '').trim().toLowerCase().replace(/ё/g, 'е');
  const last = (lastName || '').trim().toLowerCase().replace(/ё/g, 'е');
  const joined = `${first} ${last}`.trim();
  return joined === 'удаленный' || joined === 'удаленный аккаунт';
}

export function isDeletedPlaceholder(value?: string | null): boolean {
  const v = (value || '').trim().toLowerCase().replace(/ё/g, 'е');
  return v === 'удаленный' || v === 'удаленный аккаунт' || v === 'аккаунт';
}

export function meaningfulLabel(value?: string | null): string | null {
  const v = (value || '').trim();
  if (!v || isDeletedPlaceholder(v)) return null;
  return v;
}

/**
 * Сообщение отказа во входе. null — вход разрешён.
 * Бан на пользователе и бан по telegramId равнозначны: самоудаление не обнуляет ни то, ни другое.
 */
export function banBlockReason(
  user: { isBanned?: boolean; banReason?: string | null } | null | undefined,
  banRecord: { reason?: string | null } | null | undefined,
): string | null {
  if (!user?.isBanned && !banRecord) return null;
  const reason = (user?.banReason || banRecord?.reason || '').trim();
  return reason
    ? `Аккаунт заблокирован: ${reason}`
    : 'Аккаунт заблокирован администратором. Обратитесь в поддержку.';
}

/**
 * Анонимизирует публичные поля, но сохраняет telegramId, бан и снимок личности для админки.
 * Повторный вызов не затирает снимок плейсхолдером «Удалённый аккаунт».
 */
export function applyAccountDeletion<T extends IdentityFields>(user: T, now = new Date()): T {
  if (!isAnonymizedIdentity(user.firstName, user.lastName)) {
    if (user.firstName) user.identityFirstName = user.firstName;
    if (user.lastName) user.identityLastName = user.lastName;
    if (user.username) user.identityUsername = user.username;
    if (user.companyName) user.identityCompanyName = user.companyName;
  }

  user.firstName = 'Удалённый';
  user.lastName = 'аккаунт';
  user.username = undefined;
  user.photoUrl = undefined;
  user.email = undefined;
  user.bio = undefined;
  user.phone = undefined;
  user.website = undefined;
  user.telegramLink = undefined;
  user.instagramLink = undefined;
  user.companyName = undefined;
  user.description = undefined;
  user.telegramData = undefined;
  user.verificationData = undefined;
  user.isActive = false;
  user.isVerified = false;
  user.onboardingCompleted = false;
  user.deletedAt = now;
  return user;
}

export interface ListingAuthorView {
  userId: string;
  advertiserId: string;
  name: string;
  username: string | null;
  telegramId: string | null;
  companyName: string | null;
  isBanned: boolean;
  banReason: string | null;
  isDeleted: boolean;
  deletedAt: Date | string | null;
  role: string | null;
}

export function presentListingAuthor(advertiser: any): ListingAuthorView | null {
  if (!advertiser) return null;
  const user = advertiser.user;
  if (!user) {
    const companyName = meaningfulLabel(advertiser.companyName);
    return {
      userId: advertiser.userId || '',
      advertiserId: advertiser.id,
      name: companyName || '—',
      username: null,
      telegramId: null,
      companyName,
      isBanned: false,
      banReason: null,
      isDeleted: false,
      deletedAt: null,
      role: null,
    };
  }

  const deleted = !!user.deletedAt || isAnonymizedIdentity(user.firstName, user.lastName);
  const liveName = `${user.firstName || ''} ${user.lastName || ''}`.trim();
  const snapName = `${user.identityFirstName || ''} ${user.identityLastName || ''}`.trim();
  const companyName = deleted
    ? meaningfulLabel(user.identityCompanyName) || meaningfulLabel(advertiser.companyName)
    : meaningfulLabel(advertiser.companyName) ||
      meaningfulLabel(user.companyName) ||
      meaningfulLabel(user.identityCompanyName);
  const name = deleted
    ? snapName || companyName || liveName || 'Удалённый аккаунт'
    : liveName || companyName || snapName || '—';
  const rawUsername = deleted
    ? user.identityUsername || user.username
    : user.username || user.identityUsername;

  return {
    userId: user.id,
    advertiserId: advertiser.id,
    name,
    username: rawUsername ? String(rawUsername).replace(/^@+/, '') : null,
    telegramId: user.telegramId ? String(user.telegramId) : null,
    companyName,
    isBanned: !!user.isBanned,
    banReason: user.banReason || null,
    isDeleted: deleted,
    deletedAt: user.deletedAt || null,
    role: user.role || null,
  };
}

export async function rememberTelegramBan(
  repo: Repository<TelegramBan>,
  user: IdentityFields,
  reason: string,
): Promise<void> {
  const telegramId = String(user.telegramId || '').trim();
  if (!telegramId) return;

  const anonymized = isAnonymizedIdentity(user.firstName, user.lastName);
  const firstName = (anonymized ? user.identityFirstName : user.firstName || user.identityFirstName) || undefined;
  const lastName = (anonymized ? user.identityLastName : user.lastName || user.identityLastName) || undefined;
  const username = (user.username || user.identityUsername || undefined) as string | undefined;
  const banReason = (reason || 'Заблокирован администратором').slice(0, 1000);

  const existing = await repo.findOne({ where: { telegramId } });
  if (existing) {
    existing.reason = banReason;
    existing.bannedAt = new Date();
    existing.userId = user.id;
    existing.username = username;
    existing.firstName = firstName || undefined;
    existing.lastName = lastName || undefined;
    await repo.save(existing);
    return;
  }

  await repo.save(
    repo.create({
      telegramId,
      reason: banReason,
      bannedAt: new Date(),
      userId: user.id,
      username,
      firstName: firstName || undefined,
      lastName: lastName || undefined,
    }),
  );
}

export async function forgetTelegramBan(
  repo: Repository<TelegramBan>,
  telegramId?: string | null,
): Promise<void> {
  const id = String(telegramId || '').trim();
  if (!id) return;
  await repo.delete({ telegramId: id });
}
