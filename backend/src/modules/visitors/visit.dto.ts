import { Type, Transform } from 'class-transformer';
import { IsEmail, IsIn, IsInt, IsISO8601, IsOptional, IsString, Length, Matches, Max, MaxLength, Min, ValidateNested, IsDefined } from 'class-validator';

const trim = ({ value }: { value: unknown }) => typeof value === 'string' ? value.trim() : value;

export class VisitorInput {
  @Transform(trim) @IsString() @Length(2, 120) fullName!: string;
  @Transform(trim) @Matches(/^\+91[0-9]{10}$/) phone!: string;
  @IsOptional() @Transform(trim) @IsEmail() @MaxLength(255) email?: string;
  @IsOptional() @Transform(trim) @IsString() @MaxLength(120) company?: string;
  @IsOptional() @Transform(trim) @IsString() @Length(1, 120) division?: string;
}

export class CreateVisitInput {
  @IsString() @Length(1, 36) branchId!: string;
  @IsString() @Length(1, 36) hostUserId!: string;
  @IsDefined() @ValidateNested() @Type(() => VisitorInput) visitor!: VisitorInput;
  @IsIn(['MEETING', 'INTERVIEW', 'VENDOR_DELIVERY', 'AUDIT', 'MAINTENANCE', 'OTHER']) purpose!: string;
  @IsOptional() @IsIn(['PRE_REG', 'WALK_IN']) source?: 'PRE_REG' | 'WALK_IN';
  @IsISO8601({ strict: true }) scheduledStart!: string;
  @IsISO8601({ strict: true }) scheduledEnd!: string;
  @IsOptional() @IsIn(['AUTO', 'HOST_ONLY', 'HOST_THEN_APPROVER', 'APPROVER_ONLY']) approvalPolicy?: string;
  @IsOptional() @IsInt() @Min(1) @Max(50) noOfPersons?: number;
  @IsOptional() @IsString() @MaxLength(255) recurrenceRule?: string;
  @IsOptional() @IsString() @MaxLength(1000) notes?: string;
  @IsOptional() @IsString() @Length(1, 36) meetingRoomId?: string;
}
