CREATE INDEX IF NOT EXISTS idx_fs_shares_active_explicit_node
    ON fs_shares (node_id)
    WHERE status = 'ACTIVE'
      AND share_mode IN ('PUBLIC_LINK', 'PUBLIC', 'USER_GROUP', 'GROUP');
