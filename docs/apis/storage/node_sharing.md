# Đặc tả Thiết kế API: Chia sẻ Tệp tin & Thư mục (Node Sharing)

Tài liệu này mô tả toàn bộ thiết kế RESTful API cho tính năng **Chia sẻ Tệp tin (File) và Thư mục (Folder)** trong dịch vụ `storage-service`. Thiết kế đáp ứng các quy tắc nghiệp vụ về phân quyền (`VIEW`/`EDIT`), kế thừa quyền qua cây thư mục, chia sẻ loại trừ lẫn nhau (`PRIVATE`, `USER_GROUP`, `PUBLIC_LINK`), liên kết chia sẻ thống nhất kèm kiểm tra quyền truy cập và **loại bỏ hoàn toàn cơ chế mật khẩu chia sẻ**.

---

## 1. Nguyên tắc Cốt lõi & Quy tắc Nghiệp vụ

### 1.1. Hệ thống Quyền Tối giản: Duy nhất 2 Quyền (`VIEW` và `EDIT`)

| Quyền         | Mã quyền (`code`) | Phạm vi trên Tệp tin (File)                                                                                     | Phạm vi trên Thư mục (Folder)                                                                                                                                                     |
| ------------- | ----------------- | --------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **Xem**       | `VIEW`            | - Xem metadata của tệp.<br>- Xem nội dung tệp trực tuyến.<br>- Tải tệp về máy tính (Download).                  | - Xem metadata của thư mục.<br>- Duyệt danh sách các tệp tin và thư mục con.<br>- Tải xuống tệp đơn lẻ hoặc tải thư mục/nhiều mục dạng ZIP.                                      |
| **Chỉnh sửa** | `EDIT`            | - Toàn bộ quyền của `VIEW`.<br>- Tải lên phiên bản nội dung mới.<br>- Đổi tên / cập nhật metadata của tệp.      | - Toàn bộ quyền của `VIEW`.<br>- Tạo thư mục con mới bên trong.<br>- Tải lên (upload) tệp tin mới vào thư mục.<br>- Đổi tên, di chuyển hoặc xóa mềm các tệp/thư mục con bên trong. |

> [!IMPORTANT]
> **Giới hạn của quyền `EDIT`:**
> Người được cấp quyền `EDIT` (dù qua `USER_GROUP` hay `PUBLIC_LINK`) **KHÔNG ĐƯỢC PHÉP** thay đổi cấu hình chia sẻ, gán thêm quyền cho người khác hoặc xóa vĩnh viễn node gốc được chia sẻ. Đây là các **đặc quyền của Chủ sở hữu (Owner)**.

---

### 1.2. Cơ chế Kế thừa Quyền (Lazy Traversal & Lazy Link Creation)

1. Cấu trúc cây thư mục được quản lý bằng `materialized_path` (PostgreSQL `ltree`, ví dụ `root.1.5.12`).
2. **Không fan-out khi chia sẻ thư mục:** Khi chia sẻ thư mục `A` (`PUBLIC_LINK` hoặc `USER_GROUP`), hệ thống chỉ tạo cấu hình tại `A`. Mọi node `B` bên trong `A` tự động thừa kế chính sách từ **node tổ tiên gần nhất có cấu hình chia sẻ chủ động (`ACTIVE`)**.
3. **Lazy-tạo liên kết riêng cho node con (`share_mode = INHERITED`):**
   - Chỉ khi Chủ sở hữu mở cấu hình chia sẻ (`GET /storage-service/nodes/{B}/share`) trên node con `B` nằm trong thư mục đang chia sẻ `A`, hệ thống mới lazy-tạo bản ghi `fs_shares(node_id = B, share_mode = 'INHERITED')` với `share_token` và `shared_url` **khác hoàn toàn `A` và trỏ thẳng vào `B`**.
   - Khi mở link `/?share=<tok_B>`, `storage-service` dùng Lazy Traversal đọc chính sách (`PUBLIC_LINK`/`USER_GROUP`, quyền `VIEW`/`EDIT`, `users`, `expires_at`, `max_access_count`) từ tổ tiên gần nhất `A`, nhưng **khóa phạm vi truy cập chỉ tại `B`** (và con cháu của `B`).
