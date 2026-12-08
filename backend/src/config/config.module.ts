import { Module } from '@nestjs/common';

// Config facade: env (local) / Secrets Manager (prod), exposed via AppConfig statics.
@Module({})
export class ConfigModule {}
