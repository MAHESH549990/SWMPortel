-- Form 3 pickup request and assignment foundation. Additive; apply after 004.
CREATE TABLE pickups (
  id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  client_user_id BIGINT UNSIGNED NOT NULL,
  status VARCHAR(32) NOT NULL DEFAULT 'requested',
  desired_date DATE NULL,
  driver_user_id BIGINT UNSIGNED NULL,
  vehicle_number VARCHAR(32) NULL,
  scheduled_at DATETIME NULL,
  requested_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  assigned_at TIMESTAMP NULL,
  assigned_by BIGINT UNSIGNED NULL,
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  INDEX idx_pickups_client_status (client_user_id, status, id),
  INDEX idx_pickups_driver_status (driver_user_id, status, scheduled_at),
  CONSTRAINT fk_pickups_client FOREIGN KEY (client_user_id) REFERENCES users(id) ON DELETE RESTRICT,
  CONSTRAINT fk_pickups_driver FOREIGN KEY (driver_user_id) REFERENCES users(id) ON DELETE RESTRICT,
  CONSTRAINT fk_pickups_assigner FOREIGN KEY (assigned_by) REFERENCES users(id) ON DELETE RESTRICT
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE pickup_log_allocations (
  id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  pickup_id BIGINT UNSIGNED NOT NULL,
  daily_waste_log_id BIGINT UNSIGNED NOT NULL,
  requested_weight_kg DECIMAL(16,3) NOT NULL,
  collected_weight_kg DECIMAL(16,3) NULL,
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  UNIQUE KEY uq_pickup_source_log (pickup_id, daily_waste_log_id),
  INDEX idx_pickup_allocation_log (daily_waste_log_id),
  CONSTRAINT fk_pickup_allocation_pickup FOREIGN KEY (pickup_id) REFERENCES pickups(id) ON DELETE RESTRICT,
  CONSTRAINT fk_pickup_allocation_log FOREIGN KEY (daily_waste_log_id) REFERENCES client_daily_waste_logs(id) ON DELETE RESTRICT
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
