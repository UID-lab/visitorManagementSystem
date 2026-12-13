import 'reflect-metadata';
import { DataSource } from 'typeorm';
import { Init1735689600000 } from '../migrations/0001-init';
import { VisitorDivision1735689600001 } from '../migrations/0002-visitor-division';
import { VisitEntryDetails1735689600002 } from '../migrations/0003-visit-entry-details';
import { VisitBooking1735689600003 } from '../migrations/0004-visit-booking';
import { Operations1735689600004 } from '../migrations/0005-operations';
import { EmployeeDirectory1735689600005 } from '../migrations/0006-employee-directory';
import { VisitorNationality1735689600006 } from '../migrations/0007-visitor-nationality';
import { WalkInIdentity1735689600007 } from '../migrations/0008-walk-in-identity';
import { ChronologicalIndexes1735689600008 } from '../migrations/0009-chronological-indexes';
import { VisitWriteReceipts1735689600009 } from '../migrations/0010-visit-write-receipts';
import { RecoveryAndEmail1735689600010 } from '../migrations/0011-recovery-and-email';
import { TenantBranding1735689600011 } from '../migrations/0012-tenant-branding';
import { VisitCompanions1735689600012 } from '../migrations/0013-visit-companions';
import { AppConfig } from './config.service';

export default new DataSource({ ...AppConfig.typeorm, migrations: [Init1735689600000, VisitorDivision1735689600001, VisitEntryDetails1735689600002, VisitBooking1735689600003, Operations1735689600004, EmployeeDirectory1735689600005, VisitorNationality1735689600006, WalkInIdentity1735689600007, ChronologicalIndexes1735689600008, VisitWriteReceipts1735689600009, RecoveryAndEmail1735689600010, TenantBranding1735689600011, VisitCompanions1735689600012] });
