import { Body, Controller, Get, Post, UseGuards } from '@nestjs/common';
import { Throttle } from '@nestjs/throttler';
import { ApiTags, ApiBearerAuth } from '@nestjs/swagger';
import { AuthService } from './auth.service';
import { Public } from '../../common/public.decorator';

@ApiTags('Auth')
@Controller('auth')
export class AuthController {
  constructor(private auth: AuthService) {}

  @Public()
  // Strict by default (5/min); relaxed only for local dev via env.
  // Decorator args are evaluated at import time, after env is loaded.
  @Throttle({ default: { limit: Number(process.env.LOGIN_RATE_LIMIT ?? (process.env.NODE_ENV === 'development' ? 20 : 5)), ttl: 60_000 } })
  @Post('login')
  login(@Body() b: { email: string; password: string }) {
    return this.auth.login(b.email, b.password);
  }

  @Public()
  @Throttle({ default: { limit: 10, ttl: 60_000 } })
  @Post('mfa/verify')
  verifyMfa(@Body() b: { target: string; code: string; purpose: string; visitId?: string }) {
    return this.auth.verifyOtp(b.purpose, b.target, b.code);
  }

  @Public()
  @Post('refresh')
  refresh(@Body() b: { refreshToken: string }) { return this.auth.refresh(b.refreshToken); }

  @ApiBearerAuth()
  @Post('logout')
  logout(@Body() b: { refreshToken: string }) { return this.auth.logout(b.refreshToken); }

  @ApiBearerAuth()
  @Get('me')
  me() { return { ok: true }; }
}
