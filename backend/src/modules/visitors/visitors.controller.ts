import { Body, Controller, ForbiddenException, Get, Param, Post, Query, Req, Header, ParseIntPipe, StreamableFile } from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { Request } from 'express';
import { CreateVisitInput } from './visit.dto';
import { DirectoryService } from './directory.service';
import { VisitsService } from './visits.service';
import { assertResourcePermission, RequirePermissions } from '../../common/guards/permissions.guard';
import { AuthedUser } from '../../common/auth.types';

@ApiTags('Visits')
@ApiBearerAuth()
@Controller()
export class VisitorsController {
  constructor(private visits: VisitsService, private directory: DirectoryService) {}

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
    @Param('index', ParseIntPipe) index: number, @Param('kind') kind: string) {
    return new StreamableFile(await this.directory.image(req.user, id, index, kind), { type: 'image/jpeg' });
  }

  @Post('visits')
  @RequirePermissions('visit.create')
  create(@Req() req: Request & { user: AuthedUser }, @Body() input: CreateVisitInput) {
    assertResourcePermission(req.user, req.user.tenantId, input.branchId,
      input.source === 'PRE_REG' ? 'visit.pre_register' : 'visit.walk_in');
    if (input.source === 'PRE_REG' && input.hostUserId !== req.user.userId &&
        !req.user.roles.some(role => role.roleCode === 'SUPER_ADMIN')) {
      throw new ForbiddenException('Pre-registration must be submitted by its host');
    }
    return this.visits.createVisit(req.user.tenantId, input);
  }

  @Post('visitors/:id/photo')
  @RequirePermissions('visitor.create')
  uploadPhoto(@Req() req: Request, @Param('id') id: string, @Body() b: { base64: string }) { /* storage + documents row */ return { ok: true }; }

  @Get('visits/:id/invite/resend')
  @RequirePermissions('visit.update')
  resend(@Param('id') id: string) { return { queued: true }; }

  @Post('visits/:id/nda')
  @RequirePermissions('checkin.execute')
  nda(@Param('id') id: string, @Body() b: { signatureDataUrl: string; agreedAt: string; ipAddress: string }) { return { ok: true }; }

  @Post('visits/:id/assets')
  @RequirePermissions('checkin.execute')
  asset(@Param('id') id: string, @Body() b: { kind: string; description: string; serialNo?: string }) { return { ok: true }; }

  @Post('visits/:id/vehicle')
  @RequirePermissions('checkin.execute')
  vehicle(@Param('id') id: string, @Body() b: { plateNo: string; makeModel?: string; driverName?: string }) { return { ok: true }; }
}
