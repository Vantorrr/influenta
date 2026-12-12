import { Entity, Column, Index } from 'typeorm';
import { BaseEntity } from '../../common/entities/base.entity';

/**
 * Бан привязан к telegramId и переживает самоудаление профиля.
 * Пока запись есть, повторный вход с тем же Telegram не создаёт «чистый» аккаунт
 * и не снимает блокировку.
 */
@Entity('telegram_bans')
export class TelegramBan extends BaseEntity {
  @Index('idx_telegram_bans_telegram_id', { unique: true })
  @Column()
  telegramId: string;

  @Column({ type: 'text', nullable: true })
  reason?: string;

  @Column({ type: 'timestamptz' })
  bannedAt: Date;

  @Column({ type: 'varchar', length: 255, nullable: true })
  userId?: string;

  @Column({ type: 'varchar', length: 255, nullable: true })
  username?: string;

  @Column({ type: 'varchar', length: 255, nullable: true })
  firstName?: string;

  @Column({ type: 'varchar', length: 255, nullable: true })
  lastName?: string;
}
