```mermaid
erDiagram
    FS_USERS {
        uuid id PK
        varchar(100) storage_prefix UK
        varchar(100) storage_bucket_name
        bigint storage_max_quota_bytes
        bigint storage_current_quota_bytes
        timestamp created_at
        timestamp deleted_at
    }

    FS_NODES {
        bigint id PK
        uuid user_id FK
        bigint parent_id FK
        ltree path "Materialized path for fast tree queries"
        varchar(255) name
        boolean is_folder
        varchar(20) node_status "PENDING, ACTIVE, DELETED, TEMPORARY"
        varchar(500) s3_object_key "Nullable if is_folder = true"
        varchar(120) mime_type
        bigint size_bytes
        varchar(100) etag
        varchar(128) file_hash
        boolean is_starred
        timestamp created_at
        timestamp updated_at
        timestamp deleted_at "Soft delete timestamp"
    }

    FS_NODE_PERMISSION {
        bigint id PK
        varchar(20) code UK "VIEW, EDIT"
        varchar(255) description
    }

    FS_SHARES {
        uuid id PK
        bigint node_id FK
        uuid created_by FK
        varchar(20) share_mode "NONE, USER_GROUP, PUBLIC_LINK, INHERITED"
        bigint permission_id FK
        varchar(64) share_token UK "Unified token for PUBLIC_LINK, USER_GROUP, or lazy INHERITED child link"
        boolean is_public "true for PUBLIC_LINK, false for USER_GROUP and INHERITED"
        varchar(500) shared_url
        timestamp expires_at
        integer max_access_count
        integer access_count
        varchar(20) status "NONE, ACTIVE, EXPIRED, REVOKED"
        timestamp created_at
        timestamp updated_at
    }

    FS_NODE_SHARE_USER {
        uuid id PK
        bigint node_id FK
        uuid user_id FK
        bigint permission_id FK
        uuid granted_by FK
        timestamp created_at
        timestamp updated_at
    }

    FS_USERS ||--o{ FS_NODES : "owns"
    FS_NODES ||--o{ FS_NODES : "contains (parent_id)"
    FS_NODES ||--o| FS_SHARES : "shared via link/config"
    FS_NODES ||--o{ FS_NODE_SHARE_USER : "shared with specific users"
    FS_NODE_PERMISSION ||--o{ FS_SHARES : "defines share access level"
    FS_NODE_PERMISSION ||--o{ FS_NODE_SHARE_USER : "defines user access level"
    FS_USERS ||--o{ FS_NODE_SHARE_USER : "receives access"
```

### Partial Index bổ sung (Lazy Traversal)
- `V8__add_active_explicit_share_index.sql`: tạo `idx_fs_shares_active_explicit_node` trên `fs_shares (node_id)` với điều kiện `WHERE status = 'ACTIVE' AND share_mode IN ('PUBLIC_LINK', 'PUBLIC', 'USER_GROUP', 'GROUP')` nhằm tăng tốc truy vấn tìm tổ tiên gần nhất cùng `idx_fs_nodes_path_gist`.
