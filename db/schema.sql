-- HAL VMS — MySQL 8 schema (v1)
-- Conventions: uuidv7 stored as BINARY(16) PK? -> NO: chosen CHAR(36) for operational debuggability
-- at this scale; uuidv7 keeps B-tree locality. All timestamps UTC.
-- Charset utf8mb4 / collation utf8mb4_0900_ai_ci (MySQL 8 default).

CREATE DATABASE IF NOT EXISTS hal_vms CHARACTER SET utf8mb4 COLLATE utf8mb4_0900_ai_ci;
USE hal_vms;

-- ============ TENANCY / ORG ============

CREATE TABLE tenants (
  id            CHAR(36)     NOT NULL,
  name          VARCHAR(120) NOT NULL,
  is_active     BOOLEAN      NOT NULL DEFAULT TRUE,
  created_at    DATETIME(6)  NOT NULL DEFAULT CURRENT_TIMESTAMP(6),
  PRIMARY KEY (id)
) ENGINE=InnoDB;

CREATE TABLE branches (
  id            CHAR(36)     NOT NULL,
  tenant_id     CHAR(36)     NOT NULL,
  code          VARCHAR(16)  NOT NULL,               -- e.g. BLR, HYD, KOC
  name          VARCHAR(120) NOT NULL,
  city          VARCHAR(80)  NOT NULL,
  timezone      VARCHAR(64)  NOT NULL DEFAULT 'Asia/Kolkata',
  address       VARCHAR(255) NOT NULL,
  retention_days SMALLINT UNSIGNED NOT NULL DEFAULT 365,
  emergency_mode BOOLEAN     NOT NULL DEFAULT FALSE,  -- D9
  created_at    DATETIME(6)  NOT NULL DEFAULT CURRENT_TIMESTAMP(6),
  updated_at    DATETIME(6)  NOT NULL DEFAULT CURRENT_TIMESTAMP(6) ON UPDATE CURRENT_TIMESTAMP(6),
  PRIMARY KEY (id),
  UNIQUE KEY uq_tenant_branch_code (tenant_id, code),
  KEY ix_emergency (emergency_mode),                 -- ops: find branches in emergency
  CONSTRAINT fk_branch_tenant FOREIGN KEY (tenant_id) REFERENCES tenants(id)
) ENGINE=InnoDB;

CREATE TABLE departments (
  id            CHAR(36)     NOT NULL,
  branch_id     CHAR(36)     NOT NULL,
  name          VARCHAR(120) NOT NULL,
  cost_center   VARCHAR(32)  NULL,
  PRIMARY KEY (id),
  UNIQUE KEY uq_branch_dept (branch_id, name),
  CONSTRAINT fk_dept_branch FOREIGN KEY (branch_id) REFERENCES branches(id)
) ENGINE=InnoDB;

-- Gates: physical entry points; QR scan happens at a gate
CREATE TABLE gates (
  id            CHAR(36)     NOT NULL,
  branch_id     CHAR(36)     NOT NULL,
  name          VARCHAR(60)  NOT NULL,               -- 'Main Gate', 'Gate 2'
  kind          ENUM('VEHICLE','PEDESTRIAN','BOTH') NOT NULL DEFAULT 'BOTH',
  is_active     BOOLEAN      NOT NULL DEFAULT TRUE,
  PRIMARY KEY (id),
  UNIQUE KEY uq_branch_gate (branch_id, name),
  CONSTRAINT fk_gate_branch FOREIGN KEY (branch_id) REFERENCES branches(id)
) ENGINE=InnoDB;

-- ============ IDENTITY / RBAC ============

