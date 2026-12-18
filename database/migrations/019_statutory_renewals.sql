-- Form 4 applications stay attached to one approved certificate version.
-- Rejected evidence is retained. A new application receives a new attempt number.
CREATE TABLE IF NOT EXISTS statutory_renewals (
  id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  document_id BIGINT UNSIGNED NOT NULL,
  attempt INT UNSIGNED NOT NULL,
  submitted_by BIGINT UNSIGNED NOT NULL,
  submitted_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  storage_key VARCHAR(80) NOT NULL UNIQUE,
  mime_type VARCHAR(40) NOT NULL,
  byte_size INT UNSIGNED NOT NULL,
  sha256 CHAR(64) NOT NULL,
  status ENUM('pending','verified','rejected') NOT NULL DEFAULT 'pending',
  reviewer_id BIGINT UNSIGNED NULL,
  reviewed_at TIMESTAMP NULL,
  review_note VARCHAR(1000) NULL,
  pause_reminders TINYINT(1) NOT NULL DEFAULT 0,
  UNIQUE KEY uq_renewal_attempt (document_id,attempt),
  INDEX idx_renewal_review (status,submitted_at,id),
  CONSTRAINT fk_renewal_document FOREIGN KEY (document_id) REFERENCES client_statutory_documents(id) ON DELETE RESTRICT,
  CONSTRAINT fk_renewal_submitter FOREIGN KEY (submitted_by) REFERENCES users(id) ON DELETE RESTRICT,
  CONSTRAINT fk_renewal_reviewer FOREIGN KEY (reviewer_id) REFERENCES users(id) ON DELETE RESTRICT
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
