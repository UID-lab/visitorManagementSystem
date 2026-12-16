import { assertProductionConfig } from './config/production';
import 'reflect-metadata';
import { NestExpressApplication } from '@nestjs/platform-express';
import { NestFactory } from '@nestjs/core';
import { ValidationPipe, VersioningType } from '@nestjs/common';
import { SwaggerModule } from '@nestjs/swagger';
import { createOpenApi } from './docs/openapi';
import helmet from 'helmet';
import { json, type Request, type Response, type NextFunction } from 'express';
import { AppModule } from './app.module';
import { HttpExceptionFilter } from './common/filters/http-exception.filter';
import { LoggingInterceptor } from './common/interceptors/logging.interceptor';
import { IdempotencyInterceptor } from './common/interceptors/idempotency.interceptor';
import { logger } from './common/logger';

async function bootstrap() {
  const app = await NestFactory.create<NestExpressApplication>(AppModule, { bufferLogs: true, bodyParser: false });

  app.enableShutdownHooks();
  if (process.env.TRUST_PROXY === '1') app.set('trust proxy', 1);
  if (process.env.NODE_ENV === 'production') app.use((_req: Request, res: Response, next: NextFunction) => {
    res.setHeader('Cache-Control', 'private, no-store');
    next();
  });

  app.use('/v1/branding', json({ limit: '3mb' }));
  app.use('/v1/visits', json({ limit: '10mb' }));
  app.use('/v1/checkin/qr/arrival', json({ limit: '10mb' }));
  app.useBodyParser('json', { limit: '320kb' });
  app.use(helmet());
  app.enableCors({ origin: (process.env.CORS_ORIGINS || '').split(','), credentials: true });
  app.setGlobalPrefix('v1');
  app.enableVersioning({ type: VersioningType.URI });

  app.useGlobalPipes(
    new ValidationPipe({ whitelist: true, forbidNonWhitelisted: true, transform: true }),
  );
  app.useGlobalFilters(new HttpExceptionFilter());
  app.useGlobalInterceptors(new LoggingInterceptor(), new IdempotencyInterceptor());

  if (process.env.NODE_ENV !== 'production' || process.env.ENABLE_SWAGGER === 'true') SwaggerModule.setup('docs', app, createOpenApi(), {
    customSiteTitle: 'HATSOFF VMS API reference',
    swaggerOptions: { docExpansion: 'list', filter: true, displayRequestDuration: true },
  });

  await app.listen(process.env.PORT ?? 3000);
  logger.info({ event: 'api.started', port: Number(process.env.PORT ?? 3000) }, 'API started');
}

assertProductionConfig();

async function start() {
  try {
    if (process.env.IS_WORKER === 'true') {
      const worker = await import('./modules/queue/worker.main');
      await worker.runWorker();
    } else {
      await bootstrap();
    }
  } catch (error) {
    // Error messages and stacks may contain connection strings or configuration values.
    logger.fatal({
      event: 'application.startup.failed',
      role: process.env.IS_WORKER === 'true' ? 'worker' : 'api',
      errorType: error instanceof Error ? error.name : 'UnknownError',
    }, 'Application startup failed');
    process.exitCode = 1;
  }
}

void start();
