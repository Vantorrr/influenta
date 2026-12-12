import { Controller, Get, UseGuards, Patch, Param, Body, Post } from '@nestjs/common';
import { AdminService } from './admin.service';
import { JwtAuthGuard } from '@/common/guards/jwt-auth.guard';
import { AdminGuard } from '@/common/guards/admin.guard';
import { ListingsService } from '../listings/listings.service';
import { OffersService } from '../offers/offers.service';
import { TBankService } from '../safe-deals/tbank.service';

import { UpdateBloggerAdminDto } from './dto/update-blogger-admin.dto';

@Controller('admin')
export class AdminController {
  constructor(
    private readonly adminService: AdminService,
    private readonly listingsService: ListingsService,
    private readonly offersService: OffersService,
    private readonly tbank: TBankService,
  ) {}

  // Обновить данные блогера (админ)
  @Patch('bloggers/:id')
  @UseGuards(JwtAuthGuard, AdminGuard)
  async updateBlogger(
    @Param('id') id: string,
    @Body() dto: UpdateBloggerAdminDto,
  ) {
    return this.adminService.updateBlogger(id, dto);
  }

  @Get('health')
  health() {
    return { ok: true }
  }

  /** Проверка доступа к T-Bank Init (1 ₽ + Cancel) */
  @Post('payments/tbank/ping')
  @UseGuards(JwtAuthGuard, AdminGuard)
  pingTbank() {
    return this.tbank.ping();
  }

  // Платформенные метрики для админ-дашборда
  @Get('stats')
  @UseGuards(JwtAuthGuard, AdminGuard)
  async getStats() {
    return this.adminService.getPlatformStats();
  }

  // Последняя активность (для карточки на дашборде)
  @Get('recent-activity')
  @UseGuards(JwtAuthGuard, AdminGuard)
  async recentActivity() {
    return this.adminService.getRecentActivity();
  }

  // Топ блогеры (для карточки на дашборде)
  @Get('top-bloggers')
  @UseGuards(JwtAuthGuard, AdminGuard)
  async topBloggers() {
    return this.adminService.getTopBloggers();
  }

  // Рекламодатели (для страницы admin/advertisers)
  @Get('advertisers')
  @UseGuards(JwtAuthGuard, AdminGuard)
  async advertisers() {
    return this.adminService.getAdvertisersList();
  }

  // Заявки на верификацию (модерация)
  @Get('verification-requests')
  @UseGuards(JwtAuthGuard, AdminGuard)
  async verificationRequests() {
    return this.adminService.getVerificationRequests();
  }

  // Одобрить верификацию пользователя
  @Patch('users/:id/verify')
  @UseGuards(JwtAuthGuard, AdminGuard)
  async verifyUser(@Param('id') id: string) {
    return this.adminService.verifyUser(id);
  }

  // Отклонить верификацию пользователя
  @Patch('users/:id/reject-verification')
  @UseGuards(JwtAuthGuard, AdminGuard)
  async rejectVerification(
    @Param('id') id: string,
    @Body() body: { reason?: string },
  ) {
    return this.adminService.rejectVerification(id, body?.reason || 'Недостаточно данных');
  }

  // Снять верификацию у пользователя (с опциональной причиной)
  @Patch('users/:id/unverify')
  @UseGuards(JwtAuthGuard, AdminGuard)
  async unverifyUser(
    @Param('id') id: string,
    @Body() body: { reason?: string },
  ) {
    return this.adminService.unverifyUser(id, body?.reason || 'Без указания причины');
  }

  // Заблокировать/разблокировать пользователя (toggle)
  @Patch('users/:id/block')
  @UseGuards(JwtAuthGuard, AdminGuard)
  async blockToggle(@Param('id') id: string) {
    return this.adminService.toggleUserBlock(id);
  }

  @Post('users/:id/ban')
  @UseGuards(JwtAuthGuard, AdminGuard)
  async banUser(@Param('id') id: string, @Body() body: { reason?: string }) {
    return this.adminService.banUser(id, body?.reason);
  }

  @Post('users/:id/unban')
  @UseGuards(JwtAuthGuard, AdminGuard)
  async unbanUser(@Param('id') id: string) {
    return this.adminService.unbanUser(id);
  }

