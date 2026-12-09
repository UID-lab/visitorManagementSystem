import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { ApprovalsService } from './approvals.service';
import { ApprovalPlanService } from './approval-plan.service';
import { ApprovalsController } from './approvals.controller';
import { ApprovalStepEntity } from '../visitors/entities';
import { VisitorsModule } from '../visitors/visitors.module';
import { QueueModule } from "../queue/queue.module";

@Module({
  imports: [TypeOrmModule.forFeature([ApprovalStepEntity]), VisitorsModule, QueueModule],
  controllers: [ApprovalsController],
  providers: [ApprovalsService, ApprovalPlanService],
})
export class ApprovalsModule {}