4. **Quy tắc hủy & lan truyền từ thư mục cha:**
   - **Không hủy lẻ node đang thừa kế:** `DELETE /storage-service/nodes/{B}/share` trên node `B` đang ở trạng thái `INHERITED` bị từ chối (`400 Bad Request`, nêu rõ tên và ID thư mục nguồn `A`). Nếu `B` từng được ghi đè riêng (`PUBLIC_LINK` hoặc `USER_GROUP`) và vẫn nằm dưới tổ tiên `A`, thao tác hủy trên `B` sẽ **đặt lại `B` về `INHERITED`** (giữ nguyên `share_token` của `B`).
   - **Lan truyền khi sửa/hủy thư mục cha:** Khi Chủ sở hữu sửa chia sẻ ở thư mục `A`, mọi cấu hình ghi đè riêng bên dưới `A` bị reset về `INHERITED` (giữ nguyên `share_token` của con, xóa `fs_node_share_user` của con). Khi hủy hoàn toàn chia sẻ của thư mục gốc `A` về `PRIVATE`, mọi chia sẻ và lazy token bên dưới `A` đều bị thu hồi (`NONE`/`REVOKED`).
5. Thứ tự phân giải quyền khi truy cập (`GET /storage-service/nodes/{id}/access`):
   - `OWNER`: `N.user_id == caller_user_id` → toàn quyền.
   - `Direct/Inherited Share`: duyệt ngược từ `N` lên tổ tiên; dừng tại **ranh giới tổ tiên gần nhất** có cấu hình chia sẻ chủ động (`USER_GROUP` kiểm tra `fs_node_share_user`, `PUBLIC_LINK` đang `ACTIVE` cấp quyền tương ứng).
   - `Share Link Access`: truy cập thông qua `share_token` tại `/storage-service/shares/{shareToken}/**` (hỗ trợ cả explicit share và link `INHERITED`).
   - Không thỏa mãn điều kiện nào → HTTP `403 Forbidden` (hoặc `401 Unauthorized` nếu liên kết `USER_GROUP` chưa đăng nhập).

---

### 1.3. Chế độ Chia sẻ & Liên kết Thống nhất (Unified Share Link)

Tại một thời điểm, mỗi node chỉ ở **1 trong 3 chế độ (`share_mode`)**:

1. **Riêng tư (`PRIVATE`):** Chỉ Chủ sở hữu có quyền truy cập (`share_token = null`, `shared_url = null`).
2. **Nhóm người dùng (`USER_GROUP`):**
   - Gán danh sách `user_ids` với cùng 1 mức quyền (`VIEW` hoặc `EDIT`).
   - Hệ thống **vẫn sinh và duy trì `share_token` + `shared_url`** (`http://<frontend_host>:<frontend_port>/?share=<share_token>`) với `is_public = false` để chủ sở hữu có thể sao chép gửi trực tiếp cho người được gán (song song với mục "Được chia sẻ với tôi").
   - Khi bất kỳ ai mở liên kết ở chế độ `USER_GROUP`, API Gateway (`OptionalAuthFilter`) xác thực JWT tùy chọn và truyền `X-User-Id` sang `storage-service`:
     - Chưa đăng nhập (`X-User-Id == null`) → trả về `401 Unauthorized` (không rò rỉ metadata).
     - Đã đăng nhập nhưng không phải Chủ sở hữu và không nằm trong `fs_node_share_user` → trả về `403 Forbidden`.
     - Hợp lệ → cấp quyền tương ứng (`OWNER`/`EDIT`/`VIEW`).
3. **Liên kết công khai (`PUBLIC_LINK`):**
   - Bất kỳ ai có liên kết đều truy cập được ngay **không cần đăng nhập và không cần mật khẩu**, với đúng 1 mức quyền (`VIEW` hoặc `EDIT`).
   - Có thể giới hạn `expires_at` và `max_access_count`.
