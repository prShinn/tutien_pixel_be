-- Backfill: gán nghề mặc định cho nhân vật cũ theo chỉ số cao nhất (hòa: MELEE → ARCHER → MAGE).
-- Chạy sau 20261130_player_profession.sql. Idempotent: chỉ đụng dòng profession IS NULL.
-- Khớp defaultProfessionFor trong src/data/balance.js.
-- Rollback: UPDATE players SET profession = NULL WHERE id IN (<danh sách id đã sao lưu trước khi chạy>);

UPDATE players
SET profession = CASE
  WHEN str_stat >= agi_stat AND str_stat >= ene_stat THEN 'MELEE'
  WHEN agi_stat >= ene_stat THEN 'ARCHER'
  ELSE 'MAGE'
END
WHERE profession IS NULL;
