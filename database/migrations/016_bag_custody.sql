-- Additive. Apply after 015, before activating the bag-aware build.
-- A bag type is an immutable packing rule for one organization and stream.
CREATE TABLE IF NOT EXISTS waste_bag_types (
  id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  client_user_id BIGINT UNSIGNED NOT NULL,
  category_id BIGINT UNSIGNED NOT NULL,
  colour VARCHAR(48) NOT NULL,
  capacity_kg DECIMAL(10,3) NOT NULL,
  supply_mode ENUM('issued','self') NOT NULL,
  issued INT UNSIGNED NOT NULL DEFAULT 0,
  damaged INT UNSIGNED NOT NULL DEFAULT 0,
  used INT UNSIGNED NOT NULL DEFAULT 0,
  reorder_at INT UNSIGNED NOT NULL DEFAULT 0,
  active TINYINT(1) NOT NULL DEFAULT 1,
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  UNIQUE KEY uq_bag_rule (client_user_id, category_id, colour, capacity_kg, supply_mode),
  FOREIGN KEY (client_user_id) REFERENCES users(id),
  FOREIGN KEY (category_id) REFERENCES waste_categories(id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS waste_bag_events (
  id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  type_id BIGINT UNSIGNED NOT NULL,
  actor_id BIGINT UNSIGNED NOT NULL,
  action ENUM('issued','damaged','packed','enabled','disabled') NOT NULL,
  quantity INT UNSIGNED NOT NULL,
  log_id BIGINT UNSIGNED NULL,
  reference_code VARCHAR(64) NOT NULL,
  reason VARCHAR(300) NULL,
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  UNIQUE KEY uq_bag_reference (type_id, reference_code),
  FOREIGN KEY (type_id) REFERENCES waste_bag_types(id),
  FOREIGN KEY (actor_id) REFERENCES users(id),
  FOREIGN KEY (log_id) REFERENCES client_daily_waste_logs(id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS waste_bags (
  id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  label_code CHAR(24) NOT NULL UNIQUE,
  type_id BIGINT UNSIGNED NOT NULL,
  log_id BIGINT UNSIGNED NOT NULL,
  pickup_id BIGINT UNSIGNED NULL,
  net_kg DECIMAL(10,3) NOT NULL,
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  INDEX idx_bag_pickup (pickup_id, log_id),
  INDEX idx_bag_log (log_id, pickup_id),
  FOREIGN KEY (type_id) REFERENCES waste_bag_types(id),
  FOREIGN KEY (log_id) REFERENCES client_daily_waste_logs(id),
  FOREIGN KEY (pickup_id) REFERENCES pickups(id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS waste_bag_stamps (
  id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  bag_id BIGINT UNSIGNED NOT NULL,
  pickup_id BIGINT UNSIGNED NULL,
  actor_id BIGINT UNSIGNED NOT NULL,
  stage ENUM('packed','requested','cancelled','assigned','collected','exception','reviewed','confirmed','disputed','facility_checked','correction_requested') NOT NULL,
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  INDEX idx_bag_history (bag_id, id),
  INDEX idx_bag_stamp_date (stage, created_at),
  FOREIGN KEY (bag_id) REFERENCES waste_bags(id),
  FOREIGN KEY (pickup_id) REFERENCES pickups(id),
  FOREIGN KEY (actor_id) REFERENCES users(id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