CREATE TABLE users (
  id                 CHAR(36)     NOT NULL,
  tenant_id          CHAR(36)     NOT NULL,
  email              VARCHAR(255) NOT NULL,
  password_hash      VARCHAR(255) NULL,              -- NULL for SSO-only users
  full_name          VARCHAR(120) NOT NULL,
  phone              VARCHAR(20)  NULL,
  employee_code      VARCHAR(32)  NULL,
  department_id      CHAR(36)     NULL,
  auth_version       INT UNSIGNED NOT NULL DEFAULT 0,
  must_change_password BOOLEAN NOT NULL DEFAULT FALSE,
  is_active          BOOLEAN      NOT NULL DEFAULT TRUE,
  sso_subject        VARCHAR(255) NULL,              -- IdP unique id (SAML NameID / OIDC sub)
  mfa_enabled        BOOLEAN      NOT NULL DEFAULT FALSE,
  failed_logins      SMALLINT UNSIGNED NOT NULL DEFAULT 0,
  locked_until       DATETIME(6)  NULL,
  created_at         DATETIME(6)  NOT NULL DEFAULT CURRENT_TIMESTAMP(6),
  updated_at         DATETIME(6)  NOT NULL DEFAULT CURRENT_TIMESTAMP(6) ON UPDATE CURRENT_TIMESTAMP(6),
  PRIMARY KEY (id),
  UNIQUE KEY uq_tenant_email (tenant_id, email),
  UNIQUE KEY uq_tenant_employee_code (tenant_id, employee_code),
  CONSTRAINT fk_user_department FOREIGN KEY (department_id) REFERENCES departments(id),
  KEY ix_sso (sso_subject),
  KEY ix_users_login_email (email, is_active, id),
  KEY ix_user_tenant_created (tenant_id, created_at DESC, id DESC),
  KEY ix_active_name (is_active, full_name)
) ENGINE=InnoDB;

CREATE TABLE roles (
  id          CHAR(36)    NOT NULL,
  code        VARCHAR(40) NOT NULL,   -- SUPER_ADMIN, BRANCH_ADMIN, SECURITY, RECEPTION, HOST, APPROVER
  name        VARCHAR(80) NOT NULL,
  scope_kind  ENUM('GLOBAL','BRANCH') NOT NULL DEFAULT 'BRANCH',
  PRIMARY KEY (id),
  UNIQUE KEY uq_role_code (code)
) ENGINE=InnoDB;

CREATE TABLE permissions (
  id      CHAR(36)     NOT NULL,
  code    VARCHAR(80)  NOT NULL,     -- e.g. 'visitor.approve', 'branch.emergency.set'
  PRIMARY KEY (id),
  UNIQUE KEY uq_perm_code (code)
) ENGINE=InnoDB;

CREATE TABLE role_permissions (
  role_id       CHAR(36) NOT NULL,
  permission_id CHAR(36) NOT NULL,
  PRIMARY KEY (role_id, permission_id),
  CONSTRAINT fk_rp_role FOREIGN KEY (role_id) REFERENCES roles(id),
  CONSTRAINT fk_rp_perm FOREIGN KEY (permission_id) REFERENCES permissions(id)
) ENGINE=InnoDB;

-- A user may hold the same role in different branches; BRANCH_ADMIN@BLR != BRANCH_ADMIN@HYD
CREATE TABLE user_roles (
  id           CHAR(36) NOT NULL,
  user_id    CHAR(36) NOT NULL,
  role_id    CHAR(36) NOT NULL,
  branch_id  CHAR(36) NULL,          -- NULL only for GLOBAL-scope roles (SUPER_ADMIN)
  granted_by CHAR(36) NULL,
  granted_at DATETIME(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6),
  PRIMARY KEY (id),
  UNIQUE KEY uq_user_role_branch (user_id, role_id, branch_id),
  KEY ix_ur_branch (branch_id),     -- resolve all users with a role at a branch (escalation)
  CONSTRAINT fk_ur_user FOREIGN KEY (user_id) REFERENCES users(id),
  CONSTRAINT fk_ur_role FOREIGN KEY (role_id) REFERENCES roles(id),
  CONSTRAINT fk_ur_branch FOREIGN KEY (branch_id) REFERENCES branches(id)
) ENGINE=InnoDB;

-- ============ VISITORS & VISITS ============

