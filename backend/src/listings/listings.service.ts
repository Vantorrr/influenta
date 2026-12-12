import { Injectable, NotFoundException, ForbiddenException, BadRequestException, Logger, OnModuleInit } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { ConfigService } from '@nestjs/config';
import { Listing } from './entities/listing.entity';
import { Advertiser } from '@/advertisers/entities/advertiser.entity';
import { User, UserRole } from '@/users/entities/user.entity';
import { TelegramBan } from '@/users/entities/telegram-ban.entity';
import { ListingSearchDto } from './dto/listing-search.dto';
import { CreateListingDto } from './dto/create-listing.dto';
import { UpdateListingDto } from './dto/update-listing.dto';
import { PaginationDto } from '@/common/dto/pagination.dto';
import { ListingStatus } from '@/types';
import { TelegramService } from '@/telegram/telegram.service';
import {
  DEFAULT_DAILY_LISTING_LIMIT,
  DEFAULT_DUPLICATE_WINDOW_HOURS,
  listingSpamViolation,
} from './listing-spam';
import { findStopWords } from '@/moderation/stop-words';
import { presentListingAuthor } from '@/users/account-moderation';
import { escapeTelegramHtml } from '@/telegram/escape-html';

const FORMAT_LABELS: Record<string, string> = {
  post: 'Пост',
  story: 'Сторис',
  live: 'Эфир/Reels',
  post_and_story: 'Пост + Сторис',
  any: 'Любой формат',
};

@Injectable()
export class ListingsService implements OnModuleInit {
  private readonly logger = new Logger(ListingsService.name);

  constructor(
    @InjectRepository(Listing)
    private listingsRepository: Repository<Listing>,
    @InjectRepository(Advertiser)
    private advertisersRepository: Repository<Advertiser>,
    @InjectRepository(User)
    private usersRepository: Repository<User>,
    private readonly telegramService: TelegramService,
    private readonly configService: ConfigService,
    @InjectRepository(TelegramBan)
    private readonly telegramBansRepository: Repository<TelegramBan>,
  ) {}

  /**
   * Self-healing миграция: гарантирует наличие колонки useSafeDeal в проде,
   * где synchronize отключён.
   */
  async onModuleInit() {
    try {
      await this.listingsRepository.query(`
        ALTER TABLE listings ADD COLUMN IF NOT EXISTS "useSafeDeal" boolean NOT NULL DEFAULT false;
        ALTER TABLE listings ADD COLUMN IF NOT EXISTS "isPinned" boolean NOT NULL DEFAULT false;
        ALTER TABLE listings ADD COLUMN IF NOT EXISTS "pinRequested" boolean NOT NULL DEFAULT false;
        ALTER TABLE listings ADD COLUMN IF NOT EXISTS "pinnedUntil" TIMESTAMPTZ NULL;
        CREATE INDEX IF NOT EXISTS idx_listings_is_pinned ON listings ("isPinned");
      `);
      this.logger.log('✅ listings schema ensured (useSafeDeal, pin)');
    } catch (e: any) {
      this.logger.error(`Failed to ensure listings schema: ${e?.message}`);
    }

    try {
      await this.ensurePendingModerationStatus();
    } catch (e: any) {
      this.logger.error(`Failed to ensure pending_moderation status: ${e?.message}`);
    }
  }

  /**
   * Новое значение enum listings.status. В проде synchronize выключен,
   * поэтому метка добавляется на старте процесса, отдельным запросом.
   */
  private async ensurePendingModerationStatus() {
    const rows = await this.listingsRepository.query(`
      SELECT t.typname AS enum_name
      FROM pg_type t
      JOIN pg_attribute a ON a.atttypid = t.oid
      JOIN pg_class c ON c.oid = a.attrelid
      WHERE c.relname = 'listings' AND a.attname = 'status' AND t.typtype = 'e'
      LIMIT 1
    `);
    const enumName = rows?.[0]?.enum_name;
    if (!enumName || !/^[a-z0-9_]+$/.test(String(enumName))) {
      this.logger.warn('listings status enum not found, skip pending_moderation');
      return;
    }
    await this.listingsRepository.query(
      `ALTER TYPE ${enumName} ADD VALUE IF NOT EXISTS 'pending_moderation'`,
    );
    this.logger.log(`✅ ${enumName} includes pending_moderation`);
  }

  private sleep(ms: number) {
    return new Promise((resolve) => setTimeout(resolve, ms));
  }

