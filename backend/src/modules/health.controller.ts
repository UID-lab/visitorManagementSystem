import { Controller, Get } from '@nestjs/common';
import { Public } from '../common/public.decorator';

// ALB target-group + ECS health checks. Liveness: process is up.
// Readiness would add DB/Redis pings; kept separate for k8s later.
@Controller('health')
export class HealthController {
  @Public()
  @Get()
  check() {
    return { status: 'ok', service: 'hal-vms-api', uptime: process.uptime() };
  }
}
