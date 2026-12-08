import { Body, Controller, Get, Param, Post, Query, Req } from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { Request } from 'express';
import { ApprovalsService } from './approvals.service';
import { RequirePermissions } from '../../common/guards/permissions.guard';
import { AuthedUser } from '../../common/auth.types';

@ApiTags('Approvals')
@ApiBearerAuth()
@Controller('approvals')
export class ApprovalsController {
  constructor(private approvals: ApprovalsService) {}

  @Get('pending')
  @RequirePermissions('visit.approve')
  pending(@Query('branchId') branchId: string, @Query('cursor') cursor?: string) {
    return { branchId, cursor };
  }

  @Post(':stepId/decide')
  @RequirePermissions('visit.approve')
  async decide(@Req() req: Request & { user: AuthedUser }, @Param('stepId') stepId: string,
               @Body() b: { decision: 'APPROVED' | 'REJECTED'; comment?: string }) {
    return this.approvals.decide(stepId, req.user.userId, b.decision, b.comment);
  }
}
