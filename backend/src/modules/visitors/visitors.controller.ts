import { isRestrictedBootstrap, isSyntheticVisitorEmail } from '../../config/deployment-mode';
import { StorageService } from '../storage/storage.service';
import { BadRequestException, Body, Controller, ForbiddenException, Get, HttpCode, Param, Post, Query, Req, Res, Header, NotImplementedException, ParseIntPipe } from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { Request, Response } from 'express';
import { Throttle } from '@nestjs/throttler';
import { IsEmail, IsString, Length, MaxLength } from 'class-validator';
import { CreateVisitInput } from './visit.dto';
import { DirectoryService } from './directory.service';
import { VisitsService } from './visits.service';
import { assertResourcePermission, RequirePermissions } from '../../common/guards/permissions.guard';
import { AuthedUser } from '../../common/auth.types';

class ReturningVisitorInput {
  @IsString() @Length(1,36) branchId!: string;
  @IsEmail() @MaxLength(255) email!: string;
}

@ApiTags('Visits')
@ApiBearerAuth()
@Controller()
export class VisitorsController {
  constructor(private visits: VisitsService, private directory: DirectoryService, private storage: StorageService) {}

  @Get('visits/directory')
  @RequirePermissions('visitor.directory')
  @Header('Cache-Control', 'private, no-store')
  list(@Req() req: Request & { user: AuthedUser }, @Query('branchId') branchId: string,
    @Query('page') page?: string, @Query('search') search?: string, @Query('status') status?: string) {
    return this.directory.list(req.user, branchId, page, search, status);
  }

  @Get('visits/:id/identity/:index/:kind')
  @RequirePermissions('visitor.read')
  @Header('Cache-Control', 'private, no-store')
  async image(@Req() req: Request & { user: AuthedUser }, @Param('id') id: string,
    @Param('index', ParseIntPipe) index: number, @Param('kind') kind: string,
    @Res() response: Response) {
    const { bytes, objectKey } = await this.directory.image(req.user, id, index, kind);
    if (this.storage.enabled && objectKey) {
      const url = await this.storage.signedReadUrl(objectKey, 60);
      if (req.get('Accept') === 'application/vnd.hatsoff.identity-link+json') return response.json({ url, expiresIn: 60 });
      return response.redirect(302, url);
    }
    return response.type('jpeg').send(bytes);
  }

  @Post('visits/returning-profile')
  @HttpCode(200)
  @Header('Cache-Control', 'private, no-store')
  @Throttle({ default: { ttl: 60_000, limit: 40 } })
  @RequirePermissions('visit.pre_register')
  returningProfile(@Req() req: Request & { user: AuthedUser }, @Body() input: ReturningVisitorInput) {
    return this.directory.returningProfile(req.user, input.branchId, input.email);
  }

  @Post('visits')
  @RequirePermissions('visit.create')
  create(@Req() req: Request & { user: AuthedUser }, @Body() input: CreateVisitInput) {
    assertResourcePermission(req.user, req.user.tenantId, input.branchId,
      input.source === 'PRE_REG' ? 'visit.pre_register' : 'visit.walk_in');
    // A Super Admin pre-registers on behalf of an employee: no host or approver is chosen, the Super Admin is the
    // host and must give their own employee ID; the visit is pre-approved (no approval workflow).
    const superAdminPreRegistration = input.source === 'PRE_REG' && req.user.roles.some(role => role.roleCode === 'SUPER_ADMIN');
    if (input.source === 'PRE_REG' && !superAdminPreRegistration && input.hostUserId !== req.user.userId) {
      throw new ForbiddenException('Pre-registration must be submitted by its host');
    }
    if (!superAdminPreRegistration && !input.hostUserId) throw new BadRequestException('hostUserId is required');
    if (isRestrictedBootstrap() && [input.visitor, ...(input.companions ?? [])].some(visitor => !isSyntheticVisitorEmail(visitor.email))) {
      throw new ForbiddenException('Use synthetic .test visitor email addresses during restricted bootstrap');
    }
    const key = req.get('Idempotency-Key');
    return this.visits.createVisit(req.user.tenantId, input, key ? { actor: req.user.userId, key } : undefined,
      { preApproved: superAdminPreRegistration, actorId: req.user.userId });
  }

  @Post('visitors/:id/photo')
  @RequirePermissions('visitor.create')
  uploadPhoto(@Req() req: Request, @Param('id') id: string, @Body() b: { base64: string }) { throw new NotImplementedException('Use walk-in registration to capture identity evidence'); }

  @Get('visits/:id/invite/resend')
  @RequirePermissions('visit.update')
  resend(@Param('id') id: string) { throw new NotImplementedException('Invite resend is unavailable'); }

  @Post('visits/:id/nda')
  @RequirePermissions('checkin.execute')
  nda(@Param('id') id: string, @Body() b: { signatureDataUrl: string; agreedAt: string; ipAddress: string }) { throw new NotImplementedException('This entry operation is unavailable'); }

  @Post('visits/:id/assets')
  @RequirePermissions('checkin.execute')
  asset(@Param('id') id: string, @Body() b: { kind: string; description: string; serialNo?: string }) { throw new NotImplementedException('This entry operation is unavailable'); }

  @Post('visits/:id/vehicle')
  @RequirePermissions('checkin.execute')
  vehicle(@Param('id') id: string, @Body() b: { plateNo: string; makeModel?: string; driverName?: string }) { throw new NotImplementedException('This entry operation is unavailable'); }
}
