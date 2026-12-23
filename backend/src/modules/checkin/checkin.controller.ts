import { Body, Controller, Get, HttpCode, Param, Post, Query, Req } from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { Type } from 'class-transformer';
import { GadgetInput, IdentityEvidenceInput } from '../visitors/visit.dto';
import { ArrayMaxSize, ArrayMinSize, IsArray, IsBoolean, IsInt, IsOptional, IsString, Length, Max, Min, ValidateNested } from 'class-validator';
import { Request } from 'express';
import { AuthedUser } from '../../common/auth.types';
import { CheckinService } from './checkin.service';
import { RequirePermissions } from '../../common/guards/permissions.guard';

class MusterInput { @IsBoolean() accounted!: boolean; }

class PassInput { @IsString() @Length(1, 2048) qrToken!: string; }
class QrEntryInput extends PassInput {
  @IsString() @Length(1, 36) gateId!: string;
  @IsOptional() @IsString() @Length(1, 32) pin?: string;
  @IsOptional() @IsArray() @ArrayMaxSize(300) @ValidateNested({ each: true }) @Type(() => GadgetInput)
  gadgets?: GadgetInput[];
}
class ArrivalInput extends PassInput {
  @IsString() @Length(1, 36) gateId!: string;
  @IsArray() @ArrayMinSize(1) @ArrayMaxSize(50) @ValidateNested({ each: true }) @Type(() => IdentityEvidenceInput)
  identityEvidence!: IdentityEvidenceInput[];
  @IsOptional() @IsArray() @ArrayMaxSize(300) @ValidateNested({ each: true }) @Type(() => GadgetInput)
  gadgets?: GadgetInput[];
}

class PrintPassInput extends PassInput {
  @IsString() @Length(1, 36) gateId!: string;
  @IsOptional() @IsInt() @Min(0) @Max(49) personIndex?: number;
  @IsOptional() @IsString() @Length(1, 200000) facePhoto?: string;
}

class ManualEntryInput {
  @IsString() @Length(1, 36) visitId!: string;
  @IsString() @Length(1, 36) gateId!: string;
}

@ApiTags('CheckIn')
@ApiBearerAuth()
@Controller('checkin')
export class CheckinController {
  constructor(private checkin: CheckinService) {}

  @Post('qr/review')
  @HttpCode(200)
  @RequirePermissions('checkin.execute')
  review(@Req() req: Request & { user: AuthedUser }, @Body() input: PassInput) {
    return this.checkin.review(input.qrToken, req.user);
  }

  @Post('qr')
  @HttpCode(200)
  @RequirePermissions('checkin.execute')
  checkInQr(@Req() req: Request & { user: AuthedUser }, @Body() b: QrEntryInput) {
    return this.checkin.checkInByQr(b.qrToken, b.gateId, b.pin, req.user, b.gadgets ?? []);
  }

  @Post('qr/arrival')
  @HttpCode(200)
  @RequirePermissions('checkin.execute')
  arrival(@Req() req: Request & { user: AuthedUser }, @Body() input: ArrivalInput) {
    return this.checkin.captureArrival(input.qrToken, input.gateId, req.user, input.identityEvidence, input.gadgets ?? []);
  }

  @Post('qr/pass')
  @HttpCode(200)
  @RequirePermissions('checkin.execute')
  printPass(@Req() req: Request & { user: AuthedUser }, @Body() b: PrintPassInput) {
    return this.checkin.printPass(b.qrToken, b.gateId, req.user, b.personIndex, b.facePhoto);
  }

  @Post('manual')
  @HttpCode(200)
  @RequirePermissions('checkin.execute')
  manual(@Req() req: Request & { user: AuthedUser }, @Body() b: ManualEntryInput) {
    return this.checkin.performCheckIn(b.visitId, b.gateId, undefined, req.user);
  }

  @Post(':visitId/checkout')
  @HttpCode(200)
  @RequirePermissions('checkout.execute')
  checkout(@Req() req: Request & { user: AuthedUser }, @Param('visitId') visitId: string) {
    return this.checkin.checkOut(visitId, req.user);
  }

  @Post('emergency/:branchId/presence/:visitId/accounted')
  @HttpCode(200)
  @RequirePermissions('branch.emergency.set')
  markAccounted(@Req() req: Request & { user: AuthedUser }, @Param('branchId') branchId: string,
    @Param('visitId') visitId: string, @Body() input: MusterInput) {
    return this.checkin.markAccounted(branchId, visitId, req.user, input.accounted);
  }

  @Get('emergency/:branchId/departures')
  @RequirePermissions('presence.read')
  departures(@Req() req: Request & { user: AuthedUser }, @Param('branchId') branchId: string) {
    return this.checkin.departures(branchId, req.user.tenantId);
  }

  @Get('emergency/:branchId/presence')
  @RequirePermissions('presence.read')
  presence(@Req() req: Request & { user: AuthedUser }, @Param('branchId') branchId: string, @Query('division') division?: string) {
    return this.checkin.rollCall(branchId, req.user.tenantId, division);
  }
}
