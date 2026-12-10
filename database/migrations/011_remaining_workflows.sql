-- Phase 7 foundations: scoped access, cross-form metadata, Form 5, durable
-- notifications/challenges and auditable MRF quality/processing operations.
-- Apply once after 001-010 to an explicitly selected development/staging DB.

ALTER TABLE users
  ADD COLUMN email_verified_at DATETIME NULL;

CREATE TABLE user_client_scopes (
  user_id BIGINT UNSIGNED NOT NULL,
  client_user_id BIGINT UNSIGNED NOT NULL,
  granted_by BIGINT UNSIGNED NOT NULL,
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (user_id, client_user_id),
  INDEX idx_user_client_scope_client (client_user_id, user_id),
  CONSTRAINT fk_user_client_scope_user FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE RESTRICT,
  CONSTRAINT fk_user_client_scope_client FOREIGN KEY (client_user_id) REFERENCES users(id) ON DELETE RESTRICT,
  CONSTRAINT fk_user_client_scope_grantor FOREIGN KEY (granted_by) REFERENCES users(id) ON DELETE RESTRICT
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE user_facility_scopes (
  user_id BIGINT UNSIGNED NOT NULL,
  facility_id BIGINT UNSIGNED NOT NULL,
  granted_by BIGINT UNSIGNED NOT NULL,
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (user_id, facility_id),
  INDEX idx_user_facility_scope_facility (facility_id, user_id),
  CONSTRAINT fk_user_facility_scope_user FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE RESTRICT,
  CONSTRAINT fk_user_facility_scope_facility FOREIGN KEY (facility_id) REFERENCES mrf_facilities(id) ON DELETE RESTRICT,
  CONSTRAINT fk_user_facility_scope_grantor FOREIGN KEY (granted_by) REFERENCES users(id) ON DELETE RESTRICT
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE user_tab_permissions (
  user_id BIGINT UNSIGNED NOT NULL,
  tab_key VARCHAR(64) NOT NULL,
  granted_by BIGINT UNSIGNED NOT NULL,
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (user_id, tab_key),
  CONSTRAINT fk_user_tab_permission_user FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE RESTRICT,
  CONSTRAINT fk_user_tab_permission_grantor FOREIGN KEY (granted_by) REFERENCES users(id) ON DELETE RESTRICT
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- TiDB validates each ALTER change against the table's schema before the
-- statement runs. Add a column before creating an index/constraint that uses it.
ALTER TABLE pickups ADD COLUMN facility_id BIGINT UNSIGNED NULL;
ALTER TABLE pickups ADD INDEX idx_pickup_facility_status (facility_id, status, id);
ALTER TABLE pickups
  ADD CONSTRAINT fk_pickup_facility FOREIGN KEY (facility_id)
  REFERENCES mrf_facilities(id) ON DELETE RESTRICT;

ALTER TABLE dynamic_field_definitions
  MODIFY COLUMN field_type ENUM('text','number','date','select','textarea','file') NOT NULL;

ALTER TABLE client_profiles
  ADD COLUMN custom_fields_version INT UNSIGNED NOT NULL DEFAULT 1;

CREATE TABLE dynamic_field_values (
  id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  form_key VARCHAR(32) NOT NULL,
  record_type VARCHAR(40) NOT NULL,
  record_id BIGINT UNSIGNED NOT NULL,
  field_key VARCHAR(64) NOT NULL,
  schema_version INT UNSIGNED NOT NULL,
  field_value JSON NULL,
  updated_by BIGINT UNSIGNED NOT NULL,
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  UNIQUE KEY uq_dynamic_value_version (form_key, record_type, record_id, field_key, schema_version),
  INDEX idx_dynamic_value_record (form_key, record_type, record_id),
  CONSTRAINT fk_dynamic_value_user FOREIGN KEY (updated_by) REFERENCES users(id) ON DELETE RESTRICT
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

ALTER TABLE client_daily_waste_logs ADD COLUMN custom_fields JSON NULL;
ALTER TABLE client_daily_waste_logs
  ADD COLUMN custom_fields_version INT UNSIGNED NOT NULL DEFAULT 1;

ALTER TABLE client_statutory_documents ADD COLUMN custom_fields JSON NULL;
ALTER TABLE client_statutory_documents
  ADD COLUMN custom_fields_version INT UNSIGNED NOT NULL DEFAULT 1;

CREATE TABLE client_documentary_evidence (
  id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  client_user_id BIGINT UNSIGNED NOT NULL,
  evidence_date DATE NOT NULL,
  category_id BIGINT UNSIGNED NOT NULL,
  quantity_kg DECIMAL(16,3) NOT NULL,
  daily_waste_log_id BIGINT UNSIGNED NULL,
  pickup_id BIGINT UNSIGNED NULL,
  mrf_movement_id BIGINT UNSIGNED NULL,
  weighbridge_slip_number VARCHAR(120) NULL,
  recycler_name VARCHAR(190) NOT NULL,
  pcb_registration VARCHAR(190) NULL,
  gst_invoice_number VARCHAR(120) NULL,
  eway_bill_number VARCHAR(120) NULL,
  custom_fields JSON NULL,
  custom_fields_version INT UNSIGNED NOT NULL DEFAULT 1,
  version INT UNSIGNED NOT NULL DEFAULT 1,
  status ENUM('draft','pending_review','approved','changes_requested') NOT NULL DEFAULT 'draft',
  review_remarks VARCHAR(1000) NULL,
  reviewer_user_id BIGINT UNSIGNED NULL,
  reviewed_at DATETIME NULL,
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  UNIQUE KEY uq_client_weighbridge_slip (client_user_id, weighbridge_slip_number),
  UNIQUE KEY uq_client_gst_invoice (client_user_id, gst_invoice_number),
  INDEX idx_form5_client_date (client_user_id, evidence_date, id),
  INDEX idx_form5_status_date (status, evidence_date, id),
  INDEX idx_form5_search_recycler (recycler_name, evidence_date),
  CONSTRAINT chk_form5_quantity CHECK (quantity_kg > 0),
  CONSTRAINT fk_form5_client FOREIGN KEY (client_user_id) REFERENCES users(id) ON DELETE RESTRICT,
  CONSTRAINT fk_form5_category FOREIGN KEY (category_id) REFERENCES waste_categories(id) ON DELETE RESTRICT,
  CONSTRAINT fk_form5_daily_log FOREIGN KEY (daily_waste_log_id) REFERENCES client_daily_waste_logs(id) ON DELETE RESTRICT,
  CONSTRAINT fk_form5_pickup FOREIGN KEY (pickup_id) REFERENCES pickups(id) ON DELETE RESTRICT,
  CONSTRAINT fk_form5_mrf_movement FOREIGN KEY (mrf_movement_id) REFERENCES mrf_inventory_movements(id) ON DELETE RESTRICT,
  CONSTRAINT fk_form5_reviewer FOREIGN KEY (reviewer_user_id) REFERENCES users(id) ON DELETE RESTRICT
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE mrf_operations (
  id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  facility_id BIGINT UNSIGNED NOT NULL,
  pickup_id BIGINT UNSIGNED NULL,
  transaction_type ENUM('receipt','rejection_pre_acceptance','rejection_post_acceptance','processing','correction','recycler_receipt') NOT NULL,
  category_id BIGINT UNSIGNED NULL,
  output_category_id BIGINT UNSIGNED NULL,
  received_kg DECIMAL(16,3) NULL,
  accepted_kg DECIMAL(16,3) NULL,
  rejected_kg DECIMAL(16,3) NULL,
  processing_input_kg DECIMAL(16,3) NULL,
  recovered_kg DECIMAL(16,3) NULL,
  loss_kg DECIMAL(16,3) NULL,
  rejection_destination ENUM('return_to_source','transfer_elsewhere','authorized_disposal') NULL,
  counterparty VARCHAR(190) NULL,
  recipient_address VARCHAR(500) NULL,
  recipient_contact VARCHAR(80) NULL,
  pcb_authorization VARCHAR(190) NULL,
  po_number VARCHAR(120) NULL,
  so_number VARCHAR(120) NULL,
  invoice_number VARCHAR(120) NULL,
  invoice_date DATE NULL,
  weighbridge_slip_number VARCHAR(120) NULL,
  eway_bill_number VARCHAR(120) NULL,
  vehicle_number VARCHAR(32) NULL,
  reason VARCHAR(1000) NULL,
  remarks VARCHAR(1000) NULL,
  corrects_operation_id BIGINT UNSIGNED NULL,
  created_by BIGINT UNSIGNED NOT NULL,
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  INDEX idx_mrf_operation_facility_date (facility_id, created_at, id),
  INDEX idx_mrf_operation_pickup (pickup_id, transaction_type),
  INDEX idx_mrf_operation_correction (corrects_operation_id),
  CONSTRAINT fk_mrf_operation_facility FOREIGN KEY (facility_id) REFERENCES mrf_facilities(id) ON DELETE RESTRICT,
  CONSTRAINT fk_mrf_operation_pickup FOREIGN KEY (pickup_id) REFERENCES pickups(id) ON DELETE RESTRICT,
  CONSTRAINT fk_mrf_operation_category FOREIGN KEY (category_id) REFERENCES waste_categories(id) ON DELETE RESTRICT,
  CONSTRAINT fk_mrf_operation_output_category FOREIGN KEY (output_category_id) REFERENCES waste_categories(id) ON DELETE RESTRICT,
  CONSTRAINT fk_mrf_operation_corrects FOREIGN KEY (corrects_operation_id) REFERENCES mrf_operations(id) ON DELETE RESTRICT,
  CONSTRAINT fk_mrf_operation_creator FOREIGN KEY (created_by) REFERENCES users(id) ON DELETE RESTRICT
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

ALTER TABLE mrf_inventory_movements MODIFY COLUMN movement_type VARCHAR(40) NOT NULL;
ALTER TABLE mrf_inventory_movements ADD COLUMN stock_effect ENUM('in','out') NULL;
ALTER TABLE mrf_inventory_movements ADD COLUMN operation_id BIGINT UNSIGNED NULL;
ALTER TABLE mrf_inventory_movements ADD INDEX idx_mrf_movement_operation (operation_id);
ALTER TABLE mrf_inventory_movements
  ADD CONSTRAINT fk_mrf_movement_operation FOREIGN KEY (operation_id)
  REFERENCES mrf_operations(id) ON DELETE RESTRICT;

UPDATE mrf_inventory_movements
SET stock_effect = CASE WHEN movement_type IN ('dispatch','adjustment_out','processing_out') THEN 'out' ELSE 'in' END
WHERE stock_effect IS NULL;

ALTER TABLE mrf_dispatch_allocations
  ADD COLUMN allocation_type ENUM('dispatch','processing','rejection') NOT NULL DEFAULT 'dispatch';

CREATE TABLE private_evidence_files (
  id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  owner_user_id BIGINT UNSIGNED NOT NULL,
  entity_type VARCHAR(48) NOT NULL,
  entity_id BIGINT UNSIGNED NOT NULL,
  storage_key VARCHAR(100) NOT NULL UNIQUE,
  original_name VARCHAR(180) NOT NULL,
  document_type VARCHAR(80) NULL,
  version INT UNSIGNED NOT NULL DEFAULT 1,
  mime_type VARCHAR(80) NOT NULL,
  byte_size INT UNSIGNED NOT NULL,
  sha256 CHAR(64) NOT NULL,
  created_by BIGINT UNSIGNED NOT NULL,
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  INDEX idx_private_file_entity (entity_type, entity_id, created_at),
  INDEX idx_private_file_owner (owner_user_id, created_at),
  INDEX idx_private_file_evidence_version (entity_type, entity_id, document_type, version),
  CONSTRAINT fk_private_file_owner FOREIGN KEY (owner_user_id) REFERENCES users(id) ON DELETE RESTRICT,
  CONSTRAINT fk_private_file_creator FOREIGN KEY (created_by) REFERENCES users(id) ON DELETE RESTRICT
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE auth_challenges (
  id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  user_id BIGINT UNSIGNED NOT NULL,
  purpose ENUM('password_reset','email_verification','pickup_confirmation') NOT NULL,
  resource_id BIGINT UNSIGNED NULL,
  token_hash CHAR(64) NOT NULL,
  attempts TINYINT UNSIGNED NOT NULL DEFAULT 0,
  expires_at DATETIME NOT NULL,
  consumed_at DATETIME NULL,
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  INDEX idx_auth_challenge_lookup (user_id, purpose, resource_id, expires_at),
  INDEX idx_auth_challenge_expiry (expires_at, consumed_at),
  CONSTRAINT fk_auth_challenge_user FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE RESTRICT
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE notifications (
  id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  user_id BIGINT UNSIGNED NOT NULL,
  event_key VARCHAR(160) NOT NULL,
  severity ENUM('info','success','warning','error') NOT NULL DEFAULT 'info',
  title VARCHAR(160) NOT NULL,
  message VARCHAR(1000) NOT NULL,
  href VARCHAR(255) NULL,
  read_at DATETIME NULL,
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  UNIQUE KEY uq_notification_user_event (user_id, event_key),
  INDEX idx_notification_inbox (user_id, read_at, created_at),
  CONSTRAINT fk_notification_user FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE RESTRICT
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE email_outbox (
  id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  event_key VARCHAR(160) NOT NULL UNIQUE,
  recipient_email VARCHAR(190) NOT NULL,
  subject VARCHAR(190) NOT NULL,
  text_body TEXT NOT NULL,
  status ENUM('queued','sending','sent','failed') NOT NULL DEFAULT 'queued',
  attempts TINYINT UNSIGNED NOT NULL DEFAULT 0,
  available_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  locked_at DATETIME NULL,
  sent_at DATETIME NULL,
  last_error VARCHAR(500) NULL,
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  INDEX idx_email_outbox_ready (status, available_at, id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE alert_rules (
  id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  rule_key VARCHAR(64) NOT NULL UNIQUE,
  rule_type ENUM('document_expiry','waste_threshold') NOT NULL,
  subject_type VARCHAR(64) NOT NULL,
  days_before SMALLINT UNSIGNED NOT NULL DEFAULT 0,
  repeat_every_days SMALLINT UNSIGNED NULL,
  enabled TINYINT(1) NOT NULL DEFAULT 0,
  created_by BIGINT UNSIGNED NOT NULL,
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  INDEX idx_alert_rule_enabled (enabled, rule_type),
  CONSTRAINT fk_alert_rule_creator FOREIGN KEY (created_by) REFERENCES users(id) ON DELETE RESTRICT
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE reminder_runs (
  id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  run_key VARCHAR(100) NOT NULL UNIQUE,
  started_by BIGINT UNSIGNED NULL,
  status ENUM('running','completed','failed') NOT NULL,
  examined_count INT UNSIGNED NOT NULL DEFAULT 0,
  notifications_created INT UNSIGNED NOT NULL DEFAULT 0,
  error_code VARCHAR(80) NULL,
  started_at DATETIME NOT NULL,
  completed_at DATETIME NULL,
  CONSTRAINT fk_reminder_run_actor FOREIGN KEY (started_by) REFERENCES users(id) ON DELETE RESTRICT
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

