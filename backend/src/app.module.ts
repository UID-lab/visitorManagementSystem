import { Module, NestModule, MiddlewareConsumer } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { ScheduleModule } from '@nestjs/schedule';
import { ThrottlerModule, ThrottlerGuard } from '@nestjs/throttler';
import { APP_GUARD } from '@nestjs/core';
import { JwtModule } from '@nestjs/jwt';
import { ConfigModule } from './config/config.module';
import { RedisModule } from './common/redis.module';
import { JwtAuthMiddleware } from './modules/auth/jwt.strategy';
import { AuthModule } from './modules/auth/auth.module';
import { UsersModule } from './modules/users/users.module';
import { BranchesModule } from './modules/branches/branches.module';
import { VisitorsModule } from './modules/visitors/visitors.module';
import { ApprovalsModule } from './modules/approvals/approvals.module';
import { CheckinModule } from './modules/checkin/checkin.module';
import { NotificationsModule } from './modules/notifications/notifications.module';
import { AuditModule } from './modules/audit/audit.module';
import { QueueModule } from './modules/queue/queue.module';
import { StorageModule } from './modules/storage/storage.module';
import { AppConfig } from './config/config.service';
import { PermissionsGuard } from './common/guards/permissions.guard';
import { BrandingController } from './modules/branding/branding.controller';
import { HealthController } from './modules/health.controller';
import { ReportsModule } from "./modules/reports/reports.module";

@Module({
  imports: [
    ConfigModule,
    JwtModule.register({ global: true, secret: AppConfig.jwt.accessSecret, signOptions: { expiresIn: AppConfig.jwt.accessTtl, issuer: AppConfig.jwt.issuer } }),
    ScheduleModule.forRoot(),
    // Redis-backed sliding-window rate limit; stricter buckets set on auth endpoints.
    ThrottlerModule.forRoot([{ ttl: 60_000, limit: 600 }]),
    TypeOrmModule.forRootAsync({
      useFactory: () => AppConfig.typeorm,
    }),
    RedisModule,
    AuthModule,
    UsersModule,
    BranchesModule,
    VisitorsModule,
    ApprovalsModule,
    CheckinModule,
    NotificationsModule,
    AuditModule,
    QueueModule,
    StorageModule,
    ReportsModule,
  ],
  controllers: [HealthController, BrandingController],
  providers: [
    { provide: APP_GUARD, useClass: ThrottlerGuard },
    { provide: APP_GUARD, useClass: PermissionsGuard },
    PermissionsGuard,
  ],
})
export class AppModule implements NestModule {
  configure(consumer: MiddlewareConsumer) {
    // Bind JWT auth middleware to all routes; @Public() routes still pass through
    // but req.user will be undefined and PermissionsGuard allows them.
    consumer.apply(JwtAuthMiddleware).forRoutes('{*path}');
  }
}

// application role: HTTP API
// application role: worker (IS_WORKER=true) — consumes SQS queues