  /**
   * Уведомляет блогеров о новом объявлении. Матчит по тематикам (если заданы),
   * иначе шлёт всем активным блогерам. Работает в фоне (fire-and-forget),
   * с троттлингом, чтобы не упереться в лимиты Telegram.
   */
  private listingPolicy() {
    const rawLimit = Number(this.configService.get('app.listings.dailyLimit'));
    const rawWindow = Number(this.configService.get('app.listings.duplicateWindowHours'));
    return {
      dailyLimit: Number.isFinite(rawLimit) ? rawLimit : DEFAULT_DAILY_LISTING_LIMIT,
      duplicateWindowHours: Number.isFinite(rawWindow) ? rawWindow : DEFAULT_DUPLICATE_WINDOW_HOURS,
    };
  }

  /**
   * Отсекает повтор того же заголовка и слишком частые публикации одного автора.
   * duplicatesOnly — для переименования: суточный лимит не применяется, своё объявление не считается дублем.
   */
  private async assertListingAllowed(
    userId: string,
    title: string,
    options?: { excludeListingId?: string; duplicatesOnly?: boolean },
  ) {
    const { dailyLimit, duplicateWindowHours } = this.listingPolicy();
    const cap = options?.duplicatesOnly ? 0 : dailyLimit;
    if (cap <= 0 && duplicateWindowHours <= 0) return;

    const windowHours = Math.max(
      duplicateWindowHours > 0 ? duplicateWindowHours : 0,
      cap > 0 ? 24 : 0,
    );
    if (windowHours <= 0) return;

    const since = new Date(Date.now() - windowHours * 60 * 60 * 1000);
    const recent = (
      await this.listingsRepository
        .createQueryBuilder('listing')
        .innerJoin('listing.advertiser', 'advertiser')
        .where('advertiser.userId = :userId', { userId })
        .andWhere('listing.createdAt >= :since', { since })
        .orderBy('listing.createdAt', 'DESC')
        .getMany()
    ).filter((row) => !options?.excludeListingId || row.id !== options.excludeListingId);

    const violation = listingSpamViolation({
      title,
      recent,
      dailyLimit: cap,
      duplicateWindowHours,
    });
    if (violation) {
      throw new BadRequestException(violation.message);
    }
  }

  private async authorBlocked(listing: Listing, authorHint?: User): Promise<boolean> {
    let author = authorHint;
    try {
      const advertiser = await this.advertisersRepository.findOne({
        where: { id: listing.advertiserId },
        relations: ['user'],
      });
      if (advertiser?.user) author = advertiser.user;
    } catch (e: any) {
      this.logger.error(`author lookup failed for listing ${listing?.id}: ${e?.message}`);
      return true;
    }

    if (!author || author.isBanned) return true;

    try {
      if (!author.telegramId) return false;
      const ban = await this.telegramBansRepository.findOne({
        where: { telegramId: String(author.telegramId) },
      });
      return !!ban;
    } catch (e: any) {
      this.logger.error(`telegram ban lookup failed for listing ${listing?.id}: ${e?.message}`);
      return true;
    }
  }

  private moderationOptions() {
    const enabled = this.configService.get('app.moderation.enabled');
    const extra = this.configService.get<string[]>('app.moderation.extraStopWords') || [];
    return {
      enabled: enabled !== false && enabled !== 'false',
      extra: Array.isArray(extra) ? extra : [],
    };
  }

  private moderationHits(title?: string, description?: string): string[] {
    const { enabled, extra } = this.moderationOptions();
    if (!enabled) return [];
    return findStopWords(`${title || ''}\n${description || ''}`, extra).map((hit) => hit.label);
  }

  private isPendingModeration(listing: Listing): boolean {
    return (
      String(listing.status) === ListingStatus.PENDING_MODERATION ||
      listing.additionalInfo?.moderationStatus === 'pending'
    );
  }

  private isModerationBlocked(listing: Listing): boolean {
    return this.isPendingModeration(listing) || listing.additionalInfo?.moderationStatus === 'rejected';
  }

