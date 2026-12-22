import { BadRequestException, Body, Controller, ForbiddenException, Get, Header, Patch, Query, Req, UnauthorizedException } from '@nestjs/common';
import { IsBoolean, IsIn, IsOptional, IsString, Length, MaxLength, Matches } from 'class-validator';
import { randomUUID } from 'node:crypto';
import type { Request } from 'express';
import { DataSource } from 'typeorm';
import type { AuthedUser } from '../../common/auth.types';

const primaryTenant = () => process.env.BRANDING_PUBLIC_TENANT_ID || 'tenant-hal';
const maxImage = 1_300_000;

class BrandingInput {
  @IsString() @Length(1, 90) headline!: string;
  @IsString() @MaxLength(300) announcement!: string;
  @IsBoolean() syncHero!: boolean;
  @IsIn(['center', 'left', 'right']) position!: string;
  @IsOptional() @IsString() @MaxLength(maxImage) hero!: string | null;
  @IsOptional() @IsString() @MaxLength(maxImage) overview!: string | null;
  @IsOptional() @IsString() @MaxLength(320_000) logo!: string | null;
  @IsOptional() @IsString() @Matches(/^#[0-9A-Fa-f]{6}$/) primaryAccentColor?: string;
  @IsOptional() @IsString() @Length(2, 60) brandName?: string;
}

function image(value?: string | null) {
  if (!value) return null;
  const match = /^data:image\/(jpeg|png|webp);base64,([A-Za-z0-9+/]+={0,2})$/.exec(value);
  if (!match) throw new BadRequestException('Choose a JPEG, PNG or WebP image');
  const bytes = Buffer.from(match[2], 'base64');
  const valid = match[1] === 'jpeg' ? bytes.subarray(0, 3).equals(Buffer.from('ffd8ff', 'hex'))
    : match[1] === 'png' ? bytes.subarray(0, 8).equals(Buffer.from('89504e470d0a1a0a', 'hex'))
      : bytes.toString('ascii', 0, 4) === 'RIFF' && bytes.toString('ascii', 8, 12) === 'WEBP';
  if (!valid) throw new BadRequestException('Image contents do not match their format');
  return value;
}

@Controller('branding')
export class BrandingController {
  constructor(private db: DataSource) {}

  @Get()
  @Header('Cache-Control', 'private, no-store')
  @Header('Vary', 'Authorization, Origin')
  async get(@Req() req: Request & { user?: AuthedUser }, @Query('revision') revision?: string) {
    if (req.headers.authorization && !req.user) throw new UnauthorizedException();
    const tenant = req.user?.tenantId ?? primaryTenant();
    const [row] = await this.db.query(`SELECT revision,
      CASE WHEN revision=? THEN NULL ELSE settings END AS settings, updated_at AS updatedAt
      FROM tenant_branding WHERE tenant_id=?`, [revision ?? '', tenant]);
    const current = row?.revision ?? 'default';
    if (revision === current) return { revision: current, unchanged: true };
    return row ? { revision: current, settings: typeof row.settings === 'string' ? JSON.parse(row.settings) : row.settings, updatedAt: row.updatedAt }
      : { revision: current, settings: null };
  }

  @Patch()
  @Header('Cache-Control', 'private, no-store')
  async update(@Req() req: Request & { user?: AuthedUser }, @Body() input: BrandingInput) {
    if (!req.user) throw new UnauthorizedException();
    const { userId, tenantId } = req.user;
    const settings = { headline: input.headline.trim(), announcement: input.announcement.trim(), syncHero: input.syncHero,
      position: input.position, hero: image(input.hero), overview: image(input.overview), logo: image(input.logo),
      ...(input.primaryAccentColor ? { primaryAccentColor: input.primaryAccentColor } : {}),
      ...(input.brandName ? { brandName: input.brandName.trim() } : {}) };
    if (!settings.headline) throw new BadRequestException('Enter a headline');
    const revision = randomUUID();
    const updatedAt = new Date();
    await this.db.transaction(async db => {
      const [admin] = await db.query(`SELECT 1 FROM users u JOIN user_roles ur ON ur.user_id=u.id JOIN roles r ON r.id=ur.role_id
        WHERE u.id=? AND u.tenant_id=? AND u.is_active=TRUE AND r.code='SUPER_ADMIN'`, [userId, tenantId]);
      if (!admin) throw new ForbiddenException('Only a Super Admin can update branding');
      await db.query(`INSERT INTO tenant_branding (tenant_id,revision,settings,updated_at) VALUES (?,?,?,?)
        ON DUPLICATE KEY UPDATE revision=VALUES(revision), settings=VALUES(settings), updated_at=VALUES(updated_at)`,
      [tenantId, revision, JSON.stringify(settings), updatedAt]);
      await db.query(`INSERT INTO audit_log (id,tenant_id,actor_user_id,action,entity_kind,entity_id)
        VALUES (UUID(),?,?,'BRANDING_UPDATED','TENANT',?)`, [tenantId, userId, tenantId]);
    });
    return { revision, settings, updatedAt };
  }
}
