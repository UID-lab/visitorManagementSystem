import { Module } from '@nestjs/common';
import { EmployeesController } from './employees.controller';
import { WelcomeMailer } from './welcome-mailer';
import { EmployeesService } from './employees.service';

@Module({ controllers: [EmployeesController], providers: [EmployeesService, WelcomeMailer] })
export class UsersModule {}