4. **Giữ nguyên `share_token` khi chuyển chế độ:**
   - Khi chuyển qua lại giữa `USER_GROUP` và `PUBLIC_LINK` (với `override_existing = true`), hệ thống **giữ nguyên `share_token`** của node và chỉ cập nhật chính sách kiểm tra quyền (`is_public` và `fs_node_share_user`).
   - Chỉ khi hủy toàn bộ chia sẻ (`DELETE /nodes/{id}/share` về `PRIVATE`), `share_token` và `shared_url` mới bị xóa hoàn toàn.

---

## 2. Danh mục API Tổng quan

| Phân nhóm                    | Method   | Đường dẫn Endpoint                                            | Phân quyền (Actor)             | Mô tả tóm tắt                                                                      |
| ---------------------------- | -------- | ------------------------------------------------------------- | ------------------------------ | ---------------------------------------------------------------------------------- |
| **Quản lý Chia sẻ (Owner)**  | `POST`   | `/storage-service/nodes/{id}/share`                           | Chỉ Chủ sở hữu                 | Thiết lập chia sẻ (`USER_GROUP` hoặc `PUBLIC_LINK`) kèm sinh/giữ `share_token`     |
|                              | `GET`    | `/storage-service/nodes/{id}/share`                           | Chỉ Chủ sở hữu                 | Xem chi tiết cấu hình chia sẻ hiện tại của file/folder                             |
|                              | `PUT`    | `/storage-service/nodes/{id}/share/users`                     | Chỉ Chủ sở hữu                 | Thêm/xóa user hoặc đổi mức quyền nhóm user trong mode `USER_GROUP`                 |
|                              | `DELETE` | `/storage-service/nodes/{id}/share/users/{userId}`            | Chỉ Chủ sở hữu                 | Thu hồi quyền truy cập của một user cụ thể trong nhóm                              |
|                              | `DELETE` | `/storage-service/nodes/{id}/share`                           | Chỉ Chủ sở hữu                 | Hủy toàn bộ chia sẻ, đưa node về chế độ riêng tư (`PRIVATE`)                       |
| **Dành cho User được Share** | `GET`    | `/storage-service/nodes/shared-with-me`                       | User đã đăng nhập              | Liệt kê file/folder được người khác chia sẻ với tôi (kèm `share_token`/`shared_url`) |
|                              | `GET`    | `/storage-service/nodes/{id}/access`                          | User đã đăng nhập              | Kiểm tra quyền hiệu dụng thực tế của tôi trên một node cụ thể                      |
| **Truy cập Liên kết Chia sẻ**| `GET`    | `/storage-service/shares/{shareToken}`                        | Công khai / Optional Auth      | Xem metadata của node và quyền hiệu dụng (kiểm tra `USER_GROUP` qua `X-User-Id`)   |
|                              | `GET`    | `/storage-service/shares/{shareToken}/nodes`                  | Công khai / Optional Auth      | Duyệt file/folder con trong folder được chia sẻ                                    |
|                              | `POST`   | `/storage-service/shares/{shareToken}/download`               | Công khai / Optional Auth      | Lấy Presigned URL tải file qua liên kết chia sẻ                                    |
|                              | `GET`    | `/storage-service/shares/{shareToken}/download-folder`        | Công khai / Optional Auth      | Tải xuống thư mục chia sẻ (hoặc thư mục con) dưới dạng ZIP (Streaming)             |
|                              | `POST`   | `/storage-service/shares/{shareToken}/download-zip`           | Công khai / Optional Auth      | Tải xuống nhiều tệp/thư mục trong phạm vi chia sẻ dưới dạng ZIP                    |
|                              | `POST`   | `/storage-service/shares/{shareToken}/nodes/folders`          | Quyền `EDIT` hoặc `OWNER`      | Tạo folder con trong shared folder                                                 |
|                              | `POST`   | `/storage-service/shares/{shareToken}/files/upload-urls`      | Quyền `EDIT` hoặc `OWNER`      | Xin Presigned URL upload file mới vào shared folder                                |

