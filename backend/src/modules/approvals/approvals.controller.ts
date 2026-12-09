import { Body, Controller, Get, HttpCode, Param, Post, Query, Req } from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { IsBoolean, IsIn, IsOptional, IsString, MaxLength } from 'class-validator';
import type { Request } from 'express';
import { ApprovalsService } from './approvals.service';
import { RequirePermissions } from '../../common/guards/permissions.guard';
import { AuthedUser } from '../../common/auth.types';

class DecisionInput {
  @IsIn(['APPROVED', 'REJECTED']) decision!: 'APPROVED' | 'REJECTED';
  @IsOptional() @IsBoolean() gadgetsReviewed?: boolean;
  @IsOptional() @IsString() @MaxLength(500) comment?: string;
}

@ApiTags('Approvals')
@ApiBearerAuth()
@Controller('approvals')
@RequirePermissions('visit.approve')
export class ApprovalsController {
  constructor(private approvals: ApprovalsService) {}

  @Get('pending')
  pending(@Req() req: Request & { user: AuthedUser }, @Query('branchId') branchId: string) {
    return this.approvals.pending(req.user, branchId);
  }

  @Post('visits/:visitId/remind')
  @HttpCode(202)
  @RequirePermissions('checkin.execute')
  remind(@Req() req: Request & { user: AuthedUser }, @Param('visitId') visitId: string) {
    return this.approvals.remind(visitId, req.user);
  }

  @Post(':stepId/decide')
  @HttpCode(200)
  decide(@Req() req: Request & { user: AuthedUser }, @Param('stepId') stepId: string, @Body() decision: DecisionInput) {
    return this.approvals.decide(stepId, req.user, decision.decision, decision.gadgetsReviewed ?? false, decision.comment);
  }
}
