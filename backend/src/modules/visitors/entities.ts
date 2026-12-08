import { Column, Entity, Index, PrimaryColumn } from 'typeorm';

@Entity('visitors')
export class Visitor {
  @PrimaryColumn('char', { length: 36 }) id!: string;
  @Index() @Column('char', { length: 36 }) tenantId!: string;
  @Index({ unique: true }) @Column('char', { length: 64 }) identityHash!: string;
  @Column('varchar', { length: 120 }) fullName!: string;
  @Column('varchar', { length: 20, nullable: true }) phone?: string;
  @Column('varchar', { length: 255, nullable: true }) email?: string;
  @Column('varchar', { length: 120, nullable: true }) company?: string;
  @Column('varchar', { length: 255, nullable: true }) photoKey?: string;
  @Column('boolean', { default: false }) isBlacklisted!: boolean;
  @Column('varchar', { length: 500, nullable: true }) blacklistReason?: string;
  @Column('datetime', { nullable: true }) blacklistUntil?: Date;
  @Column('datetime', { nullable: true }) consentAt?: Date;
  @Column('datetime', { nullable: true }) pseudonymizedAt?: Date;
}

@Entity('visits')
export class Visit {
  @PrimaryColumn('char', { length: 36 }) id!: string;
  @Column('char', { length: 36 }) tenantId!: string;
  @Index() @Column('char', { length: 36 }) branchId!: string;
  @Column('char', { length: 36 }) visitorId!: string;
  @Index() @Column('char', { length: 36 }) hostUserId!: string;
  @Column('varchar', { length: 36, nullable: true }) departmentId?: string;
  @Column('enum', { enum: ['MEETING', 'INTERVIEW', 'VENDOR_DELIVERY', 'AUDIT', 'MAINTENANCE', 'OTHER'] }) purpose!: string;
  @Column('enum', { enum: ['INVITED', 'PENDING_APPROVAL', 'APPROVED', 'REJECTED', 'CHECKED_IN', 'CHECKED_OUT', 'EXPIRED', 'CANCELLED'] }) status!: string;
  @Column('enum', { enum: ['PRE_REG', 'WALK_IN'], default: 'WALK_IN' }) source!: string;
  @Index() @Column('datetime', { precision: 6 }) scheduledStart!: Date;
  @Column('datetime', { precision: 6 }) scheduledEnd!: Date;
  @Column('datetime', { nullable: true }) checkedInAt?: Date;
  @Column('datetime', { nullable: true }) checkedOutAt?: Date;
  @Column('char', { length: 36, nullable: true }) checkedInGate?: string;
  @Column('varchar', { length: 24, nullable: true }) badgeNo?: string;
  @Column('char', { length: 36, nullable: true }) groupId?: string;
  @Column('varchar', { length: 255, nullable: true }) recurrenceRule?: string;
  @Column('smallint', { default: 1 }) noOfPersons!: number;
  @Column('enum', { enum: ['AUTO', 'HOST_ONLY', 'HOST_THEN_APPROVER', 'APPROVER_ONLY'], default: 'HOST_ONLY' }) approvalPolicy!: string;
  @Column('datetime', { nullable: true }) ndaSignedAt?: Date;
  @Column('datetime', { nullable: true }) healthDeclaredAt?: Date;
}
