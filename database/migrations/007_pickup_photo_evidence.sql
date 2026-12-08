-- Store private photo metadata; binary objects stay outside the public web root.
CREATE TABLE pickup_photos (
  id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  pickup_id BIGINT UNSIGNED NOT NULL UNIQUE,
  driver_user_id BIGINT UNSIGNED NOT NULL,
  storage_key VARCHAR(80) NOT NULL UNIQUE,
  mime_type VARCHAR(32) NOT NULL,
  byte_size INT UNSIGNED NOT NULL,
  sha256 CHAR(64) NOT NULL,
  uploaded_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  INDEX idx_pickup_photo_driver (driver_user_id, uploaded_at),
  CONSTRAINT fk_pickup_photo_pickup FOREIGN KEY (pickup_id) REFERENCES pickups(id) ON DELETE RESTRICT,
  CONSTRAINT fk_pickup_photo_driver FOREIGN KEY (driver_user_id) REFERENCES users(id) ON DELETE RESTRICT
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
