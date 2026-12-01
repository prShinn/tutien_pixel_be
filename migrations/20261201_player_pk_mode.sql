-- Migration: cờ PK của nhân vật (TU_LUYEN / TAN_SAT) và mốc PvP gần nhất (giết người hoặc bị người giết).
-- Rule: từ TAN_SAT về TU_LUYEN chỉ được khi pk_last_combat_at cách hiện tại >= 15 phút (BE kiểm tra).
-- Target: MySQL 8.0+ / MariaDB (Idempotent, expand-only).
-- Rollback: ALTER TABLE players DROP COLUMN pk_last_combat_at, DROP COLUMN pk_mode;

SET @schema_name = DATABASE();
SET @has_pk_mode = (
  SELECT COUNT(*) FROM information_schema.COLUMNS
  WHERE TABLE_SCHEMA = @schema_name AND TABLE_NAME = 'players' AND COLUMN_NAME = 'pk_mode'
);
SET @sql = IF(@has_pk_mode = 0,
  "ALTER TABLE players ADD COLUMN pk_mode VARCHAR(16) NOT NULL DEFAULT 'TU_LUYEN' AFTER profession",
  'SELECT 1');
PREPARE stmt FROM @sql; EXECUTE stmt; DEALLOCATE PREPARE stmt;

SET @has_pk_at = (
  SELECT COUNT(*) FROM information_schema.COLUMNS
  WHERE TABLE_SCHEMA = @schema_name AND TABLE_NAME = 'players' AND COLUMN_NAME = 'pk_last_combat_at'
);
SET @sql = IF(@has_pk_at = 0,
  'ALTER TABLE players ADD COLUMN pk_last_combat_at DATETIME(3) NULL AFTER pk_mode',
  'SELECT 1');
PREPARE stmt FROM @sql; EXECUTE stmt; DEALLOCATE PREPARE stmt;