  private async notifyBloggersAboutListing(listing: Listing, authorHint?: User) {
    try {
      if (String(listing.status) !== ListingStatus.ACTIVE) {
        this.logger.warn(`Skip blogger notify for listing ${listing?.id}: status ${listing?.status}`);
        return;
      }
      if (await this.authorBlocked(listing, authorHint)) {
        this.logger.warn(`Skip blogger notify for listing ${listing?.id}: author missing or banned`);
        return;
      }

      const targetCategories: string[] = Array.isArray(listing.targetCategories)
        ? (listing.targetCategories as unknown as string[]).filter(Boolean)
        : [];

      const baseQb = () =>
        this.usersRepository
          .createQueryBuilder('user')
          .select(['user.id', 'user.telegramId'])
          .where('user.role = :role', { role: UserRole.BLOGGER })
          .andWhere('user.isActive = :active', { active: true })
          .andWhere('user.telegramId IS NOT NULL')
          .andWhere("user.telegramId <> ''");

      // Пытаемся матчить по тематикам блогера, но т.к. категории у пользователей
      // заполняются не всегда, при отсутствии совпадений уведомляем всех активных
      // блогеров — так объявление точно дойдёт до аудитории.
      let bloggers: Array<{ id: string; telegramId: string }> = [];

      if (targetCategories.length > 0) {
        const qb = baseQb();
        const conds = targetCategories.map((_, i) => `user.categories ILIKE :cat_${i}`);
        const params: Record<string, string> = {};
        targetCategories.forEach((c, i) => {
          params[`cat_${i}`] = `%${c}%`;
        });
        qb.andWhere(`(${conds.join(' OR ')})`, params);
        bloggers = await qb.getMany();
      }

      // Fallback: категории не заданы или ни один блогер не совпал по тематике
      if (bloggers.length === 0) {
        bloggers = await baseQb().getMany();
      }

      // Дедуп telegramId + валидные числовые id
      const chatIds = Array.from(
        new Set(
          bloggers
            .map((b) => parseInt(String(b.telegramId), 10))
            .filter((id) => Number.isFinite(id)),
        ),
      );

      if (chatIds.length === 0) {
        this.logger.log(`New listing ${listing.id}: no bloggers to notify`);
        return;
      }

      const formatLabel = FORMAT_LABELS[String(listing.format)] || 'Любой формат';
      const budget = Number(listing.budget);
      const budgetStr = Number.isFinite(budget) ? `${budget.toLocaleString('ru-RU')}₽` : '—';
      const descr = (listing.description || '').trim();
      const shortDescr = descr.length > 180 ? descr.slice(0, 180) + '…' : descr;

      const safeDealLine = listing.useSafeDeal ? `\n🛡 <b>Безопасная сделка</b> — оплата через эскроу` : '';

      const text =
        `📢 <b>Новое объявление для блогеров</b>\n\n` +
        `<b>${escapeTelegramHtml(listing.title)}</b>\n` +
        `💰 Бюджет: ${budgetStr}\n` +
        `🎬 Формат: ${formatLabel}` +
        safeDealLine +
        (shortDescr ? `\n\n${escapeTelegramHtml(shortDescr)}` : '');

      this.logger.log(`New listing ${listing.id}: notifying ${chatIds.length} bloggers`);

      let sent = 0;
      for (let i = 0; i < chatIds.length; i++) {
        try {
          await this.telegramService.sendMessageWithButton(
            chatIds[i],
            text,
            '👀 Открыть объявление',
            `listings/${listing.id}`,
          );
          sent++;
        } catch (e: any) {
          // Пользователь мог заблокировать бота — просто пропускаем
        }
        // Троттлинг: пауза каждые 20 сообщений + небольшой интервал
        if ((i + 1) % 20 === 0) {
          await this.sleep(700);
        } else {
          await this.sleep(60);
        }
      }
      this.logger.log(`New listing ${listing.id}: delivered ${sent}/${chatIds.length}`);
    } catch (e: any) {
      this.logger.error(`notifyBloggersAboutListing failed for ${listing?.id}: ${e?.message}`);
    }
  }

