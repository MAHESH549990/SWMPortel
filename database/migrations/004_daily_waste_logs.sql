-- Form 3 first slice: immutable measured daily waste generation records.
-- Apply once to the intended development/staging database after migrations 001-003.
CREATE TABLE client_daily_waste_logs (
  id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  client_user_id BIGINT UNSIGNED NOT NULL,
  disclosure_id BIGINT UNSIGNED NOT NULL,
  measured_on DATE NOT NULL,
  measured_weight_kg DECIMAL(16,3) NOT NULL,
  moisture_percent DECIMAL(5,2) NULL,
  notes VARCHAR(1000) NULL,
  recorded_by BIGINT UNSIGNED NOT NULL,
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  INDEX idx_daily_waste_client_day (client_user_id, measured_on, id),
  INDEX idx_daily_waste_disclosure_day (disclosure_id, measured_on),
  CONSTRAINT fk_daily_waste_client FOREIGN KEY (client_user_id) REFERENCES users(id) ON DELETE RESTRICT,
  CONSTRAINT fk_daily_waste_disclosure FOREIGN KEY (disclosure_id) REFERENCES client_waste_disclosures(id) ON DELETE RESTRICT,
  CONSTRAINT fk_daily_waste_recorder FOREIGN KEY (recorded_by) REFERENCES users(id) ON DELETE RESTRICT
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