-- Identity is keyed on a hash of (tenant, normalized phone OR normalized email)
-- so repeat-visitor recognition works without violating minimization (raw data in row).
CREATE TABLE visitors (
  id            CHAR(36)     NOT NULL,
  tenant_id     CHAR(36)     NOT NULL,
  nationality  CHAR(2) NULL,
  identity_hash CHAR(64)     NOT NULL,          -- SHA-256(tenant|phone|email normalized)
  full_name     VARCHAR(120) NOT NULL,
  phone         VARCHAR(20)  NULL,
  email         VARCHAR(255) NULL,
  legacy_email_missing BOOLEAN NOT NULL DEFAULT FALSE,
  company       VARCHAR(120) NULL,
  id_type       ENUM('AADHAAR','PAN','PASSPORT','DL','OTHER') NULL,
  id_last4      CHAR(4)      NULL,             -- only last 4 stored for re-ID
  photo_key     VARCHAR(255) NULL,              -- S3 key
  is_blacklisted BOOLEAN     NOT NULL DEFAULT FALSE,
  blacklist_reason VARCHAR(500) NULL,
  blacklist_until DATETIME(6) NULL,
  consent_at    DATETIME(6)  NULL,              -- DPDP consent timestamp
  consent_ip    VARCHAR(45)  NULL,
  pseudonymized_at DATETIME(6) NULL,           -- retention expiry marker
  created_at    DATETIME(6)  NOT NULL DEFAULT CURRENT_TIMESTAMP(6),
  updated_at    DATETIME(6)  NOT NULL DEFAULT CURRENT_TIMESTAMP(6) ON UPDATE CURRENT_TIMESTAMP(6),
  PRIMARY KEY (id),
  UNIQUE KEY uq_tenant_identity (tenant_id, identity_hash),  -- repeat-visitor lookup
  KEY ix_visitor_tenant_created (tenant_id, created_at DESC, id DESC),
  KEY ix_blacklist (tenant_id, is_blacklisted),
  KEY ix_name (full_name),
  CONSTRAINT chk_visitor_email_required CHECK (legacy_email_missing OR (email IS NOT NULL AND TRIM(email)<>''))
) ENGINE=InnoDB;

-- One row per planned or actual visit
CREATE TABLE visits (
  id              CHAR(36)     NOT NULL,
  tenant_id       CHAR(36)     NOT NULL,   -- denormalized for tenant-scoped queries
  branch_id       CHAR(36)     NOT NULL,
  visitor_id      CHAR(36)     NOT NULL,
  host_user_id    CHAR(36)     NOT NULL,
  department_id   CHAR(36)     NULL,
  purpose         ENUM('MEETING','INTERVIEW','VENDOR_DELIVERY','AUDIT','MAINTENANCE','OTHER') NOT NULL,
  status          ENUM('INVITED','PENDING_APPROVAL','APPROVED','REJECTED',
                       'CHECKED_IN','CHECKED_OUT','EXPIRED','CANCELLED') NOT NULL,
  source          ENUM('PRE_REG','WALK_IN') NOT NULL DEFAULT 'WALK_IN',
  scheduled_start DATETIME(6)  NOT NULL,
  scheduled_end   DATETIME(6)  NOT NULL,
  checked_in_at   DATETIME(6)  NULL,
  checked_out_at  DATETIME(6)  NULL,
  checked_in_gate CHAR(36)     NULL,
  checked_out_gate CHAR(36)    NULL,
  badge_no        VARCHAR(24)  NULL,
  group_id        CHAR(36)     NULL,       -- group/vendor visit: shared parent key
  recurrence_rule VARCHAR(255) NULL,       -- RFC 5545 RRULE for recurring visits
  meeting_room_id CHAR(36)     NULL,
  no_of_persons   SMALLINT UNSIGNED NOT NULL DEFAULT 1,
  vehicle_no      VARCHAR(24) NULL,
  group_companions JSON NULL,
  notes           VARCHAR(1000) NULL,
  approval_policy ENUM('AUTO','HOST_ONLY','HOST_THEN_APPROVER','APPROVER_ONLY') NOT NULL DEFAULT 'HOST_ONLY',
  nda_signed_at   DATETIME(6)  NULL,
  health_declared_at DATETIME(6) NULL,
  created_at       DATETIME(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6),
  updated_at       DATETIME(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6) ON UPDATE CURRENT_TIMESTAMP(6),
  PRIMARY KEY (id),
  KEY ix_branch_day_status (branch_id, status, scheduled_start),  -- gate list + dashboards
  KEY ix_branch_checkout (branch_id, checked_out_at DESC, id),
  KEY ix_branch_present (branch_id, checked_in_at, checked_out_at),-- roll-call / "inside now"
  KEY ix_host (host_user_id, scheduled_start),                    -- host's visitor list
  KEY ix_visitor (visitor_id, scheduled_start DESC),              -- visit history
  KEY ix_group (group_id),
  KEY ix_visitor_branch_created (visitor_id, tenant_id, branch_id, created_at DESC, id DESC),
  KEY ix_visit_directory (tenant_id, branch_id, created_at DESC, id DESC),
  CONSTRAINT fk_visit_branch FOREIGN KEY (branch_id) REFERENCES branches(id),
  CONSTRAINT fk_visit_visitor FOREIGN KEY (visitor_id) REFERENCES visitors(id),
  CONSTRAINT fk_visit_host FOREIGN KEY (host_user_id) REFERENCES users(id)
) ENGINE=InnoDB;