  async search(searchDto: ListingSearchDto, paginationDto: PaginationDto) {
    const {
      search,
      status = ListingStatus.ACTIVE,
      minBudget,
      maxBudget,
      format,
      categories,
      useSafeDeal,
    } = searchDto as ListingSearchDto & { categories?: string[]; useSafeDeal?: boolean };
    const { page = 1, limit = 20 } = paginationDto;

    // Снимаем просроченные закрепы (идемпотентно, без блокировки выдачи)
    try {
      await this.listingsRepository.query(
        `UPDATE listings SET "isPinned" = false
         WHERE "isPinned" = true AND "pinnedUntil" IS NOT NULL AND "pinnedUntil" < NOW()`,
      );
    } catch {
      /* колонки может ещё не быть на первом старте */
    }

    const query = this.listingsRepository
      .createQueryBuilder('listing')
      .leftJoinAndSelect('listing.advertiser', 'advertiser');
    
    // Если статус "archive" - показываем все кроме активных, иначе фильтруем по статусу
    if ((status as string) === 'archive') {
      query.where('listing.status != :activeStatus', { activeStatus: ListingStatus.ACTIVE });
    } else {
      query.where('listing.status = :status', { status });
    }

    // Поиск по названию или описанию
    if (search) {
      query.andWhere(
        '(listing.title ILIKE :search OR listing.description ILIKE :search)',
        { search: `%${search}%` }
      );
    }

    if (typeof minBudget === 'number' && !Number.isNaN(minBudget)) {
      query.andWhere('listing.budget >= :minBudget', { minBudget })
    }

    if (typeof maxBudget === 'number' && !Number.isNaN(maxBudget)) {
      query.andWhere('listing.budget <= :maxBudget', { maxBudget })
    }

    if (format) {
      query.andWhere('listing.format = :format', { format })
    }

    if (useSafeDeal === true) {
      query.andWhere('listing.useSafeDeal = true');
    }

    // Фильтр по тематикам (пересечение с targetCategories)
    const cats: string[] = Array.isArray(categories)
      ? categories.filter(Boolean)
      : [];
    if (cats.length > 0) {
      const orConds = cats.map(
        (_, i) => `:${'lcat' + i} = ANY (listing."targetCategories"::text[])`,
      );
      const params: Record<string, string> = {};
      cats.forEach((c, i) => {
        params['lcat' + i] = c;
      });
      query.andWhere(`(${orConds.join(' OR ')})`, params);
    }

    // На модерации и отклонённые модератором в общую выдачу не попадают.
    // Сравнение статуса через text, чтобы запрос не падал до появления значения enum.
    query.andWhere(`listing.status::text <> 'pending_moderation'`);
    query.andWhere(
      `COALESCE(listing."additionalInfo"->>'moderationStatus', '') NOT IN ('pending', 'rejected')`,
    );

    // Закреплённые сверху, затем по дате. Safe deal НЕ влияет на порядок.
    const [data, total] = await query
      .orderBy('listing.isPinned', 'DESC')
      .addOrderBy('listing.createdAt', 'DESC')
      .skip((page - 1) * limit)
      .take(limit)
      .getManyAndCount();

    return {
      data: data.map(listing => this.formatListing(listing)),
      meta: {
        total,
        page,
        limit,
        totalPages: Math.ceil(total / limit),
      },
    };
  }

  async findOne(id: string, viewer?: User) {
    const listing = await this.listingsRepository.findOne({
      where: { id },
      relations: ['advertiser', 'advertiser.user'],
    });

    if (!listing) {
      throw new NotFoundException('Listing not found');
    }

    if (this.isHiddenFromPublic(listing) && !this.canSeeHiddenListing(listing, viewer)) {
      throw new NotFoundException('Listing not found');
    }

    if (!this.isHiddenFromPublic(listing)) {
      await this.listingsRepository.increment({ id }, 'viewsCount', 1);
    }

    return this.formatListing(listing);
  }

  private isHiddenFromPublic(listing: Listing): boolean {
    return this.isPendingModeration(listing) || listing.additionalInfo?.moderationStatus === 'rejected';
  }

  private canSeeHiddenListing(listing: Listing, viewer?: User): boolean {
    if (!viewer) return false;
    if (viewer.role === 'admin') return true;
    const adminIds = this.configService.get<number[]>('app.admins.telegramIds') || [];
    const tg = parseInt(String(viewer.telegramId || ''), 10);
    if (Number.isFinite(tg) && adminIds.includes(tg)) return true;
    const ownerId = (listing.advertiser as any)?.userId || (listing.advertiser as any)?.user?.id;
    return !!ownerId && ownerId === viewer.id;
  }

  async getMyListings(user: User, paginationDto: PaginationDto) {
    const { page = 1, limit = 20 } = paginationDto
    // ensure advertiser
    const advertiser = await this.advertisersRepository.findOne({ where: { userId: user.id } })
    if (!advertiser) {
      return { data: [], meta: { total: 0, page, limit, totalPages: 0 } }
    }
    const [data, total] = await this.listingsRepository.findAndCount({
      where: { advertiserId: advertiser.id },
      order: { createdAt: 'DESC' },
      skip: (page - 1) * limit,
      take: limit,
    })
    return {
      data: data.map(l => this.formatListing({ ...(l as any), advertiser } as any)),
      meta: { total, page, limit, totalPages: Math.ceil(total / limit) },
    }
  }

