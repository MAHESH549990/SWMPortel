-- Client-side confirmation closes a pickup only after an admin accepts its evidence.
-- Additive; apply after 007 to the intended development or staging database.
ALTER TABLE pickup_driver_submissions
  ADD COLUMN client_confirmation_remarks VARCHAR(1000) NULL;

ALTER TABLE pickup_driver_submissions
  ADD COLUMN client_confirmed_at TIMESTAMP NULL;
