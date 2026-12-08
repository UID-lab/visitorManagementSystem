import { Body, Controller, Get, Param, Post, UseGuards } from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { CheckinService } from './checkin.service';
import { RequirePermissions } from '../../common/guards/permissions.guard';

@ApiTags('CheckIn')
@ApiBearerAuth()
@Controller('checkin')
export class CheckinController {
  constructor(private checkin: CheckinService) {}

  @Post('qr')
  @RequirePermissions('checkin.execute')
  checkInQr(@Body() b: { qrToken: string; gateId: string; pin?: string }) {
    return this.checkin.checkInByQr(b.qrToken, b.gateId, b.pin);
  }

  @Post('manual')
  @RequirePermissions('checkin.execute')
  manual(@Body() b: { visitId: string; gateId: string }) { return this.checkin.performCheckIn(b.visitId, b.gateId); }

  @Post(':visitId/checkout')
  @RequirePermissions('checkout.execute')
  checkout(@Param('visitId') visitId: string) { return this.checkin.checkOut(visitId); }

  @Get('emergency/:branchId/presence')
  @RequirePermissions('visit.read')
  presence(@Param('branchId') branchId: string) { return this.checkin.rollCall(branchId); }
}