  async create(createListingDto: CreateListingDto, user: User) {
    const fresh = await this.usersRepository.findOne({ where: { id: user.id } });
    if (!fresh) {
      throw new ForbiddenException('Пользователь не найден');
    }
    if (fresh.isBanned) {
      throw new ForbiddenException('Аккаунт заблокирован — создание объявлений недоступно');
    }
    if (fresh.telegramId) {
      try {
        const ban = await this.telegramBansRepository.findOne({
          where: { telegramId: String(fresh.telegramId) },
        });
        if (ban) {
          throw new ForbiddenException(
            ban.reason
              ? `Аккаунт заблокирован: ${ban.reason}`
              : 'Аккаунт заблокирован — создание объявлений недоступно',
          );
        }
      } catch (e: any) {
        if (e instanceof ForbiddenException) throw e;
        this.logger.error(`telegram ban lookup failed on create: ${e?.message}`);
      }
    }
    if (fresh.role !== 'advertiser') {
      throw new ForbiddenException('Only advertisers can create listings');
    }

    // Проверки до сохранения и до рассылки блогерам.
    await this.assertListingAllowed(fresh.id, createListingDto?.title || '');

    // Ensure Advertiser entity exists for this user
    let advertiser = await this.advertisersRepository.findOne({ where: { userId: fresh.id } });
    if (!advertiser) {
      advertiser = this.advertisersRepository.create({
        user: fresh as any,
        userId: fresh.id,
        companyName: fresh.companyName || `${fresh.firstName} ${fresh.lastName || ''}`.trim(),
        website: (fresh as any).website || null,
        isVerified: fresh.isVerified,
      });
      advertiser = await this.advertisersRepository.save(advertiser);
    }

    const { requestPin, ...listingFields } = createListingDto as CreateListingDto & {
      requestPin?: boolean;
    };

    const listing = new Listing();
    Object.assign(listing, listingFields);
    listing.advertiserId = advertiser.id;
    listing.advertiser = advertiser as any;
    const hits = this.moderationHits(listingFields.title, listingFields.description);
    listing.status = hits.length ? ListingStatus.PENDING_MODERATION : ListingStatus.ACTIVE;
    listing.viewsCount = 0;
    listing.responsesCount = 0;
    if (hits.length) {
      listing.additionalInfo = {
        ...(listing.additionalInfo || {}),
        moderationStatus: 'pending',
        moderationHits: hits,
        moderationAt: new Date().toISOString(),
      };
    }
    // Безопасная сделка НЕ включает закреп — закреп только по отдельному запросу
    listing.isPinned = false;
    listing.pinRequested = !!requestPin;
    listing.pinnedUntil = null;

    await this.listingsRepository.save(listing);

    // Рассылка блогерам только у опубликованного объявления, после антиспама и стоп-слов.
    if (String(listing.status) === ListingStatus.ACTIVE) {
      void this.notifyBloggersAboutListing(listing, fresh);
    } else {
      void this.notifyAdminsAboutModeration(listing, fresh, 'listing');
      void this.notifyAuthor(
        fresh,
        `⏳ Объявление «${escapeTelegramHtml(listing.title)}» отправлено на модерацию и пока не видно блогерам. Мы напишем, когда его проверят.`,
      );
    }

    return this.formatListing(listing);
  }

  async update(id: string, updateListingDto: UpdateListingDto, user: User) {
    const listing = await this.listingsRepository.findOne({
      where: { id },
      relations: ['advertiser'],
    });

    if (!listing) {
      throw new NotFoundException('Listing not found');
    }

    // Ownership check (supports legacy records)
    const myAdvertiser = await this.advertisersRepository.findOne({ where: { userId: user.id } }).catch(() => null)
    const listingAdvertiser = await this.advertisersRepository.findOne({ where: { id: listing.advertiserId }, relations: ['user'] }).catch(() => null)
    const isOwner =
      (myAdvertiser && listing.advertiserId === myAdvertiser.id) ||
      ((listingAdvertiser as any)?.userId === user.id) ||
      ((listingAdvertiser as any)?.user?.telegramId === user.telegramId)
    if (!isOwner) {
      throw new ForbiddenException('You can only update your own listings');
    }

    const wasHeld = this.isModerationBlocked(listing);
    const previousStatus = String(listing.status);
    const previousTitle = listing.title || '';
    const previousDescription = listing.description || '';
    const titleChanged =
      updateListingDto.title !== undefined && updateListingDto.title.trim() !== previousTitle.trim();
    const descriptionChanged =
      updateListingDto.description !== undefined &&
      updateListingDto.description.trim() !== previousDescription.trim();
    const textChanged = titleChanged || descriptionChanged;
    const patch = { ...updateListingDto } as UpdateListingDto;
    if (patch.status === undefined) delete patch.status;
    Object.assign(listing, patch);
    if (wasHeld && String(listing.status) === ListingStatus.ACTIVE) {
      listing.status = wasHeld && listing.additionalInfo?.moderationStatus === 'rejected'
        ? ListingStatus.CLOSED
        : ListingStatus.PENDING_MODERATION;
    }

    if (titleChanged) {
      await this.assertListingAllowed(user.id, listing.title, {
        excludeListingId: listing.id,
        duplicatesOnly: true,
      });
    }

    // Повторная отправка той же формы не считается правкой. Уже одобренный текст
    // можно снова включить; новое совпадение со стоп-словом — снова на модерацию.
    const activating =
      previousStatus !== ListingStatus.ACTIVE && String(listing.status) === ListingStatus.ACTIVE;
    const alreadyApproved = listing.additionalInfo?.moderationStatus === 'approved';
    const shouldScan = textChanged || (activating && !alreadyApproved);
    const hits = shouldScan ? this.moderationHits(listing.title, listing.description) : [];
    if (hits.length) {
      return this.queueForModeration(listing, user, hits);
    }

    if (this.isPendingModeration(listing)) {
      listing.status = ListingStatus.PENDING_MODERATION;
      listing.additionalInfo = {
        ...(listing.additionalInfo || {}),
        moderationStatus: 'pending',
        ...(hits.length ? { moderationHits: hits } : {}),
      };
    }

    await this.listingsRepository.save(listing);

    return this.formatListing(listing);
  }

