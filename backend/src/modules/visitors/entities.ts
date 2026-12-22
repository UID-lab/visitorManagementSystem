import { Column, Entity, Index, PrimaryColumn } from 'typeorm';

@Entity('visitors')
export class Visitor {
  @PrimaryColumn('char', { length: 36 }) id!: string;
  @Index() @Column('char', { name: 'tenant_id', length: 36 }) tenantId!: string;
  @Index({ unique: true }) @Column('char', { name: 'identity_hash', length: 64 }) identityHash!: string;
  @Column('varchar', { name: 'full_name', length: 120 }) fullName!: string;
  @Column('varchar', { length: 20, nullable: true }) phone?: string;
  @Column('char', { length: 2, nullable: true }) nationality?: string;
  @Column('varchar', { length: 255, nullable: true }) email?: string;
  @Column('varchar', { length: 120, nullable: true }) company?: string;
  @Column('varchar', { length: 120, nullable: true }) division?: string;
  @Column('varchar', { name: 'photo_key', length: 255, nullable: true }) photoKey?: string;
  @Column('boolean', { name: 'is_blacklisted', default: false }) isBlacklisted!: boolean;
  @Column('varchar', { name: 'blacklist_reason', length: 500, nullable: true }) blacklistReason?: string;
  @Column('datetime', { name: 'blacklist_until', nullable: true }) blacklistUntil?: Date;
  @Column('datetime', { name: 'consent_at', nullable: true }) consentAt?: Date;
  @Column('datetime', { name: 'pseudonymized_at', nullable: true }) pseudonymizedAt?: Date;
}

@Entity('visits')
export class Visit {
  @PrimaryColumn('char', { length: 36 }) id!: string;
  @Column('char', { name: 'tenant_id', length: 36 }) tenantId!: string;
  @Index() @Column('char', { name: 'branch_id', length: 36 }) branchId!: string;
  @Column('char', { name: 'visitor_id', length: 36 }) visitorId!: string;
  @Column('json', { name: 'submitted_visitor', nullable: true }) submittedVisitor?: Record<string, string>;
  @Column('varchar', { name: 'visitor_division', length: 120, nullable: true }) visitorDivision?: string;
  @Index() @Column('char', { name: 'host_user_id', length: 36 }) hostUserId!: string;
  @Column('varchar', { name: 'department_id', length: 36, nullable: true }) departmentId?: string;
  @Column('enum', { enum: ['MEETING', 'INTERVIEW', 'VENDOR_DELIVERY', 'AUDIT', 'MAINTENANCE', 'OTHER'] }) purpose!: string;
  @Column('varchar', { name: 'visitor_type', length: 32, default: 'General' }) visitorType!: string;
  @Column('json', { name: 'meeting_details', nullable: true }) meetingDetails?: { category: string; subject?: string; agenda?: string; location?: string };
  @Column('json', { name: 'declared_gadgets', nullable: true }) declaredGadgets?: { name: string; serialNumber: string; picture?: string }[];
  @Column('enum', { enum: ['INVITED', 'PENDING_APPROVAL', 'APPROVED', 'REJECTED', 'CHECKED_IN', 'CHECKED_OUT', 'EXPIRED', 'CANCELLED'] }) status!: string;
  @Column('enum', { enum: ['PRE_REG', 'WALK_IN'], default: 'WALK_IN' }) source!: string;
  @Index() @Column('datetime', { name: 'scheduled_start', precision: 6 }) scheduledStart!: Date;
  @Column('datetime', { name: 'scheduled_end', precision: 6 }) scheduledEnd!: Date;
  @Column('datetime', { name: 'checked_in_at', nullable: true }) checkedInAt?: Date;
  @Column('datetime', { name: 'checked_out_at', nullable: true }) checkedOutAt?: Date;
  @Column('char', { name: 'checked_in_gate', length: 36, nullable: true }) checkedInGate?: string;
  @Column('varchar', { name: 'badge_no', length: 24, nullable: true }) badgeNo?: string;
  @Column('char', { name: 'group_id', length: 36, nullable: true }) groupId?: string;
  @Column('varchar', { name: 'recurrence_rule', length: 255, nullable: true }) recurrenceRule?: string;
  @Column('varchar', { name: 'vehicle_no', length: 24, nullable: true }) vehicleNo?: string;
  @Column('json', { name: 'group_companions', nullable: true }) companions?: { fullName: string; email?: string; phone?: string; nationality?: string; visitorType: string }[];
  @Column('smallint', { name: 'no_of_persons', default: 1 }) noOfPersons!: number;
  @Column('enum', { name: 'approval_policy', enum: ['AUTO', 'HOST_ONLY', 'HOST_THEN_APPROVER', 'APPROVER_ONLY'], default: 'HOST_ONLY' }) approvalPolicy!: string;
  @Column('datetime', { name: 'nda_signed_at', nullable: true }) ndaSignedAt?: Date;
  @Column('datetime', { name: 'health_declared_at', nullable: true }) healthDeclaredAt?: Date;
}

@Entity('approval_steps')
export class ApprovalStepEntity {
  @PrimaryColumn('char', { length: 36 }) id!: string;
  @Column('char', { name: 'visit_id', length: 36 }) visitId!: string;
  @Column('tinyint', { unsigned: true }) seq!: number;
  @Column('char', { name: 'approver_user_id', length: 36, nullable: true }) approverUserId?: string;
  @Column('varchar', { name: 'approver_role', length: 40, nullable: true }) approverRole?: string;
  @Column('varchar', { length: 16 }) status!: string;
  @Column('datetime', { name: 'decided_at', precision: 6, nullable: true }) decidedAt?: Date;
  @Column('char', { name: 'decided_by', length: 36, nullable: true }) decidedBy?: string;
  @Column('smallint', { name: 'escalate_after_minutes', unsigned: true, nullable: true }) escalateAfterMinutes?: number;
}
