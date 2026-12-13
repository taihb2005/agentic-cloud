ALTER TABLE fs_nodes
    ADD COLUMN IF NOT EXISTS multipart_upload_id VARCHAR(255),
    ADD COLUMN IF NOT EXISTS multipart_part_size BIGINT;

CREATE INDEX IF NOT EXISTS idx_fs_nodes_pending_resume
    ON fs_nodes (user_id, parent_id, name, file_hash)
    WHERE node_status = 'PENDING' AND multipart_upload_id IS NOT NULL;