  async remove(id: string, user: User) {
    const listing = await this.listingsRepository.findOne({
      where: { id },
      relations: ['advertiser'],
    });

    if (!listing) {
      throw new NotFoundException('Listing not found');
    }

    // Ownership check (supports legacy records)
    const myAdvertiser = await this.advertisersRepository.findOne({ where: { userId: user.id } }).catch(() => null)
    const listingAdvertiser = await this.advertisersRepository.findOne({ where: { id: listing.advertiserId }, relations: ['user'] }).catch(() => null)
    const isOwner =
      (myAdvertiser && listing.advertiserId === myAdvertiser.id) ||
      ((listingAdvertiser as any)?.userId === user.id) ||
      ((listingAdvertiser as any)?.user?.telegramId === user.telegramId)
    if (!isOwner) {
      throw new ForbiddenException('You can only delete your own listings');
    }

    const manager = this.listingsRepository.manager;

    // Защита: нельзя удалять объявление с активной безопасной сделкой (деньги в эскроу)
    try {
      const active = await manager.query(
        `SELECT 1 FROM safe_deals
         WHERE ("listingId" = $1 OR "responseId" IN (SELECT id FROM responses WHERE "listingId" = $1))
           AND status IN ('funded','in_progress','delivered','disputed')
         LIMIT 1`,
        [id],
      );
      if (Array.isArray(active) && active.length > 0) {
        throw new BadRequestException(
          'Нельзя удалить объявление с активной безопасной сделкой. Сначала завершите сделку или верните средства.',
        );
      }
    } catch (e: any) {
      if (e instanceof BadRequestException) throw e;
      // Таблицы может не быть — значит активных сделок нет, продолжаем удаление
    }

    // Удаляем зависимые данные в правильном порядке, чтобы не упереться в внешние ключи.
    const runQuiet = async (sql: string) => {
      try {
        await manager.query(sql, [id]);
      } catch (err: any) {
        this.logger.warn(`remove cleanup skipped: ${err?.message}`);
      }
    };
    // 1) Сообщения чата привязаны к откликам (FK messages.responseId → responses.id)
    await runQuiet(
      `DELETE FROM messages WHERE "responseId" IN (SELECT id FROM responses WHERE "listingId" = $1)`,
    );
    // 2) Безопасные сделки этого объявления/его откликов (осиротевшие после удаления)
    await runQuiet(
      `DELETE FROM safe_deals WHERE "listingId" = $1 OR "responseId" IN (SELECT id FROM responses WHERE "listingId" = $1)`,
    );
    // 3) Сами отклики
    await manager.query(`DELETE FROM responses WHERE "listingId" = $1`, [id]);

    await this.listingsRepository.remove(listing);
    return { success: true };
  }

  /**
   * Админ активирует закреп после оплаты (отдельная платная услуга).
   * days — срок закрепления в днях (по умолчанию 7).
   */
  async activatePin(id: string, days = 7) {
    const listing = await this.listingsRepository.findOne({
      where: { id },
      relations: ['advertiser'],
    });
    if (!listing) throw new NotFoundException('Listing not found');

    const safeDays = Math.max(1, Math.min(90, Number(days) || 7));
    listing.isPinned = true;
    listing.pinRequested = false;
    listing.pinnedUntil = new Date(Date.now() + safeDays * 24 * 60 * 60 * 1000);
    await this.listingsRepository.save(listing);
    return this.formatListing(listing);
  }

  async deactivatePin(id: string) {
    const listing = await this.listingsRepository.findOne({
      where: { id },
      relations: ['advertiser'],
    });
    if (!listing) throw new NotFoundException('Listing not found');
    listing.isPinned = false;
    listing.pinRequested = false;
    listing.pinnedUntil = null;
    await this.listingsRepository.save(listing);
    return this.formatListing(listing);
  }

  async listPinRequests() {
    const rows = await this.listingsRepository.find({
      where: [{ pinRequested: true }, { isPinned: true }],
      relations: ['advertiser'],
      order: { updatedAt: 'DESC' },
      take: 100,
    });
    return rows.map((l) => this.formatListing(l));
  }