> *(Lưu ý: Các đường dẫn cũ `/storage-service/shares/public/{shareToken}/**` vẫn được giữ làm alias tương thích trong controller).*

---

## 3. Chi tiết Request / Response DTOs Chính

### `ConfigureShareRequest`

| Trường dữ liệu      | Kiểu        |             Bắt buộc             | Mô tả                                                                |
| ------------------- | ----------- | :------------------------------: | -------------------------------------------------------------------- |
| `share_mode`        | string      |                Có                | `"USER_GROUP"` hoặc `"PUBLIC_LINK"`                                  |
| `permission`        | string      |                Có                | `"VIEW"` hoặc `"EDIT"`                                               |
| `user_ids`          | array[UUID] | Có nếu `share_mode = USER_GROUP` | Danh sách user được cấp quyền đồng nhất (không chứa chính Owner)     |
| `expires_at`        | string ISO  |              Không               | Thời hạn hết hạn của liên kết / chia sẻ                              |
| `max_access_count`  | integer     |              Không               | Số lượt truy cập tối đa (áp dụng cho `PUBLIC_LINK`)                  |
| `override_existing` | boolean     |              Không               | Mặc định `false`. Nếu `true`, chuyển chế độ và giữ nguyên `share_token` |

### `NodeShareDetailResponse`

```json
{
  "node_id": 5,
  "node_name": "Tai-lieu-du-an-2026",
  "is_folder": true,
  "share_mode": "USER_GROUP",
  "permission": "EDIT",
  "shared_url": "http://localhost:5000/?share=a8f9c1d2e3b4a5c6d7e8f9a0b1c2d3e4",
  "share_token": "a8f9c1d2e3b4a5c6d7e8f9a0b1c2d3e4",
  "expires_at": "2026-12-31T23:59:59Z",
  "status": "ACTIVE",
  "is_inherited": false,
  "inherited_from_node_id": null,
  "inherited_from_node_name": null,
  "has_parent_share": false,
  "parent_share_node_id": null,
  "parent_share_node_name": null,
  "users": [
    {
      "user_id": "e4b2d184-2a67-4d92-8012-3f8d9c025112",
      "username": "bob_smith",
      "permission": "EDIT",
      "created_at": "2026-10-31T10:15:00Z"
    }
  ]
}
```

### `PublicShareInfoResponse` (`GET /storage-service/shares/{shareToken}`)

```json
{
  "share_token": "a8f9c1d2e3b4a5c6d7e8f9a0b1c2d3e4",
  "node_id": 5,
  "node_name": "Tai-lieu-du-an-2026",
  "is_folder": true,
  "mime_type": null,
  "size_bytes": 0,
  "share_mode": "USER_GROUP",
  "permission": "EDIT",
  "is_owner": false,
  "expires_at": "2026-12-31T23:59:59Z",
  "owner_display_name": "alice"
}
```

---

## 4. Bảng Mã Lỗi Chính

| HTTP Status | Tình huống                                                                                             |
| :---------: | ------------------------------------------------------------------------------------------------------ |
|    `400`    | Tham số không hợp lệ (`share_mode`, `permission`, tự chia sẻ cho chính mình, `parent_id` sai định dạng) |
|    `401`    | Truy cập liên kết `USER_GROUP` khi chưa đăng nhập                                                      |
|    `403`    | Không phải Chủ sở hữu; không nằm trong danh sách `USER_GROUP`; hoặc dùng quyền `VIEW` gọi thao tác `EDIT` |
|    `404`    | Không tìm thấy `share_token`, chia sẻ đã bị thu hồi (`REVOKED`), hoặc node đã bị xóa                   |
|    `409`    | Xung đột chế độ chia sẻ khi `override_existing = false`                                                |
|    `410`    | Liên kết chia sẻ đã hết hạn (`expires_at`) hoặc vượt quá `max_access_count`                            |
|    `413`    | Vượt giới hạn số lượng tệp hoặc dung lượng tối đa khi tải ZIP                                          |
|    `429`    | Vượt giới hạn số luồng tải ZIP đồng thời                                                               |
