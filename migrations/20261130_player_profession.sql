-- Migration: nghề nhân vật (MELEE / ARCHER / MAGE). NULL = nhân vật cũ chưa có nghề.
-- Target: MySQL 8.0+ / MariaDB (Idempotent, expand-only).
-- Rollback: ALTER TABLE players DROP COLUMN profession;

SET @schema_name = DATABASE();
SET @has_profession = (
  SELECT COUNT(*) FROM information_schema.COLUMNS
  WHERE TABLE_SCHEMA = @schema_name AND TABLE_NAME = 'players' AND COLUMN_NAME = 'profession'
);
SET @sql = IF(@has_profession = 0,
  'ALTER TABLE players ADD COLUMN profession VARCHAR(16) NULL AFTER linh_can',
  'SELECT 1');
PREPARE stmt FROM @sql; EXECUTE stmt; DEALLOCATE PREPARE stmt;
