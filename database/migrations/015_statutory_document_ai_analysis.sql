-- Store explicit administrator-requested AI document advisories separately from human review decisions.
-- Apply after 014_driver_live_location.sql on an isolated staging database first.
CREATE TABLE statutory_document_ai_analyses (
  id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  document_id BIGINT UNSIGNED NOT NULL,
  provider VARCHAR(32) NOT NULL,
  model VARCHAR(120) NOT NULL,
  status ENUM('completed','failed') NOT NULL,
  result_json JSON NULL,
  failure_code VARCHAR(80) NULL,
  created_by BIGINT UNSIGNED NOT NULL,
  request_id CHAR(36) NOT NULL,
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  INDEX idx_statutory_ai_document_latest (document_id, id),
  INDEX idx_statutory_ai_creator_time (created_by, created_at),
  CONSTRAINT fk_statutory_ai_document FOREIGN KEY (document_id) REFERENCES client_statutory_documents(id) ON DELETE RESTRICT,
  CONSTRAINT fk_statutory_ai_creator FOREIGN KEY (created_by) REFERENCES users(id) ON DELETE RESTRICT
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
