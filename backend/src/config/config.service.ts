import { readFileSync } from 'node:fs';

// Central typed config. Secrets come from AWS Secrets Manager (prod) / env (local).
export class AppConfig {
  static env<T>(key: string, fallback?: T): T {
    const v = process.env[key];
    return (v === undefined ? fallback : v) as T;
  }

  static get isProd() { return this.env('NODE_ENV') === 'production'; }

  static get jwt() {
    return {
      // HS256 for API access tokens (15 min). Secret rotated via Secrets Manager;
      // kid in the JWT header selects the current key with a dual-accept window.
      accessSecret: this.env('JWT_ACCESS_SECRET', 'dev-only'),
      accessTtl: 900,
      issuer: 'hal-vms',
    };
  }

  static str(key: string, fallback: string): string {
    const v = process.env[key];
    return v === undefined ? fallback : v;
  }

  static get typeorm() {
    const host = this.str('DB_HOST', 'localhost');
    const user = this.str('DB_USER', 'vms');
    const password = this.str('DB_PASSWORD', 'vms');
    const ssl = process.env.DB_TLS_CA ? { ca: readFileSync(process.env.DB_TLS_CA), rejectUnauthorized: true, verifyIdentity: true } : undefined;
    const replicaHost = process.env.DB_REPLICA_HOST;
    const port = Number(this.str('DB_PORT', '3306'));
    return {
      type: 'mysql' as const,
      host,
      port,
      timezone: 'Z',
      username: user,
      password,
      database: this.str('DB_NAME', 'hal_vms'),
      entities: [__dirname + '/../modules/**/entities{.ts,.js}'],
      synchronize: false, // migrations only, ever
      retryAttempts: 3,
      ssl,
      connectTimeout: 5000,
      extra: {
        queueLimit: 50,
        connectionLimit: 12,
        // MySQL's test image uses caching_sha2_password. Only permit retrieval on developer loopback.
        allowPublicKeyRetrieval: !this.isProd && !ssl && ['127.0.0.1', 'localhost', '::1'].includes(host),
      },
      ...(replicaHost ? { replication: {
        master: { host, port, username: user, password },
        slaves: [{ host: replicaHost, port, username: user, password }],
      } } : {}),
    };
  }

  static get redis() {
    return { url: this.env('REDIS_URL', 'redis://localhost:6379') };
  }

  static get sqs() {
    return {
      notificationsQueue: this.env('SQS_NOTIFICATIONS_URL', ''),
      jobsQueue: this.env('SQS_JOBS_URL', ''),
      region: this.env('AWS_REGION', 'ap-south-1'),
    };
  }

  static get qr() {
    // QR signing key fetched at boot; key version enables rotation with dual-accept.
    return { secret: this.env('QR_SIGNING_SECRET', 'dev-qr-secret'), ttlHours: Number(this.env('QR_TTL_HOURS', 24)) };
  }

  static get retention() { return { defaultDays: Number(this.env('RETENTION_DAYS', 365)) }; }
}