  async updateStatus(id: string, status: ListingStatus, user: User) {
    const listing = await this.listingsRepository.findOne({
      where: { id },
      relations: ['advertiser'],
    });

    if (!listing) {
      throw new NotFoundException('Listing not found');
    }

    // Ownership check (supports legacy records)
    const myAdvertiser = await this.advertisersRepository.findOne({ where: { userId: user.id } }).catch(() => null)
    const listingAdvertiser = await this.advertisersRepository.findOne({ where: { id: listing.advertiserId }, relations: ['user'] }).catch(() => null)
    const isOwner =
      (myAdvertiser && listing.advertiserId === myAdvertiser.id) ||
      ((listingAdvertiser as any)?.userId === user.id) ||
      ((listingAdvertiser as any)?.user?.telegramId === user.telegramId)
    if (!isOwner) {
      throw new ForbiddenException('You can only update your own listings');
    }

    if (String(status) === ListingStatus.ACTIVE && this.isModerationBlocked(listing)) {
      throw new ForbiddenException('Опубликовать это объявление может только модератор');
    }

    if (
      String(status) === ListingStatus.ACTIVE &&
      listing.additionalInfo?.moderationStatus !== 'approved'
    ) {
      const hits = this.moderationHits(listing.title, listing.description);
      if (hits.length) {
        return this.queueForModeration(listing, user, hits);
      }
    }

    listing.status = status;
    await this.listingsRepository.save(listing);

    return this.formatListing(listing);
  }

  async listPendingModeration() {
    const listings = await this.listingsRepository
      .createQueryBuilder('listing')
      .leftJoinAndSelect('listing.advertiser', 'advertiser')
      .leftJoinAndSelect('advertiser.user', 'user')
      .addSelect([
        'user.identityFirstName',
        'user.identityLastName',
        'user.identityUsername',
        'user.identityCompanyName',
      ])
      .where(`listing.status::text = 'pending_moderation'`)
      .orWhere(`listing."additionalInfo"->>'moderationStatus' = 'pending'`)
      .orderBy('listing.createdAt', 'DESC')
      .take(100)
      .getMany();

    return listings.map((listing) => ({
      ...this.formatListing(listing),
      author: presentListingAuthor(listing.advertiser),
      moderationHits: Array.isArray(listing.additionalInfo?.moderationHits)
        ? listing.additionalInfo.moderationHits
        : [],
    }));
  }

  async approveModeration(id: string) {
    const listing = await this.listingsRepository.findOne({
      where: { id },
      relations: ['advertiser', 'advertiser.user'],
    });
    if (!listing) throw new NotFoundException('Listing not found');
    if (!this.isPendingModeration(listing)) {
      throw new BadRequestException('Объявление не ожидает модерации');
    }

    const author = (listing.advertiser as any)?.user as User | undefined;
    if (author?.isBanned) {
      throw new ForbiddenException('Автор заблокирован — публиковать объявление нельзя');
    }

    listing.status = ListingStatus.ACTIVE;
    listing.additionalInfo = {
      ...(listing.additionalInfo || {}),
      moderationStatus: 'approved',
      moderatedAt: new Date().toISOString(),
    };
    await this.listingsRepository.save(listing);
    void this.notifyBloggersAboutListing(listing, author);
    if (author) {
      void this.notifyAuthor(author, `✅ Объявление «${escapeTelegramHtml(listing.title)}» опубликовано.`);
    }
    return this.formatListing(listing);
  }

  async rejectModeration(id: string, reason?: string) {
    const listing = await this.listingsRepository.findOne({
      where: { id },
      relations: ['advertiser', 'advertiser.user'],
    });
    if (!listing) throw new NotFoundException('Listing not found');
    if (!this.isPendingModeration(listing) && listing.additionalInfo?.moderationStatus !== 'pending') {
      throw new BadRequestException('Объявление не ожидает модерации');
    }

    const moderationReason = (reason || 'Нарушение правил размещения').trim().slice(0, 1000);
    listing.status = ListingStatus.CLOSED;
    listing.additionalInfo = {
      ...(listing.additionalInfo || {}),
      moderationStatus: 'rejected',
      moderationReason,
      closedReason: moderationReason,
      closedAt: new Date().toISOString(),
      moderatedAt: new Date().toISOString(),
    };
    await this.listingsRepository.save(listing);
    const author = (listing.advertiser as any)?.user as User | undefined;
    if (author) {
      void this.notifyAuthor(
        author,
        `❌ Объявление «${escapeTelegramHtml(listing.title)}» отклонено.\nПричина: ${escapeTelegramHtml(moderationReason)}`,
      );
    }
    return this.formatListing(listing);
  }

