import { OmitType } from '@nestjs/swagger';
import { Transform, Type } from 'class-transformer';
import { ArrayMaxSize, ArrayMinSize, IsArray, IsEmail, IsIn, IsString, Length, Matches, MaxLength, ValidateNested } from 'class-validator';

export const staffRoles = ['HOST', 'APPROVER', 'SECURITY', 'RECEPTION'] as const;
export const employeeRoles = [...staffRoles, 'BRANCH_ADMIN', 'SUPER_ADMIN'] as const;
/**
 * Employee IDs are free text (1-32 characters): letters, digits, symbols such as / \\ < > } and spaces are all fine.
 * Only invisible control/format characters are refused, because they cannot be seen or typed reliably.
 */
export const employeeCodePattern = /^[^\p{Cc}\p{Cf}]{1,32}$/u;
const trim = ({ value }: { value: unknown }) => typeof value === 'string' ? value.trim() : value;

export class EmployeeInput {
  @Transform(trim) @IsString() @Length(2, 120) fullName!: string;
  @Transform(trim) @IsEmail() @MaxLength(255) email!: string;
  @Transform(trim) @Matches(employeeCodePattern, { message: 'employeeCode must be 1-32 visible characters' }) employeeCode!: string;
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
