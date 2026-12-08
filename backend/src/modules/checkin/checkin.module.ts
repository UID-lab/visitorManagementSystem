import { Module } from '@nestjs/common';
import { CheckinService } from './checkin.service';
import { CheckinController } from './checkin.controller';
import { QueueModule } from '../queue/queue.module';

@Module({ imports: [QueueModule], controllers: [CheckinController], providers: [CheckinService] })
export class CheckinModule {}
