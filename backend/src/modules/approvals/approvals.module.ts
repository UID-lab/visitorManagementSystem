import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { ApprovalsService } from './approvals.service';
import { ApprovalPlanService, ApprovalStepEntity } from './approval-plan.service';
import { ApprovalsController } from './approvals.controller';
import { VisitorsModule } from '../visitors/visitors.module';

@Module({
  imports: [TypeOrmModule.forFeature([ApprovalStepEntity]), VisitorsModule],
  controllers: [ApprovalsController],
  providers: [ApprovalsService, ApprovalPlanService],
})
export class ApprovalsModule {}
