import { Entity, Column, OneToOne, OneToMany, ValueTransformer, Index } from 'typeorm';
import { Exclude } from 'class-transformer';
import { BaseEntity } from '../../common/entities/base.entity';
import { SocialPlatform } from '../../social-platforms/entities/social-platform.entity';

export enum UserRole {
  BLOGGER = 'blogger',
  ADVERTISER = 'advertiser',
  ADMIN = 'admin',
}

@Entity('users')
export class User extends BaseEntity {
  // Transformer to map Postgres BIGINT (string) <-> number in JS
  private static readonly bigIntToNumber: ValueTransformer = {
    to: (value: number | null | undefined) => value ?? null,
    from: (value: string | null) => (value === null || value === undefined ? null : parseInt(value as unknown as string, 10)),
  };
  @Column({ unique: true })
  telegramId: string;

  @Column({ nullable: true })
  username?: string;

  @Column()
  firstName: string;

  @Column({ nullable: true })
  lastName?: string;

  @Column({ nullable: true })
  photoUrl?: string;

  @Column({ unique: true, nullable: true })
  email?: string;

  @Column({ nullable: true })
  @Exclude()
  password?: string;

  @Column({ nullable: true })
  languageCode?: string;

  @Column({ nullable: true, type: 'text' })
  bio?: string;

  @Column({ nullable: true })
  phone?: string;

  /** Телефон для автовыплаты СБП (7XXXXXXXXXX) */
  @Column({ type: 'varchar', length: 16, nullable: true })
  payoutPhone?: string;

  /** Идентификатор банка получателя в СБП */
  @Column({ type: 'varchar', length: 32, nullable: true })
  payoutSbpMemberId?: string;

  /** Название банка СБП (для UI) */
  @Column({ type: 'varchar', length: 128, nullable: true })
  payoutSbpBankName?: string;

  /** ISO-код страны (RU, BY, KZ, …) — для фильтра блогеров */
  @Index('idx_users_country')
  @Column({ type: 'varchar', length: 16, nullable: true })
  country?: string;

  @Column({ nullable: true })
  website?: string;

  @Column({ nullable: true })
  telegramLink?: string;

  @Column({ nullable: true })
  instagramLink?: string;

  // Поля для блогеров
  @Index('idx_users_subscribers_count')
  @Column({ nullable: true, type: 'bigint', transformer: User.bigIntToNumber })
  subscribersCount?: number | null;

  @Column({ nullable: true, type: 'bigint', transformer: User.bigIntToNumber })
  pricePerPost?: number | null;

  @Column({ nullable: true, type: 'bigint', transformer: User.bigIntToNumber })
  pricePerStory?: number | null;

  @Column({ nullable: true })
  categories?: string;

  // Поля для рекламодателей
  @Column({ nullable: true })
  companyName?: string;

  @Column({ nullable: true, type: 'text' })
  description?: string;

  @Index('idx_users_role')
  @Column({
    type: 'enum',
    enum: UserRole,
    default: UserRole.BLOGGER,
  })
  role: UserRole;

  @Column({ default: true })
  isActive: boolean;

  /** Жёсткий бан: нельзя войти и создавать объявления (не снимается сам при логине) */
  @Index('idx_users_is_banned')
  @Column({ default: false })
  isBanned: boolean;

  @Column({ type: 'text', nullable: true })
  banReason?: string;

  @Column({ type: 'timestamptz', nullable: true })
  bannedAt?: Date;

  /**
   * Снимок имени до самоудаления. Не выбирается обычными find/relations,
   * чтобы контрагент в оффере или чате не увидел личность после «Удалённый аккаунт».
   * Админские запросы добавляют эти колонки явно.
   */
  @Exclude()
  @Column({ type: 'varchar', length: 255, nullable: true, select: false })
  identityFirstName?: string;

  @Exclude()
  @Column({ type: 'varchar', length: 255, nullable: true, select: false })
  identityLastName?: string;

  @Exclude()
  @Column({ type: 'varchar', length: 255, nullable: true, select: false })
  identityUsername?: string;

  @Exclude()
  @Column({ type: 'varchar', length: 255, nullable: true, select: false })
  identityCompanyName?: string;

  @Index('idx_users_deleted_at')
  @Column({ type: 'timestamptz', nullable: true })
  deletedAt?: Date | null;

  @Index('idx_users_is_verified')
  @Column({ default: false })
  isVerified: boolean;

  @Column({ default: false })
  onboardingCompleted: boolean;

  @Column({ default: false })
  verificationRequested: boolean;

  @Column({ nullable: true })
  verificationRequestedAt?: Date;

  @Column({ type: 'jsonb', nullable: true })
  verificationData?: {
    documents?: string[]; // URLs документов
    socialProofs?: {
      platform: string;
      url: string;
      followers?: number;
    }[];
    message?: string;
    verificationCode?: string; // Код для вставки в описание соцсети
    rejectionReason?: string;
  };

  @Column({ nullable: true })
  lastLoginAt?: Date;

  @Column({ type: 'jsonb', nullable: true })
  telegramData?: Record<string, any>;

  @OneToMany(() => SocialPlatform, (platform) => platform.user)
  socialPlatforms: SocialPlatform[];
}

