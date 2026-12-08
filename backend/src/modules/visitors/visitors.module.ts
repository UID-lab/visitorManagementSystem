import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { ApprovalStepEntity, Visitor, Visit } from './entities';
import { ApprovalPlanService } from '../approvals/approval-plan.service';
import { VisitsService } from './visits.service';
import { ScreeningService } from './screening.service';
import { VisitorsController } from './visitors.controller';
import { QueueModule } from '../queue/queue.module';
import { AuditModule } from '../audit/audit.module';

@Module({
  imports: [TypeOrmModule.forFeature([Visitor, Visit, ApprovalStepEntity]), QueueModule, AuditModule],
  controllers: [VisitorsController],
  providers: [VisitsService, ScreeningService, ApprovalPlanService],
  exports: [VisitsService],
})
export class VisitorsModule {}
