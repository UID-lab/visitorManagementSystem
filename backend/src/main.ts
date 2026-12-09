import 'reflect-metadata';
import { NestExpressApplication } from '@nestjs/platform-express';
import { NestFactory } from '@nestjs/core';
import { ValidationPipe, VersioningType } from '@nestjs/common';
import { DocumentBuilder, SwaggerModule } from '@nestjs/swagger';
import helmet from 'helmet';
import { AppModule } from './app.module';
import { AppConfig } from './config/config.service';
import { HttpExceptionFilter } from './common/filters/http-exception.filter';
import { LoggingInterceptor } from './common/interceptors/logging.interceptor';
import { IdempotencyInterceptor } from './common/interceptors/idempotency.interceptor';

async function bootstrap() {
  const app = await NestFactory.create<NestExpressApplication>(AppModule, { bufferLogs: true, bodyParser: false });

  app.useBodyParser('json', { limit: '320kb' });
  app.use(helmet());
  app.enableCors({ origin: (process.env.CORS_ORIGINS || '').split(','), credentials: true });
  app.setGlobalPrefix('v1');
  app.enableVersioning({ type: VersioningType.URI });

  // Strict validation at the boundary: reject unknown props, fail fast, no coercions of NaN.
  app.useGlobalPipes(
    new ValidationPipe({ whitelist: true, forbidNonWhitelisted: true, transform: true }),
  );
  app.useGlobalFilters(new HttpExceptionFilter());
  app.useGlobalInterceptors(new LoggingInterceptor(), new IdempotencyInterceptor());

  // /health used by ALB target-group checks; /health/ready by ECS.
  const swagger = new DocumentBuilder()
    .setTitle('HAL VMS API')
    .setVersion('1.0.0')
    .addBearerAuth()
    .build();
  SwaggerModule.setup('docs', app, SwaggerModule.createDocument(app, swagger));

  await app.listen(process.env.PORT ?? 3000);
}

// Worker mode: same image, runs queue consumers instead of the HTTP server.
if (process.env.IS_WORKER === 'true') {
  import('./modules/queue/worker.main').then((m) => m.runWorker());
} else {
  bootstrap();
}
