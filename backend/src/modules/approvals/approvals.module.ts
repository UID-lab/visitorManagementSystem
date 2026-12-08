import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { ApprovalsService } from './approvals.service';
import { ApprovalPlanService } from './approval-plan.service';
import { ApprovalsController } from './approvals.controller';
import { ApprovalStepEntity } from '../visitors/entities';
import { VisitorsModule } from '../visitors/visitors.module';

@Module({
  imports: [TypeOrmModule.forFeature([ApprovalStepEntity]), VisitorsModule],
  controllers: [ApprovalsController],
  providers: [ApprovalsService, ApprovalPlanService],
})
export class ApprovalsModule {}