CREATE TABLE password_reset_requests (
  id CHAR(36) PRIMARY KEY,
  user_id CHAR(36) NOT NULL UNIQUE,
  status ENUM('PENDING_ADMIN_REVIEW','ISSUED','COMPLETED') NOT NULL,
  token_hash CHAR(64) NULL UNIQUE,
  expires_at DATETIME(6) NULL,
  requested_at DATETIME(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6),
  FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
) ENGINE=InnoDB;

CREATE TABLE visit_create_requests (
  request_key CHAR(64) PRIMARY KEY,
  body_hash CHAR(64) NOT NULL,
  visit_id CHAR(36) NULL,
  CONSTRAINT fk_create_request_visit FOREIGN KEY (visit_id) REFERENCES visits(id) ON DELETE CASCADE
) ENGINE=InnoDB;

CREATE TABLE visit_companions (
  visit_id CHAR(36) NOT NULL,
  person_index TINYINT UNSIGNED NOT NULL,
  full_name VARCHAR(120) NOT NULL,
  email VARCHAR(255) NULL,
  phone VARCHAR(24) NULL,
  nationality CHAR(2) NULL,
  PRIMARY KEY (visit_id, person_index),
  CONSTRAINT fk_companion_visit FOREIGN KEY (visit_id) REFERENCES visits(id) ON DELETE CASCADE
) ENGINE=InnoDB;

CREATE TABLE visit_identity_evidence (
  visit_id CHAR(36) NOT NULL,
  person_index TINYINT UNSIGNED NOT NULL,
  face MEDIUMBLOB NOT NULL,
  government_id MEDIUMBLOB NOT NULL,
  PRIMARY KEY (visit_id, person_index),
  CONSTRAINT fk_identity_visit FOREIGN KEY (visit_id) REFERENCES visits(id) ON DELETE CASCADE
) ENGINE=InnoDB;

-- Materialized presence: maintained by app code on check-in/out for O(1) roll-call
CREATE TABLE presence (
  visit_id    CHAR(36)    NOT NULL,
  branch_id   CHAR(36)    NOT NULL,
  visitor_id  CHAR(36)    NOT NULL,
  visitor_name VARCHAR(120) NOT NULL,
  host_name   VARCHAR(120) NOT NULL,
  badge_no    VARCHAR(24) NULL,
  since       DATETIME(6) NOT NULL,
  accounted_at DATETIME(6) NULL,
  PRIMARY KEY (visit_id),
  KEY ix_presence_branch (branch_id, since),  -- emergency roll-call single read
  CONSTRAINT fk_presence_visit FOREIGN KEY (visit_id) REFERENCES visits(id) ON DELETE CASCADE
) ENGINE=InnoDB;

