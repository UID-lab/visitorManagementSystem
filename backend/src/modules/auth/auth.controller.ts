import { IsEmail, IsString, Length, MaxLength } from 'class-validator';
import { Body, Controller, Get, HttpCode, Post, Req } from '@nestjs/common';
import { Throttle } from '@nestjs/throttler';
import { ApiTags, ApiBearerAuth } from '@nestjs/swagger';
import type { Request } from 'express';
import { AuthedUser } from '../../common/auth.types';
import { AuthService } from './auth.service';
import { Public } from '../../common/public.decorator';
import { RequirePermissions } from '../../common/guards/permissions.guard';

function loginRateLimit() {
  const configured = Number(process.env.LOGIN_RATE_LIMIT);
  const valid = Number.isSafeInteger(configured) && configured > 0;
  if (process.env.NODE_ENV === 'development' || process.env.NODE_ENV === 'test') return valid ? configured : 20;
  return valid ? Math.min(configured, 5) : 5;
}

class LocalLogin {
  @IsEmail() @MaxLength(255) email!: string;
  @IsString() @Length(1, 128) password!: string;
}

@ApiTags('Auth')
@Controller('auth')
export class AuthController {
  constructor(private auth: AuthService) {}

  @Public()
  @Throttle({ default: { limit: loginRateLimit(), ttl: 60_000 } })
  @Post('login')
  @HttpCode(200)
  login(@Body() b: LocalLogin) {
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
  @RequirePermissions()
  @Post('logout')
  logout(@Req() req: Request, @Body() b: { refreshToken: string }) {
    return this.auth.logout(b.refreshToken, req.headers.authorization?.split(' ')[1]);
  }

  @ApiBearerAuth()
  @RequirePermissions()
  @Get('me')
  me(@Req() req: Request & { user: AuthedUser }) { return this.auth.workspace(req.user); }
}
