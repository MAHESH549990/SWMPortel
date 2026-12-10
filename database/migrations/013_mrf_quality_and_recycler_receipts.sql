-- MRF quality inspections and recycler receipt confirmations.
-- Apply after 012 only to a confirmed development/staging database first.
-- CREATE TABLE IF NOT EXISTS makes interrupted reruns safe when a table was
-- created successfully before the client connection was lost.

CREATE TABLE IF NOT EXISTS mrf_quality_assessments (
  id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  facility_id BIGINT UNSIGNED NOT NULL,
  source_movement_id BIGINT UNSIGNED NOT NULL,
  grade ENUM('A','B','C','nonconforming') NOT NULL,
  sampled_kg DECIMAL(16,3) NOT NULL,
  contaminated_kg DECIMAL(16,3) NOT NULL DEFAULT 0,
  moisture_percent DECIMAL(5,2) NULL,
  sample_method VARCHAR(120) NULL,
  findings VARCHAR(1000) NULL,
  assessed_by BIGINT UNSIGNED NOT NULL,
  assessed_at DATETIME NOT NULL,
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  INDEX idx_mrf_quality_facility_time (facility_id, assessed_at, id),
  INDEX idx_mrf_quality_source (source_movement_id, id),
  CONSTRAINT chk_mrf_quality_sample CHECK (sampled_kg > 0 AND contaminated_kg >= 0 AND contaminated_kg <= sampled_kg),
  CONSTRAINT chk_mrf_quality_moisture CHECK (moisture_percent IS NULL OR (moisture_percent >= 0 AND moisture_percent <= 100)),
  CONSTRAINT fk_mrf_quality_facility FOREIGN KEY (facility_id) REFERENCES mrf_facilities(id) ON DELETE RESTRICT,
  CONSTRAINT fk_mrf_quality_source FOREIGN KEY (source_movement_id) REFERENCES mrf_inventory_movements(id) ON DELETE RESTRICT,
  CONSTRAINT fk_mrf_quality_assessor FOREIGN KEY (assessed_by) REFERENCES users(id) ON DELETE RESTRICT
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS mrf_recycler_receipts (
  id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  dispatch_movement_id BIGINT UNSIGNED NOT NULL,
  recycler_name VARCHAR(190) NOT NULL,
  recycler_authorization VARCHAR(190) NULL,
  receipt_reference VARCHAR(120) NOT NULL,
  received_on DATE NOT NULL,
  dispatched_kg DECIMAL(16,3) NOT NULL,
  received_kg DECIMAL(16,3) NOT NULL,
  variance_kg DECIMAL(16,3) NOT NULL,
  variance_reason VARCHAR(1000) NULL,
  remarks VARCHAR(1000) NULL,
  recorded_by BIGINT UNSIGNED NOT NULL,
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  UNIQUE KEY uq_mrf_recycler_receipt_dispatch (dispatch_movement_id),
  UNIQUE KEY uq_mrf_recycler_receipt_reference (receipt_reference),
  INDEX idx_mrf_recycler_received (received_on, id),
  CONSTRAINT chk_mrf_recycler_weights CHECK (dispatched_kg > 0 AND received_kg >= 0),
  CONSTRAINT fk_mrf_recycler_dispatch FOREIGN KEY (dispatch_movement_id) REFERENCES mrf_inventory_movements(id) ON DELETE RESTRICT,
  CONSTRAINT fk_mrf_recycler_recorder FOREIGN KEY (recorded_by) REFERENCES users(id) ON DELETE RESTRICT
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
