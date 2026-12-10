import { OmitType } from '@nestjs/swagger';
import { Transform, Type } from 'class-transformer';
import { ArrayMaxSize, ArrayMinSize, IsArray, IsEmail, IsIn, IsString, Length, Matches, MaxLength, ValidateNested } from 'class-validator';

export const staffRoles = ['HOST', 'APPROVER', 'SECURITY', 'RECEPTION'] as const;
export const employeeRoles = [...staffRoles, 'BRANCH_ADMIN', 'SUPER_ADMIN'] as const;
const trim = ({ value }: { value: unknown }) => typeof value === 'string' ? value.trim() : value;

export class EmployeeInput {
  @Transform(trim) @IsString() @Length(2, 120) fullName!: string;
  @Transform(trim) @IsEmail() @MaxLength(255) email!: string;
  @Transform(trim) @Matches(/^[a-zA-Z0-9][a-zA-Z0-9-]{0,31}$/) employeeCode!: string;
  @Transform(trim) @IsString() @Length(1, 120) department!: string;
  @Transform(trim) @IsString() @Length(1, 36) branchId!: string;
  @IsIn(employeeRoles) role!: typeof employeeRoles[number];
}

export class CreateEmployeeInput extends EmployeeInput {
  @IsString() @Length(16, 128) password!: string;
}

class EmployeeImportRow extends OmitType(CreateEmployeeInput, ['branchId', 'role'] as const) {}

export class EmployeeImportInput {
  @Transform(trim) @IsString() @Length(1, 36) branchId!: string;
  @IsArray() @ArrayMinSize(1) @ArrayMaxSize(50) @ValidateNested({ each: true }) @Type(() => EmployeeImportRow)
  rows!: EmployeeImportRow[];
}
