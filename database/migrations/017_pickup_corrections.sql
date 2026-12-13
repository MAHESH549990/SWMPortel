-- Additive archive. Only a reviewer can reopen a submitted pickup.
CREATE TABLE IF NOT EXISTS pickup_corrections (
  id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  pickup_id BIGINT UNSIGNED NOT NULL,
  requested_by BIGINT UNSIGNED NOT NULL,
  reason VARCHAR(1000) NOT NULL,
  submission_json JSON NOT NULL,
  allocations_json JSON NOT NULL,
  storage_key VARCHAR(80) NOT NULL UNIQUE,
  mime_type VARCHAR(32) NOT NULL,
  byte_size INT UNSIGNED NOT NULL,
  sha256 CHAR(64) NOT NULL,
  uploaded_at TIMESTAMP NOT NULL,
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  INDEX idx_pickup_correction (pickup_id,id),
  FOREIGN KEY (pickup_id) REFERENCES pickups(id),
  FOREIGN KEY (requested_by) REFERENCES users(id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
