ALTER TABLE fs_shares
    DROP COLUMN IF EXISTS is_password_protected,
    DROP COLUMN IF EXISTS password_hash;

UPDATE fs_shares
SET share_token = md5(id::text || '-' || node_id::text || '-' || clock_timestamp()::text || '-' || random()::text)
WHERE share_mode IN ('USER_GROUP', 'GROUP')
  AND status = 'ACTIVE'
  AND (share_token IS NULL OR share_token = '');
