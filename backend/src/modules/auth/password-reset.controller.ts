import { isRestrictedBootstrap } from '../../config/deployment-mode';
import { ServiceUnavailableException, Body, Controller, Get, Header, HttpCode, Param, Post, Req } from '@nestjs/common';
import { Throttle } from '@nestjs/throttler';
import { IsEmail, IsString, Length, Matches, MaxLength } from 'class-validator';
import { Transform } from 'class-transformer';
import type { Request } from 'express';
import { Public } from '../../common/public.decorator';
import { RequirePermissions } from '../../common/guards/permissions.guard';
import type { AuthedUser } from '../../common/auth.types';
import { PasswordResetService } from './password-reset.service';

export class RecoveryRequest {
  @Transform(({ value }) => typeof value === 'string' ? value.trim().toLowerCase() : value)
  @IsEmail() @MaxLength(255) email!: string;
}
export class RecoveryCompletion {
  @IsString() @Matches(/^[A-Za-z0-9_-]{43}$/) token!: string;
  @IsString() @Length(5, 128) @Matches(/^(?=.*[A-Z])(?=.*[^A-Za-z\s]).+$/) password!: string;
}

@Controller()
export class PasswordResetController {
  constructor(private resets: PasswordResetService) {}

  @Public()
  @Throttle({ default: { limit: 5, ttl: 60_000 } })
  @Post('auth/password-reset/request')
  @HttpCode(202)
  request(@Body() input: RecoveryRequest) {
    this.requireLiveRecovery();
    return this.resets.request(input.email);
  }

  @Public()
  @Throttle({ default: { limit: 5, ttl: 60_000 } })
  @Post('auth/password-reset/complete')
  @HttpCode(200)
  complete(@Body() input: RecoveryCompletion) {
    this.requireLiveRecovery();
    return this.resets.complete(input.token, input.password);
  }

  @RequirePermissions('employee.manage')
  @Get('employees/password-resets')
  @Header('Cache-Control', 'private, no-store')
  pending(@Req() req: Request & { user: AuthedUser }) { return this.resets.pending(req.user); }

  @RequirePermissions('employee.manage')
  @Throttle({ default: { limit: 12, ttl: 60_000 } })
  @Post('employees/:id/password-reset')
  @HttpCode(200)
  issue(@Req() req: Request & { user: AuthedUser }, @Param('id') id: string) {
    this.requireLiveRecovery();
    return this.resets.issue(req.user, id, req.get('Origin'));
  }

  private requireLiveRecovery() {
    if (isRestrictedBootstrap()) throw new ServiceUnavailableException('Password recovery is disabled during restricted bootstrap');
  }
}