  /** Закрыть активные объявления автора, не снимая и не ставя бан. */
  @Post('users/:id/close-listings')
  @UseGuards(JwtAuthGuard, AdminGuard)
  async closeAuthorListings(@Param('id') id: string) {
    return this.adminService.closeAuthorListings(id);
  }

  // Синхронизация счётчиков (пересчёт responsesCount для всех объявлений)
  @Post('sync-counters')
  @UseGuards(JwtAuthGuard, AdminGuard)
  async syncCounters() {
    return this.adminService.syncListingCounters();
  }

  // Разовая миграция формата объявлений: reels/reel -> live
  @Post('fix-reels')
  @UseGuards(JwtAuthGuard, AdminGuard)
  async fixReels() {
    return this.adminService.fixReelsToLive();
  }

  // Синхронизация enum категорий (добавит отсутствующие значения в listings_targetcategories_enum)
  @Post('fix-target-categories')
  @UseGuards(JwtAuthGuard, AdminGuard)
  async fixTargetCategoriesEnum() {
    return this.adminService.fixTargetCategoriesEnum();
  }

  // Админ: список объявлений
  @Get('moderation/pending')
  @UseGuards(JwtAuthGuard, AdminGuard)
  async pendingModeration() {
    const [listings, offers] = await Promise.all([
      this.listingsService.listPendingModeration(),
      this.offersService.listPendingModeration(),
    ]);
    return { listings, offers };
  }

  @Post('listings/:id/approve')
  @UseGuards(JwtAuthGuard, AdminGuard)
  async approveListing(@Param('id') id: string) {
    return this.listingsService.approveModeration(id);
  }

  @Post('listings/:id/reject')
  @UseGuards(JwtAuthGuard, AdminGuard)
  async rejectListing(@Param('id') id: string, @Body() body: { reason?: string }) {
    return this.listingsService.rejectModeration(id, body?.reason);
  }

  @Post('offers/:id/approve')
  @UseGuards(JwtAuthGuard, AdminGuard)
  async approveOffer(@Param('id') id: string) {
    return this.offersService.approveModeration(id);
  }

  @Post('offers/:id/reject')
  @UseGuards(JwtAuthGuard, AdminGuard)
  async rejectOffer(@Param('id') id: string, @Body() body: { reason?: string }) {
    return this.offersService.rejectModeration(id, body?.reason);
  }

  @Get('listings')
  @UseGuards(JwtAuthGuard, AdminGuard)
  async getListingsAdmin() {
    return this.adminService.getListingsAdmin();
  }

  /** Заявки на закреп / активные закрепы (ДО :id, иначе перехватит) */
  @Get('listings/pins')
  @UseGuards(JwtAuthGuard, AdminGuard)
  async listPins() {
    return this.listingsService.listPinRequests();
  }

  // Админ: детали объявления + отклики
  @Get('listings/:id')
  @UseGuards(JwtAuthGuard, AdminGuard)
  async getListingDetailAdmin(@Param('id') id: string) {
    return this.adminService.getListingDetailAdmin(id);
  }

  // Админ: удалить/закрыть объявление
  @Patch('listings/:id/delete')
  @UseGuards(JwtAuthGuard, AdminGuard)
  async deleteListing(
    @Param('id') id: string,
    @Body() body: { reason?: string }
  ) {
    return this.adminService.deleteListing(id, body?.reason || 'Модерация администратора');
  }

  /** Активировать закреп после оплаты (отдельная услуга) */
  @Post('listings/:id/pin')
  @UseGuards(JwtAuthGuard, AdminGuard)
  async activatePin(@Param('id') id: string, @Body() body: { days?: number }) {
    return this.listingsService.activatePin(id, body?.days ?? 7);
  }

  @Post('listings/:id/unpin')
  @UseGuards(JwtAuthGuard, AdminGuard)
  async deactivatePin(@Param('id') id: string) {
    return this.listingsService.deactivatePin(id);
  }

  // Админ: массовая рассылка о техработах
  @Post('broadcast/maintenance')
  @UseGuards(JwtAuthGuard, AdminGuard)
  async broadcastMaintenance(@Body() body: { message?: string }) {
    return this.adminService.broadcastMaintenance(body?.message);
  }
}









