import { Controller, Get, HttpCode, Param, Post, Query, Req, StreamableFile } from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import type { Request } from 'express';
import { AuthedUser } from '../../common/auth.types';
import { RequirePermissions } from '../../common/guards/permissions.guard';
import { ReportsService } from './reports.service';

const PDFDocument = require('pdfkit');

type StaffRequest = Request & { user: AuthedUser };

@ApiTags('Reports')
@ApiBearerAuth()
@Controller('reports/branches/:branchId')
export class ReportsController {
  constructor(private readonly reports: ReportsService) {}

  @Get('activity')
  @RequirePermissions('report.read')
  async activity(@Req() req: StaffRequest, @Param('branchId') id: string,
    @Query('from') from: string, @Query('to') to: string, @Query('division') division?: string) {
    const branch = await this.reports.branch(id, req.user.tenantId);
    return this.reports.activity(branch, from, to, division);
  }

  @Get('activity.csv')
  @RequirePermissions('report.read')
  async csv(@Req() req: StaffRequest, @Param('branchId') id: string,
    @Query('from') from: string, @Query('to') to: string, @Query('division') division?: string) {
    const report = await this.activity(req, id, from, to, division);
    return new StreamableFile(Buffer.from(this.reports.csv(report)), {
      type: 'text/csv; charset=utf-8', disposition: 'attachment; filename="visitor-statistics.csv"',
    });
  }

  @Get('activity.pdf')
  @RequirePermissions('report.read')
  async pdf(@Req() req: StaffRequest, @Param('branchId') id: string,
    @Query('from') from: string, @Query('to') to: string, @Query('division') division?: string) {
    const report = await this.activity(req, id, from, to, division);
    const document = new PDFDocument({ margin: 48 });
    document.fontSize(20).text(`Visitor activity: ${report.branch.name}`).moveDown();
    document.fontSize(12).text(`${report.from} to ${report.to} (${report.timezone})`).moveDown();
    document.text(`Visits: ${report.total}   Check-ins: ${report.checkIns}   Checkouts: ${report.checkOuts}`).moveDown();
    document.fontSize(13).text('Division/Department').moveDown(.35);
    document.fontSize(12);
    for (const row of report.byDivision) document.text(`${row.division ?? 'Unspecified'}: ${row.total} visits, ${row.checkIns} check-ins, ${row.checkOuts} checkouts`);
    document.end();
    return new StreamableFile(document, {
      type: 'application/pdf', disposition: 'attachment; filename="visitor-statistics.pdf"',
    });
  }

  @Post('daily/send')
  @HttpCode(200)
  @RequirePermissions('report.send')
  async daily(@Req() req: StaffRequest, @Param('branchId') id: string) {
    return this.reports.sendDaily(await this.reports.branch(id, req.user.tenantId),
      req.user.roles.some(role => role.roleCode === 'SUPER_ADMIN'));
  }

  @Post('weekly/send')
  @HttpCode(200)
  @RequirePermissions('report.send')
  async weekly(@Req() req: StaffRequest, @Param('branchId') id: string) {
    return this.reports.sendWeekly(await this.reports.branch(id, req.user.tenantId),
      req.user.roles.some(role => role.roleCode === 'SUPER_ADMIN'));
  }
}
