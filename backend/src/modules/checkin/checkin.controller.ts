import { Body, Controller, Get, HttpCode, Param, Post, Req } from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { Request } from 'express';
import { AuthedUser } from '../../common/auth.types';
import { CheckinService } from './checkin.service';
import { RequirePermissions } from '../../common/guards/permissions.guard';

@ApiTags('CheckIn')
@ApiBearerAuth()
@Controller('checkin')
export class CheckinController {
  constructor(private checkin: CheckinService) {}

  @Post('qr')
  @HttpCode(200)
  @RequirePermissions('checkin.execute')
  checkInQr(@Req() req: Request & { user: AuthedUser }, @Body() b: { qrToken: string; gateId: string; pin?: string }) {
    return this.checkin.checkInByQr(b.qrToken, b.gateId, b.pin, req.user);
  }

  @Post('manual')
  @HttpCode(200)
  @RequirePermissions('checkin.execute')
  manual(@Req() req: Request & { user: AuthedUser }, @Body() b: { visitId: string; gateId: string }) {
    return this.checkin.performCheckIn(b.visitId, b.gateId, undefined, req.user);
  }

  @Post(':visitId/checkout')
  @HttpCode(200)
  @RequirePermissions('checkout.execute')
  checkout(@Req() req: Request & { user: AuthedUser }, @Param('visitId') visitId: string) {
    return this.checkin.checkOut(visitId, req.user);
  }

  @Get('emergency/:branchId/presence')
  @RequirePermissions('visit.read')
  presence(@Req() req: Request & { user: AuthedUser }, @Param('branchId') branchId: string) {
    return this.checkin.rollCall(branchId, req.user.tenantId);
  }
}
