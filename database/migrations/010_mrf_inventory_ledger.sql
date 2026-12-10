-- Phase 5: MRF facilities, append-only inventory movements and source allocations.
-- Apply after migrations 001-009 to the same database used by the application.
CREATE TABLE mrf_facilities (
  id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  facility_name VARCHAR(190) NOT NULL,
  address VARCHAR(500) NULL,
  status ENUM('active','disabled') NOT NULL DEFAULT 'active',
  created_by BIGINT UNSIGNED NOT NULL,
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  UNIQUE KEY uq_mrf_facility_name (facility_name),
  INDEX idx_mrf_facility_status (status, facility_name),
  CONSTRAINT fk_mrf_facility_creator FOREIGN KEY (created_by) REFERENCES users(id) ON DELETE RESTRICT
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE mrf_inventory_movements (
  id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  facility_id BIGINT UNSIGNED NOT NULL,
  category_id BIGINT UNSIGNED NOT NULL,
  movement_type ENUM('receipt','dispatch','adjustment_in','adjustment_out','processing_in','processing_out') NOT NULL,
  quantity_kg DECIMAL(16,3) NOT NULL,
  pickup_id BIGINT UNSIGNED NULL,
  counterparty VARCHAR(190) NULL,
  reference_number VARCHAR(100) NULL,
  remarks VARCHAR(1000) NULL,
  created_by BIGINT UNSIGNED NOT NULL,
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  INDEX idx_mrf_movement_stock (facility_id, category_id, id),
  INDEX idx_mrf_movement_pickup (pickup_id, movement_type),
  CONSTRAINT fk_mrf_movement_facility FOREIGN KEY (facility_id) REFERENCES mrf_facilities(id) ON DELETE RESTRICT,
  CONSTRAINT fk_mrf_movement_category FOREIGN KEY (category_id) REFERENCES waste_categories(id) ON DELETE RESTRICT,
  CONSTRAINT fk_mrf_movement_pickup FOREIGN KEY (pickup_id) REFERENCES pickups(id) ON DELETE RESTRICT,
  CONSTRAINT fk_mrf_movement_creator FOREIGN KEY (created_by) REFERENCES users(id) ON DELETE RESTRICT,
  CONSTRAINT chk_mrf_movement_quantity CHECK (quantity_kg > 0)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE mrf_dispatch_allocations (
  id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  dispatch_movement_id BIGINT UNSIGNED NOT NULL,
  receipt_movement_id BIGINT UNSIGNED NOT NULL,
  quantity_kg DECIMAL(16,3) NOT NULL,
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  UNIQUE KEY uq_mrf_dispatch_receipt (dispatch_movement_id, receipt_movement_id),
  INDEX idx_mrf_allocation_receipt (receipt_movement_id),
  CONSTRAINT fk_mrf_allocation_dispatch FOREIGN KEY (dispatch_movement_id) REFERENCES mrf_inventory_movements(id) ON DELETE RESTRICT,
  CONSTRAINT fk_mrf_allocation_receipt FOREIGN KEY (receipt_movement_id) REFERENCES mrf_inventory_movements(id) ON DELETE RESTRICT,
  CONSTRAINT chk_mrf_allocation_quantity CHECK (quantity_kg > 0)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