  private async queueForModeration(listing: Listing, user: User, hits: string[]) {
    const alreadyPending = this.isPendingModeration(listing);
    listing.status = ListingStatus.PENDING_MODERATION;
    listing.additionalInfo = {
      ...(listing.additionalInfo || {}),
      moderationStatus: 'pending',
      moderationHits: hits,
      moderationAt: new Date().toISOString(),
    };
    await this.listingsRepository.save(listing);
    if (!alreadyPending) {
      const author = await this.usersRepository.findOne({ where: { id: user.id } });
      void this.notifyAdminsAboutModeration(listing, author || user, 'listing');
      if (author) {
        void this.notifyAuthor(
          author,
          `⏳ Объявление «${escapeTelegramHtml(listing.title)}» отправлено на модерацию и пока не видно блогерам.`,
        );
      }
    }
    return this.formatListing(listing);
  }

  private async notifyAuthor(user: User, text: string) {
    try {
      const tg = parseInt(String(user.telegramId || ''), 10);
      if (!Number.isFinite(tg)) return;
      await this.telegramService.sendMessage(tg, text);
    } catch (e: any) {
      this.logger.warn(`author notify failed: ${e?.message}`);
    }
  }

  private async notifyAdminsAboutModeration(listing: Listing, author: User | null | undefined, kind: 'listing' | 'offer') {
    try {
      const adminIds = this.configService.get<number[]>('app.admins.telegramIds') || [];
      if (!adminIds.length) return;
      const frontendUrl = this.configService.get<string>('app.frontendUrl') || 'https://influentaa.vercel.app';
      const hits = Array.isArray(listing.additionalInfo?.moderationHits)
        ? listing.additionalInfo.moderationHits.join(', ')
        : '';
      const name = escapeTelegramHtml(`${author?.firstName || ''} ${author?.lastName || ''}`.trim());
      const username = author?.username ? `@${escapeTelegramHtml(author.username)}` : '';
      const text = [
        kind === 'offer' ? '🛡 <b>Предложение на модерации</b>' : '🛡 <b>Объявление на модерации</b>',
        '',
        `<b>${escapeTelegramHtml(listing.title)}</b>`,
        hits ? `Сработало: ${escapeTelegramHtml(hits)}` : '',
        `Автор: ${name} ${username}`.trim(),
        author?.telegramId ? `Telegram ID: ${escapeTelegramHtml(author.telegramId)}` : '',
      ]
        .filter(Boolean)
        .join('\n');
      const keyboard = {
        inline_keyboard: [
          [{ text: 'Открыть модерацию', web_app: { url: `${frontendUrl}/admin/moderation` } }],
        ],
      };
      for (const adminId of adminIds) {
        try {
          await this.telegramService.sendMessage(adminId, text, keyboard);
        } catch {
          /* один админ не должен срывать остальных */
        }
      }
    } catch (e: any) {
      this.logger.warn(`admin moderation notify failed: ${e?.message}`);
    }
  }

  private formatListing(listing: Listing) {
    const adv = listing.advertiser as any;
    return {
      id: listing.id,
      title: listing.title,
      description: listing.description,
      advertiserId: listing.advertiserId,
      advertiser: adv
        ? {
            id: adv.id,
            userId: adv.userId,
            companyName:
              adv.companyName ||
              `${adv.firstName || ''} ${adv.lastName || ''}`.trim() ||
              'Рекламодатель',
            isVerified: !!adv.isVerified,
            user: adv.user
              ? {
                  id: adv.user.id,
                  telegramId: adv.user.telegramId,
                  firstName: adv.user.firstName,
                  lastName: adv.user.lastName,
                }
              : undefined,
          }
        : {
            id: listing.advertiserId,
            userId: undefined,
            companyName: 'Рекламодатель',
            isVerified: false,
          },
      targetCategories: listing.targetCategories || [],
      budget: listing.budget,
      format: listing.format,
      requirements: listing.requirements || {},
      deadline: listing.deadline,
      status: listing.status,
      viewsCount: listing.viewsCount,
      responsesCount: listing.responsesCount,
      useSafeDeal: !!listing.useSafeDeal,
      isPinned: !!listing.isPinned,
      pinRequested: !!listing.pinRequested,
      pinnedUntil: listing.pinnedUntil || null,
      createdAt: listing.createdAt,
      onModeration:
        String(listing.status) === ListingStatus.PENDING_MODERATION ||
        listing.additionalInfo?.moderationStatus === 'pending',
      moderationStatus:
        String(listing.status) === ListingStatus.PENDING_MODERATION
          ? 'pending'
          : listing.additionalInfo?.moderationStatus || null,
      moderationReason: listing.additionalInfo?.moderationReason || null,
    };
  }
}













