-- Scoped live location sessions and append-only driver route points.
-- Apply after 013_mrf_quality_and_recycler_receipts.sql on an isolated staging database first.
CREATE TABLE pickup_location_tracking_sessions (
  id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  pickup_id BIGINT UNSIGNED NOT NULL,
  driver_user_id BIGINT UNSIGNED NOT NULL,
  status ENUM('active','paused','completed') NOT NULL DEFAULT 'active',
  token_hash BINARY(32) NULL,
  consented_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  started_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  last_location_at TIMESTAMP NULL,
  ended_at TIMESTAMP NULL,
  origin_geofence_status ENUM('inside','outside','no_geofence','unknown') NOT NULL DEFAULT 'unknown',
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  UNIQUE KEY uq_pickup_location_session (pickup_id),
  UNIQUE KEY uq_pickup_location_token (token_hash),
  INDEX idx_pickup_location_active (status, last_location_at, id),
  INDEX idx_pickup_location_driver (driver_user_id, status, id),
  CONSTRAINT fk_pickup_location_session_pickup FOREIGN KEY (pickup_id) REFERENCES pickups(id) ON DELETE RESTRICT,
  CONSTRAINT fk_pickup_location_session_driver FOREIGN KEY (driver_user_id) REFERENCES users(id) ON DELETE RESTRICT
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE pickup_location_points (
  id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  tracking_session_id BIGINT UNSIGNED NOT NULL,
  pickup_id BIGINT UNSIGNED NOT NULL,
  latitude DECIMAL(10,7) NOT NULL,
  longitude DECIMAL(10,7) NOT NULL,
  accuracy_m DECIMAL(8,2) NOT NULL,
  speed_mps DECIMAL(8,3) NULL,
  bearing_degrees DECIMAL(6,2) NULL,
  captured_at DATETIME NOT NULL,
  geofence_status ENUM('inside','outside','no_geofence') NOT NULL,
  received_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  INDEX idx_pickup_location_points_session (tracking_session_id, id),
  INDEX idx_pickup_location_points_pickup (pickup_id, captured_at),
  CONSTRAINT fk_pickup_location_point_session FOREIGN KEY (tracking_session_id) REFERENCES pickup_location_tracking_sessions(id) ON DELETE RESTRICT,
  CONSTRAINT fk_pickup_location_point_pickup FOREIGN KEY (pickup_id) REFERENCES pickups(id) ON DELETE RESTRICT
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
