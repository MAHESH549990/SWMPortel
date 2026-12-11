-- Form 2 basic waste disclosure and admin-configurable taxonomy/fields.
-- Apply once to development/staging after migrations 001 and 002.
CREATE TABLE waste_categories (
  id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  category_code VARCHAR(64) NOT NULL UNIQUE,
  name VARCHAR(120) NOT NULL UNIQUE,
  description VARCHAR(500) NULL,
  enabled TINYINT(1) NOT NULL DEFAULT 1,
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  INDEX idx_waste_category_enabled (enabled, name)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

INSERT INTO waste_categories (category_code, name, description) VALUES
  ('organic_residue', 'Organic residue', 'General waste stream label; confirm the facility-specific classification.'),
  ('paper_cardboard', 'Paper and cardboard', 'General waste stream label; confirm the facility-specific classification.'),
  ('plastic', 'Plastic', 'General waste stream label; confirm the facility-specific classification.'),
  ('metal', 'Metal', 'General waste stream label; confirm the facility-specific classification.'),
  ('glass', 'Glass', 'General waste stream label; confirm the facility-specific classification.'),
  ('process_residue', 'Process residue', 'General waste stream label; confirm the facility-specific classification.'),
  ('electrical_electronic', 'Electrical and electronic', 'General waste stream label; confirm the facility-specific classification.'),
  ('other', 'Other', 'Use the organization-approved waste description.')
ON DUPLICATE KEY UPDATE category_code=category_code;

CREATE TABLE dynamic_field_definitions (
  id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  form_key VARCHAR(32) NOT NULL,
  field_key VARCHAR(64) NOT NULL,
  schema_version INT UNSIGNED NOT NULL,
  label VARCHAR(120) NOT NULL,
  field_type ENUM('text','number','date','select','textarea') NOT NULL,
  is_required TINYINT(1) NOT NULL DEFAULT 0,
  options JSON NULL,
  sort_order SMALLINT UNSIGNED NOT NULL DEFAULT 0,
  active TINYINT(1) NOT NULL DEFAULT 1,
  created_by BIGINT UNSIGNED NOT NULL,
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  archived_at DATETIME NULL,
  UNIQUE KEY uq_dynamic_field_version (form_key, field_key, schema_version),
  INDEX idx_dynamic_fields_form (form_key, active, sort_order),
  CONSTRAINT fk_dynamic_field_creator FOREIGN KEY (created_by) REFERENCES users(id) ON DELETE RESTRICT
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE client_waste_disclosures (
  id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  client_user_id BIGINT UNSIGNED NOT NULL,
  category_id BIGINT UNSIGNED NOT NULL,
  estimated_generation_kg_day DECIMAL(16,3) NULL,
  disposal_mode VARCHAR(80) NULL,
  agency_name VARCHAR(190) NULL,
  ukpcb_authorization_number VARCHAR(190) NULL,
  cpcb_authorization_number VARCHAR(190) NULL,
  authorization_document_reference VARCHAR(255) NULL,
  disposal_frequency ENUM('weekly','monthly','quarterly','half_yearly','yearly','custom_days') NULL,
  custom_interval_days SMALLINT UNSIGNED NULL,
  weight_threshold_kg DECIMAL(16,3) NULL,
  agency_selection ENUM('bid','direct','other') NULL,
  bidding_frequency VARCHAR(120) NULL,
  custom_fields JSON NULL,
  custom_fields_version INT UNSIGNED NOT NULL DEFAULT 1,
  status ENUM('draft','pending_review','approved','changes_requested','disabled') NOT NULL DEFAULT 'draft',
  version INT UNSIGNED NOT NULL DEFAULT 1,
  review_remarks VARCHAR(1000) NULL,
  reviewer_user_id BIGINT UNSIGNED NULL,
  reviewed_at DATETIME NULL,
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  UNIQUE KEY uq_client_waste_category (client_user_id, category_id),
  INDEX idx_waste_disclosure_client_status (client_user_id, status, updated_at),
  INDEX idx_waste_disclosure_category_status (category_id, status),
  CONSTRAINT fk_waste_disclosure_client FOREIGN KEY (client_user_id) REFERENCES users(id) ON DELETE RESTRICT,
  CONSTRAINT fk_waste_disclosure_category FOREIGN KEY (category_id) REFERENCES waste_categories(id) ON DELETE RESTRICT,
  CONSTRAINT fk_waste_disclosure_reviewer FOREIGN KEY (reviewer_user_id) REFERENCES users(id) ON DELETE SET NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE waste_disclosure_requests (
  id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  disclosure_id BIGINT UNSIGNED NOT NULL,
  requested_by BIGINT UNSIGNED NOT NULL,
  reviewed_by BIGINT UNSIGNED NULL,
  request_type ENUM('initial','edit') NOT NULL,
  status ENUM('pending','approved','rejected') NOT NULL DEFAULT 'pending',
  base_version INT UNSIGNED NOT NULL,
  proposed_snapshot JSON NOT NULL,
  reason VARCHAR(1000) NULL,
  review_remarks VARCHAR(1000) NULL,
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  reviewed_at DATETIME NULL,
  INDEX idx_waste_disclosure_review (status, created_at),
  INDEX idx_waste_disclosure_request_history (disclosure_id, id),
  CONSTRAINT fk_waste_request_disclosure FOREIGN KEY (disclosure_id) REFERENCES client_waste_disclosures(id) ON DELETE RESTRICT,
  CONSTRAINT fk_waste_requester FOREIGN KEY (requested_by) REFERENCES users(id) ON DELETE RESTRICT,
  CONSTRAINT fk_waste_reviewer FOREIGN KEY (reviewed_by) REFERENCES users(id) ON DELETE SET NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
