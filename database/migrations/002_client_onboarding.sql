-- Form 1 onboarding foundation. Inspect the target schema before applying;
-- this migration is additive and must be run once in a disposable/staging DB.
CREATE TABLE client_profiles (
  id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  client_user_id BIGINT UNSIGNED NOT NULL UNIQUE,
  company_name VARCHAR(190) NULL,
  address TEXT NULL,
  geofence_min_lat DECIMAL(10,7) NULL,
  geofence_min_lng DECIMAL(10,7) NULL,
  geofence_max_lat DECIMAL(10,7) NULL,
  geofence_max_lng DECIMAL(10,7) NULL,
  products_manufactured TEXT NULL,
  production_capacity DECIMAL(18,3) NULL,
  production_capacity_unit VARCHAR(32) NULL,
  cpcb_portal_id VARCHAR(190) NULL,
  manpower INT UNSIGNED NULL,
  other_details TEXT NULL,
  custom_fields JSON NULL,
  onboarding_status ENUM('draft','pending_review','approved','changes_requested') NOT NULL DEFAULT 'draft',
  version INT UNSIGNED NOT NULL DEFAULT 1,
  review_remarks TEXT NULL,
  reviewer_user_id BIGINT UNSIGNED NULL,
  reviewed_at DATETIME NULL,
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  INDEX idx_profile_status (onboarding_status, updated_at),
  CONSTRAINT fk_client_profile_user FOREIGN KEY (client_user_id) REFERENCES users(id) ON DELETE RESTRICT,
  CONSTRAINT fk_client_profile_reviewer FOREIGN KEY (reviewer_user_id) REFERENCES users(id) ON DELETE SET NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE client_profile_requests (
  id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  profile_id BIGINT UNSIGNED NOT NULL,
  requested_by BIGINT UNSIGNED NOT NULL,
  reviewed_by BIGINT UNSIGNED NULL,
  request_type ENUM('initial','edit') NOT NULL,
  status ENUM('pending','approved','rejected') NOT NULL DEFAULT 'pending',
  base_version INT UNSIGNED NOT NULL,
  proposed_profile JSON NOT NULL,
  reason VARCHAR(1000) NULL,
  review_remarks VARCHAR(1000) NULL,
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  reviewed_at DATETIME NULL,
  INDEX idx_profile_request_queue (status, created_at),
  INDEX idx_profile_request_user (requested_by, created_at),
  CONSTRAINT fk_profile_request_profile FOREIGN KEY (profile_id) REFERENCES client_profiles(id) ON DELETE RESTRICT,
  CONSTRAINT fk_profile_request_requester FOREIGN KEY (requested_by) REFERENCES users(id) ON DELETE RESTRICT,
  CONSTRAINT fk_profile_request_reviewer FOREIGN KEY (reviewed_by) REFERENCES users(id) ON DELETE SET NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE client_profile_contacts (
  id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  profile_id BIGINT UNSIGNED NOT NULL,
  contact_order TINYINT UNSIGNED NOT NULL,
  name VARCHAR(120) NULL,
  designation VARCHAR(120) NULL,
  mobile VARCHAR(32) NULL,
  email VARCHAR(190) NULL,
  mobile_verified_at DATETIME NULL,
  email_verified_at DATETIME NULL,
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  UNIQUE KEY uq_profile_contact_order (profile_id, contact_order),
  CONSTRAINT fk_profile_contact_profile FOREIGN KEY (profile_id) REFERENCES client_profiles(id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