CREATE TABLE meeting_rooms (
  id         CHAR(36)    NOT NULL,
  branch_id  CHAR(36)    NOT NULL,
  name       VARCHAR(80) NOT NULL,
  capacity   SMALLINT UNSIGNED NOT NULL DEFAULT 8,
  PRIMARY KEY (id),
  UNIQUE KEY uq_branch_room (branch_id, name),
  CONSTRAINT fk_room_branch FOREIGN KEY (branch_id) REFERENCES branches(id)
) ENGINE=InnoDB;

-- ============ APPROVAL WORKFLOW ============

-- approval_policy resolved per visit; escalation timeout defined per branch/department
CREATE TABLE approval_steps (
  id            CHAR(36)    NOT NULL,
  visit_id      CHAR(36)    NOT NULL,
  seq           TINYINT UNSIGNED NOT NULL,    -- order of execution
  approver_user_id CHAR(36) NULL,             -- resolved, or dynamic role below
  approver_role VARCHAR(40) NULL,             -- e.g. 'APPROVER' in branch
  status        ENUM('PENDING','APPROVED','REJECTED','ESCALATED','SKIPPED','EXPIRED') NOT NULL DEFAULT 'PENDING',
  decided_at    DATETIME(6) NULL,
  decided_by    CHAR(36) NULL,
  reminded_at   DATETIME(6) NULL,
  escalate_after_minutes SMALLINT UNSIGNED NULL,
  escalated_to CHAR(36)    NULL,              -- user id after escalation
  comment       VARCHAR(500) NULL,
  PRIMARY KEY (id),
  KEY ix_approval_visit_decided (visit_id, decided_at DESC, id DESC),
  KEY ix_visit_seq (visit_id, seq),
  KEY ix_pending_escalation (status, approver_role),  -- cron: find pending steps past SLA
  CONSTRAINT fk_step_visit FOREIGN KEY (visit_id) REFERENCES visits(id) ON DELETE CASCADE
) ENGINE=InnoDB;

-- Auto-approve rules, evaluated in priority order
CREATE TABLE auto_approve_rules (
  id           CHAR(36) NOT NULL,
  branch_id    CHAR(36) NOT NULL,
  priority     SMALLINT UNSIGNED NOT NULL DEFAULT 100,
  match_company VARCHAR(120) NULL,            -- exact company name or NULL=any
  match_purpose VARCHAR(40)  NULL,             -- purpose or NULL=any
  min_past_visits SMALLINT UNSIGNED NULL,     -- trusted returning visitor
  action       ENUM('AUTO_APPROVE','REQUIRE_APPROVER','AUTO_APPROVE_WITH_NDA') NOT NULL,
  is_active    BOOLEAN NOT NULL DEFAULT TRUE,
  PRIMARY KEY (id),
  KEY ix_rules_branch (branch_id, is_active, priority),
  CONSTRAINT fk_rule_branch FOREIGN KEY (branch_id) REFERENCES branches(id)
) ENGINE=InnoDB;

-- ============ SCREENING ============

-- Watchlist and blacklist entries; screening runs async on registration
CREATE TABLE watchlist (
  id            CHAR(36) NOT NULL,
  tenant_id     CHAR(36) NOT NULL,
  full_name     VARCHAR(120) NOT NULL,
  id_last4      CHAR(4)   NULL,
  phone         VARCHAR(20) NULL,
  company       VARCHAR(120) NULL,
  severity      ENUM('WATCH','BLOCK') NOT NULL,
  reason        VARCHAR(500) NOT NULL,
  added_by      CHAR(36)  NOT NULL,
  expires_at    DATETIME(6) NULL,
  created_at    DATETIME(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6),
  PRIMARY KEY (id),
  KEY ix_watch_tenant_name (tenant_id, full_name),
  KEY ix_watch_tenant_phone (tenant_id, phone)
) ENGINE=InnoDB;

