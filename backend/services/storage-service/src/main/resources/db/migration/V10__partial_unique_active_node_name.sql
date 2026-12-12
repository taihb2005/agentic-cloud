ALTER TABLE fs_nodes
    DROP CONSTRAINT IF EXISTS uq_fs_nodes_parent_id_name;

CREATE UNIQUE INDEX IF NOT EXISTS uq_fs_nodes_active_parent_name
    ON fs_nodes (parent_id, name)
    WHERE parent_id IS NOT NULL
      AND deleted_at IS NULL
      AND (node_status IS NULL OR node_status <> 'DELETED');

CREATE UNIQUE INDEX IF NOT EXISTS uq_fs_nodes_active_root_name
    ON fs_nodes (user_id, name)
    WHERE parent_id IS NULL
      AND deleted_at IS NULL
      AND (node_status IS NULL OR node_status <> 'DELETED');