import { getCountries, type CountryCode } from 'libphonenumber-js';
import { Type, Transform } from 'class-transformer';
import { IsEmail, IsIn, IsInt, IsISO8601, IsOptional, IsString, Length, Matches, Max, MaxLength, Min, ValidateNested, IsDefined, IsArray, ArrayMaxSize } from 'class-validator';

const countries = getCountries();
const e164 = /^\+[1-9][0-9]{6,14}$/;

const trim = ({ value }: { value: unknown }) => typeof value === 'string' ? value.trim() : value;

export class VisitorInput {
  @Transform(trim) @IsString() @Length(2, 120) fullName!: string;
  @Transform(trim) @Matches(e164) phone!: string;
  @IsOptional() @IsIn(countries) nationality?: CountryCode;
  @Transform(trim) @IsEmail() @MaxLength(255) email!: string;
  @IsOptional() @Transform(trim) @IsString() @MaxLength(120) company?: string;
  @IsOptional() @Transform(trim) @IsString({ message: 'Division/Department must be text' }) @Length(1, 120, { message: 'Division/Department must be 1 to 120 characters' }) division?: string;
}

export class MeetingInput {
  @IsIn(['MEETING', 'INTERVIEW', 'VENDOR_DELIVERY', 'AUDIT', 'MAINTENANCE', 'OTHER']) category!: string;
  @Transform(trim) @IsString() @Length(2, 120) subject!: string;
  @Transform(trim) @IsString() @Length(2, 1000) agenda!: string;
  @IsOptional() @Transform(trim) @IsString() @Length(1, 120) location?: string;
}

export class GadgetInput {
  @IsOptional() @IsInt() @Min(0) @Max(49) personIndex?: number;
  @Transform(trim) @IsString() @Length(1, 120) name!: string;
  @Transform(trim) @IsString() @Length(1, 80) serialNumber!: string;
  @IsOptional() @IsString() @MaxLength(48000)
  @Matches(/^data:image\/(?:jpeg|png|webp);base64,[A-Za-z0-9+/]+={0,2}$/) picture?: string;
}

export class IdentityEvidenceInput {
  @IsString() @MaxLength(87500) @Matches(/^data:image\/jpeg;base64,[A-Za-z0-9+/]+={0,2}$/) face!: string;
  @IsString() @MaxLength(87500) @Matches(/^data:image\/jpeg;base64,[A-Za-z0-9+/]+={0,2}$/) governmentId!: string;
  @IsOptional() @IsString() @MaxLength(87500) @Matches(/^data:image\/jpeg;base64,[A-Za-z0-9+/]+={0,2}$/) gadgetPhoto?: string;
}

export class CompanionInput {
  @Transform(trim) @IsString() @Length(2, 120) fullName!: string;
  @Transform(({ value }) => value ?? 'General') @IsIn(['Pilot', 'Contractor', 'Family', 'Auditor', 'Govt Delegate', 'General']) visitorType = 'General';
  @IsOptional() @Transform(trim) @Matches(e164) phone?: string;
  @IsOptional() @IsIn(countries) nationality?: CountryCode;
  @Transform(trim) @IsEmail() @MaxLength(255) email!: string;
}

export class CreateVisitInput {
  @IsString() @Length(1, 36) branchId!: string;
  @IsOptional() @IsString() @Length(1, 36) hostUserId?: string;
  @IsDefined() @ValidateNested() @Type(() => VisitorInput) visitor!: VisitorInput;
  @IsOptional() @IsIn(['Pilot', 'Contractor', 'Family', 'Auditor', 'Govt Delegate', 'General']) visitorType?: string;
  @IsOptional() @IsArray() @ArrayMaxSize(50) @ValidateNested({ each: true }) @Type(() => IdentityEvidenceInput)
  identityEvidence?: IdentityEvidenceInput[];
  @Transform(trim) @IsString() @Length(1, 32) hostEmployeeId!: string;
  @IsDefined() @ValidateNested() @Type(() => MeetingInput) meeting!: MeetingInput;
  @IsOptional() @IsArray() @ArrayMaxSize(6) @ValidateNested({ each: true }) @Type(() => GadgetInput) gadgets?: GadgetInput[];
  @IsOptional() @IsIn(['PRE_REG', 'WALK_IN']) source?: 'PRE_REG' | 'WALK_IN';
  @IsISO8601({ strict: true }) scheduledStart!: string;
  @IsISO8601({ strict: true }) scheduledEnd!: string;
  @IsOptional() @IsString() @Length(1, 36) assignedApproverId?: string;
  @IsOptional() @IsIn(['AUTO', 'HOST_ONLY', 'HOST_THEN_APPROVER', 'APPROVER_ONLY']) approvalPolicy?: string;
  @IsOptional() @Transform(({ value }) => typeof value === 'string' ? value.trim().toUpperCase() : value)
  @Matches(/^[A-Z0-9][A-Z0-9 -]{0,23}$/) vehicleNo?: string;
  @IsOptional() @IsArray() @ArrayMaxSize(49) @ValidateNested({ each: true }) @Type(() => CompanionInput)
  companions?: CompanionInput[];
  @IsOptional() @IsInt() @Min(1) @Max(50) noOfPersons?: number;
  @IsOptional() @IsString() @MaxLength(255) recurrenceRule?: string;
  @IsOptional() @IsString() @MaxLength(1000) notes?: string;
  @IsOptional() @IsString() @Length(1, 36) meetingRoomId?: string;
}