CREATE TABLE screening_results (
  id           CHAR(36) NOT NULL,
  visit_id      CHAR(36) NOT NULL,
  matched_id    CHAR(36) NULL,   -- watchlist row or visitor row
  match_type    ENUM('BLACKLIST','WATCHLIST','REPEAT_VISITOR','NONE') NOT NULL,
  detail        JSON NULL,
  created_at    DATETIME(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6),
  PRIMARY KEY (id),
  KEY ix_screening_visit (visit_id),
  CONSTRAINT fk_screen_visit FOREIGN KEY (visit_id) REFERENCES visits(id) ON DELETE CASCADE
) ENGINE=InnoDB;

-- ============ DOCUMENTS ============

CREATE TABLE documents (
  id          CHAR(36) NOT NULL,
  owner_kind  ENUM('VISITOR','VISIT','ASSET','VEHICLE') NOT NULL,
  owner_id    CHAR(36) NOT NULL,
  kind        ENUM('PHOTO','ID_PROOF','NDA','HEALTH_DECL','SIGNATURE','VEHICLE_RC') NOT NULL,
  s3_key      VARCHAR(255) NOT NULL,
  sha256      CHAR(64)     NOT NULL,
  size_bytes  INT UNSIGNED NOT NULL,
  expires_at  DATETIME(6)  NOT NULL,  -- = visit retention; S3 lifecycle + cleanup job
  created_at  DATETIME(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6),
  PRIMARY KEY (id),
  KEY ix_docs_owner (owner_kind, owner_id),
  KEY ix_docs_expiry (expires_at)     -- retention sweep
) ENGINE=InnoDB;

-- ============ ASSETS / VEHICLES ============

CREATE TABLE assets (
  id          CHAR(36) NOT NULL,
  visit_id    CHAR(36) NOT NULL,
  kind        ENUM('LAPTOP','PHONE','CAMERA','TOOL','SAMPLE','OTHER') NOT NULL,
  description VARCHAR(255) NOT NULL,
  serial_no   VARCHAR(80) NULL,
  carried_in  DATETIME(6) NOT NULL,
  carried_out DATETIME(6) NULL,
  PRIMARY KEY (id),
  KEY ix_asset_visit (visit_id),
  CONSTRAINT fk_asset_visit FOREIGN KEY (visit_id) REFERENCES visits(id) ON DELETE CASCADE
) ENGINE=InnoDB;

CREATE TABLE vehicles (
  id          CHAR(36) NOT NULL,
  visit_id    CHAR(36) NOT NULL,
  plate_no    VARCHAR(16) NOT NULL,
  make_model  VARCHAR(80) NULL,
  driver_name VARCHAR(120) NULL,
  entered_at  DATETIME(6) NULL,
  exited_at   DATETIME(6) NULL,
  PRIMARY KEY (id),
  UNIQUE KEY uq_plate_visit (plate_no, visit_id),
  KEY ix_vehicle_plate (plate_no, entered_at),
  CONSTRAINT fk_vehicle_visit FOREIGN KEY (visit_id) REFERENCES visits(id) ON DELETE CASCADE
) ENGINE=InnoDB;

-- ============ OTP / NOTIFICATIONS / AUDIT ============

CREATE TABLE otp_codes (
  id          CHAR(36) NOT NULL,
  purpose     ENUM('VISITOR_VERIFY','HOST_LOGIN_MFA','WALKIN_PHONE') NOT NULL,
  target      VARCHAR(255) NOT NULL,     -- phone or email
  code_hash   CHAR(64) NOT NULL,          -- SHA-256 of code+pepper
  visit_id    CHAR(36) NULL,
  attempts    TINYINT UNSIGNED NOT NULL DEFAULT 0,
  expires_at  DATETIME(6) NOT NULL,
  consumed_at DATETIME(6) NULL,
  created_at  DATETIME(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6),
  PRIMARY KEY (id),
  KEY ix_otp_target (purpose, target, expires_at)  -- verify lookup
) ENGINE=InnoDB;

