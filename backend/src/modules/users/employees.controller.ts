import { Body, Controller, Delete, Get, HttpCode, Param, Patch, Post, Query, Req } from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import type { Request } from 'express';
import type { AuthedUser } from '../../common/auth.types';
import { RequirePermissions } from '../../common/guards/permissions.guard';
import { CreateEmployeeInput, EmployeeImportInput, EmployeeInput } from './employee.dto';
import { EmployeesService } from './employees.service';

type StaffRequest = Request & { user: AuthedUser };

@ApiTags('Employees')
@ApiBearerAuth()
@Controller('employees')
@RequirePermissions('employee.manage')
export class EmployeesController {
  constructor(private readonly employees: EmployeesService) {}

  @Get()
  list(@Req() request: StaffRequest, @Query('branchId') branchId?: string, @Query('role') role?: string,
    @Query('status') status?: string, @Query('search') search?: string, @Query('page') page?: string) {
    return this.employees.list(request.user, { branchId, role, status, search, page });
  }

  @Post()
  create(@Req() request: StaffRequest, @Body() input: CreateEmployeeInput) {
    return this.employees.create(request.user, input);
  }

  @Post('bulk')
  bulk(@Req() request: StaffRequest, @Body() input: EmployeeImportInput) {
    return this.employees.bulk(request.user, input);
  }

  @Patch(':id')
  update(@Req() request: StaffRequest, @Param('id') id: string, @Body() input: EmployeeInput) {
    return this.employees.update(request.user, id, input);
  }

  @Delete(':id')
  @HttpCode(204)
  async remove(@Req() request: StaffRequest, @Param('id') id: string) {
    await this.employees.remove(request.user, id);
  }
}