CREATE TABLE notifications (
  id          CHAR(36) NOT NULL,
  tenant_id   CHAR(36) NOT NULL,
  channel     ENUM('EMAIL','SMS','PUSH','WEBHOOK','IN_APP') NOT NULL,
  recipient   VARCHAR(255) NOT NULL,
  template    VARCHAR(80) NOT NULL,
  payload     JSON NOT NULL,
  status      ENUM('QUEUED','SENT','FAILED','DEAD') NOT NULL DEFAULT 'QUEUED',
  attempts     TINYINT UNSIGNED NOT NULL DEFAULT 0,
  next_retry_at DATETIME(6) NULL,
  provider_ref VARCHAR(255) NULL,
  visit_id    CHAR(36) NULL,
  created_at  DATETIME(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6),
  sent_at     DATETIME(6) NULL,
  PRIMARY KEY (id),
  KEY ix_notif_status_retry (status, next_retry_at),  -- worker poll
  KEY ix_notif_visit (visit_id),
  KEY ix_notif_tenant_created (tenant_id, created_at) -- notification center
) ENGINE=InnoDB;

-- Append-only audit. Audit rows reference pseudonymous entity ids; kept 7 years.
CREATE TABLE audit_log (
  id           CHAR(36) NOT NULL,
  tenant_id    CHAR(36) NOT NULL,
  branch_id    CHAR(36) NULL,
  actor_user_id CHAR(36) NULL,
  action       VARCHAR(60) NOT NULL,       -- 'visit.check_in', 'doc.read', ...
  entity_kind  VARCHAR(30) NOT NULL,
  entity_id    CHAR(36)   NOT NULL,
  before_state JSON NULL,
  after_state  JSON NULL,
  ip           VARCHAR(45) NULL,
  user_agent   VARCHAR(255) NULL,
  request_id   CHAR(36)   NULL,            -- correlates with structured logs
  created_at   DATETIME(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6),
  PRIMARY KEY (id),
  KEY ix_audit_entity_created_id (entity_kind, entity_id, created_at DESC, id DESC),
  KEY ix_audit_actor (actor_user_id, created_at),
  KEY ix_audit_branch_day (branch_id, created_at)
) ENGINE=InnoDB;

-- ============ ENTITY RELATIONSHIP DESCRIPTION ============
--
-- tenants 1─* branches 1─* departments, gates, meeting_rooms, auto_approve_rules
-- users (tenant) *─* roles via user_roles, each grant scoped to ≤1 branch
-- visitors 1─* visits *─1 users(host), *─1 branches
-- visits 1─* approval_steps (ordered), 1─* assets, 1─* vehicles, 1─* documents(via owner)
-- visits 1─1 presence (materialized while inside)
-- visitors *─1 identity_hash unique per tenant → repeat recognition
-- visits 1─* screening_results *─1 watchlist(optional)
-- otp_codes / notifications keyed to visits where applicable
-- audit_log: denormalized actor/branch/entity refs, append-only
--
-- QUERY PATTERNS → INDEX justification (summary):
--  1. Gate check-in list: latest visitors for branch+day by status → ix_branch_day_status
--  2. "Who is inside": presence by branch → PK/ix_presence_branch (single-table read)
--  3. Host dashboard: my visitors today → ix_host
--  4. Repeat recognition: identity hash lookup → uq_tenant_identity
--  5. Escalation cron: pending steps by role past SLA → ix_pending_escalation
--  6. Notification worker: next retryable batch → ix_notif_status_retry
--  7. Dashboards (replica): footfall per branch/day → covered by ix_branch_day_status scans
--  8. Retention sweeps: documents by expiry → ix_docs_expiry

CREATE TABLE daily_report_deliveries (
  scope_key VARCHAR(64) NOT NULL,
  period_end DATE NOT NULL,
  PRIMARY KEY (scope_key, period_end)
) ENGINE=InnoDB;

CREATE TABLE tenant_branding (
  tenant_id CHAR(36) PRIMARY KEY, revision CHAR(36) NOT NULL, settings JSON NOT NULL,
  updated_at DATETIME(6) NOT NULL, FOREIGN KEY (tenant_id) REFERENCES tenants(id) ON DELETE CASCADE
) ENGINE=InnoDB;
