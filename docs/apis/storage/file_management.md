# Nhóm API Tải lên & Tải xuống Tệp (Storage Service)

Tài liệu này mô tả chi tiết các RESTful API phục vụ luồng upload và download file thông qua cơ chế Presigned URL của hệ thống lưu trữ MinIO/S3, cũng như luồng **streaming nén ZIP trực tiếp (HTTP Streaming ZIP)** khi tải toàn bộ thư mục hoặc nhiều tệp/thư mục cùng lúc. Dữ liệu được đồng bộ trực tiếp từ source code các controller (`FileUploadController`, `FileDownloadController`, `FolderDownloadController`) và các DTO liên quan.

---

## 1. Cơ chế Hoạt động (Presigned URL Pattern)

### 1.1. Luồng Tải lên (Upload Flow)
1. **Client** gửi danh sách thông tin tệp cần upload (tên, kích thước, hash SHA-256) tới `POST /storage-service/files/upload-urls`.
2. **Backend**:
   - Kiểm tra Quota của User. Nếu không đủ dung lượng, trả lỗi `400 Bad Request`.
   - Kiểm tra **Deduplication** dựa trên `hash`: nếu tệp đã tồn tại trên MinIO, hệ thống tạo metadata trỏ tới object sẵn có và trả về `instant_uploaded = true` (không cần đẩy file lên MinIO nữa).
   - Nếu là tệp mới: Tạo bản ghi file node trong DB ở trạng thái `PENDING_UPLOAD` và tạo Presigned URL (HTTP `PUT`).
3. **Client** thực hiện request `PUT` trực tiếp lên Presigned URL để đẩy file lên MinIO.
4. **MinIO** phát sinh sự kiện `s3:ObjectCreated:*` đẩy vào topic Kafka; service lưu trữ lắng nghe sự kiện để kích hoạt chuyển đổi trạng thái node sang `ACTIVE` và tính toán hạn mức quota chính xác.

### 1.2. Luồng Tải xuống (Download Flow)
1. **Tải từng tệp (Presigned URL):**
   - **Client** gửi danh sách `node_id` cần tải về tới `POST /storage-service/files/download-urls`.
   - **Backend** xác thực quyền đọc (Chủ sở hữu hoặc người được chia sẻ hợp lệ, kèm `X-Share-Access-Token` nếu node có mật khẩu), sinh Presigned URL (HTTP `GET`) có thời hạn xác định (ví dụ 15 phút).
   - **Client** dùng URL này để tải dữ liệu trực tiếp từ MinIO.
2. **Tải thư mục hoặc nhiều tệp/thư mục (Streaming ZIP):**
   - **Client** gọi `GET /storage-service/nodes/folders/{id}/download` (1 thư mục) hoặc `POST /storage-service/files/download-zip` (nhiều tệp/thư mục).
   - **Backend** kiểm tra quyền, lập kế hoạch cây tệp trong giao dịch read-only ngắn rồi giải phóng kết nối DB trước khi mở stream MinIO và ghi trực tiếp vào `ZipOutputStream` qua `StreamingResponseBody` (không tạo file tạm trên đĩa hay MinIO).
   - Trường hợp lỗi trước khi stream bắt đầu, endpoint ZIP trả HTTP status thực tế (`400`, `403`, `404`, `413`, `429`, `500`) với body JSON chuẩn `ApiResponse`.

---

## 2. API Khởi tạo Phiên Tải lên (Get Upload URLs)

Yêu cầu hệ thống cấp danh sách Presigned PUT URL để client đẩy file trực tiếp lên MinIO.

- **Method & Endpoint:** `POST /storage-service/files/upload-urls` (hỗ trợ cả `/files/upload-urls`)
- **Controller:** `FileUploadController.getUploadUrls`
- **Headers bắt buộc:**
  - `X-User-Id`: UUID của người dùng (Gateway tự động gắn sau khi xác thực JWT)
- **Đầu vào (Request Body - `UploadUrlRequest`):**

```json
{
  "files": [
    {
      "parent_id": "1",
      "name": "bao-cao-q3.pdf",
      "size": 10485760,
      "mime_type": "application/pdf",
      "hash": "e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855"
    }
  ]
}
```

### Chi tiết các trường trong `UploadUrlRequest`:

| Trường | Kiểu dữ liệu | Bắt buộc | Ràng buộc / Mô tả |
|---|---|:---:|---|
| `files` | List<FileUploadItemRequest> | Có | Danh sách file cần tải lên (không được rỗng) |

### Chi tiết các trường trong từng phần tử `FileUploadItemRequest`:

| Trường | Kiểu dữ liệu | Bắt buộc | Ghi chú & Alias hỗ trợ |
|---|---|:---:|---|
| `parent_id` | String | Không | ID thư mục cha. Để `null` hoặc bỏ trống để lưu vào thư mục gốc. Alias: `parentId` |
| `name` | String | Có | Tên file hiển thị (không được để trống) |
| `size` | Long | Có | Kích thước file tính theo bytes (`>= 0`) |
| `mime_type` | String | Không | MIME type của file (ví dụ: `image/png`, `application/pdf`). Alias: `mimeType` |
| `hash` | String | Có | Mã băm SHA-256 của nội dung file (dùng cho deduplication). Alias: `file_hash`, `fileHash` |

- **Đầu ra `200 OK` (`ApiResponse<UploadUrlsResponse>`):**

```json
{
  "success": true,
  "message": "Thành công",
  "code": 200,
  "data": {
    "presigned_urls": [
      {
        "node_id": "18",
        "url": "http://localhost:9000/agentic-cloud/users/alice/87ab2e10-18f2?X-Amz-Algorithm=AWS4-HMAC-SHA256&...",
        "instant_uploaded": false,
        "expires_at": "2026-10-30T10:45:00Z"
      }
    ]
  },
  "timestamp": "2026-10-30T10:30:00Z"
}
```

### Chi tiết trường trả về `PresignedUrlResponse`:

| Trường | Kiểu dữ liệu | Mô tả |
|---|---|---|
| `node_id` | String | ID của node file vừa được tạo trong cơ sở dữ liệu |
| `url` | String | Đường dẫn Presigned PUT URL có chữ ký bảo mật |
| `instant_uploaded` | Boolean | `true` nếu file đã trùng hash và được tạo lập tức; `false` nếu cần client upload file lên MinIO |
| `expires_at` | String (ISO UTC) | Thời hạn hiệu lực của URL (định dạng `yyyy-MM-dd'T'HH:mm:ss'Z'`) |

---

## 3. API Khởi tạo Phiên Tải xuống (Get Download URLs)

Yêu cầu hệ thống cấp danh sách Presigned GET URL để tải file từ MinIO.

- **Method & Endpoint:** `POST /storage-service/files/download-urls` (hỗ trợ cả `/files/download-urls`)
- **Controller:** `FileDownloadController.getDownloadUrls`
- **Headers bắt buộc:**
  - `X-User-Id`: UUID của người dùng
- **Headers tùy chọn:**
  - `X-Share-Access-Token`: Token mở khóa mật khẩu nếu tải tệp được chia sẻ có bảo vệ mật khẩu (hỗ trợ nhiều token phân cách bằng dấu phẩy `,`)
- **Đầu vào (Request Body - `DownloadUrlRequest`):**

```json
{
  "files": [
    {
      "node_id": "18"
    }
  ]
}
```

### Chi tiết các trường trong `DownloadUrlRequest`:

| Trường | Kiểu dữ liệu | Bắt buộc | Mô tả |
|---|---|:---:|---|
| `files` | List<FileDownloadItemRequest> | Có | Danh sách file cần tải xuống (không được rỗng) |

### Chi tiết các trường trong `FileDownloadItemRequest`:

| Trường | Kiểu dữ liệu | Bắt buộc | Mô tả |
|---|---|:---:|---|
| `node_id` | String | Có | ID của node file cần tải xuống |

- **Đầu ra `200 OK` (`ApiResponse<DownloadUrlsResponse>`):**

```json
{
  "success": true,
  "message": "Thành công",
  "code": 200,
  "data": {
    "download_urls": [
      {
        "node_id": "18",
        "file_name": "bao-cao-q3.pdf",
        "url": "http://localhost:9000/agentic-cloud/users/alice/87ab2e10-18f2?X-Amz-Algorithm=AWS4-HMAC-SHA256&...",
        "expires_at": "2026-10-30T10:45:00Z",
        "mime_type": "application/pdf",
        "size_bytes": 10485760
      }
    ]
  },
  "timestamp": "2026-10-30T10:30:00Z"
}
```

### Chi tiết trường trả về `DownloadUrlItemResponse`:

| Trường | Kiểu dữ liệu | Mô tả |
|---|---|---|
| `node_id` | String | ID của node file |
| `file_name` | String | Tên file hiển thị |
| `url` | String | Đường dẫn Presigned GET URL để tải file |
| `expires_at` | String (ISO UTC) | Thời hạn hết hạn của URL (`yyyy-MM-dd'T'HH:mm:ss'Z'`) |
| `mime_type` | String | Định dạng MIME của file |
| `size_bytes` | Long | Kích thước file (bytes) |

---

## 4. API Tải xuống Thư mục & Nhiều Tệp/Thư mục dạng ZIP (Streaming ZIP)

Hỗ trợ cả chủ sở hữu (Owner) và người được chia sẻ (`USER_GROUP` — trực tiếp hoặc kế thừa từ thư mục cha). Hệ thống stream thẳng dữ liệu nhị phân `application/zip` qua HTTP chunked transfer (`StreamingResponseBody`), không lưu file `.zip` tạm trên ổ đĩa server hay MinIO.

### 4.1. Tải toàn bộ một Thư mục (`GET /storage-service/nodes/folders/{id}/download`)

- **Method & Endpoint:** `GET /storage-service/nodes/folders/{id}/download` (hỗ trợ cả `/nodes/folders/{id}/download`)
- **Controller:** `FolderDownloadController.downloadFolder`
- **Path Params:**
  - `id`: ID của thư mục cần tải xuống (`ACTIVE`, chưa bị xóa mềm)
- **Headers:**
  - `X-User-Id` *(Bắt buộc)*: UUID của người dùng
  - `X-Share-Access-Token` *(Tùy chọn)*: Token mở khóa khi thư mục (hoặc tổ tiên được chia sẻ) có mật khẩu
- **Response `200 OK` (`application/zip`):**
  - Body: Dữ liệu nhị phân ZIP stream trực tiếp
  - Response headers:
    - `Content-Disposition`: `attachment; filename="..."; filename*=UTF-8''...`
    - `X-Zip-File-Count`: Tổng số tệp được đóng gói
    - `X-Zip-Total-Bytes`: Tổng kích thước các tệp dự kiến (bytes)
    - `X-Zip-Skipped-Count`: Số node/subtree con bị bỏ qua do có mật khẩu riêng mà token hiện tại chưa mở khóa (với non-owner)

### 4.2. Tải nhiều Tệp và/hoặc Thư mục (`POST /storage-service/files/download-zip`)

Cho phép người dùng chọn nhiều tệp, nhiều thư mục, hoặc kết hợp cả hai để đóng gói thành một tệp `.zip` duy nhất. Nếu danh sách chứa cả thư mục cha và mục con bên trong, hệ thống tự động gộp về tổ tiên chung ngoài cùng để tránh trùng lặp trong tệp ZIP.

- **Method & Endpoint:** `POST /storage-service/files/download-zip` (hỗ trợ cả `/files/download-zip`)
- **Controller:** `FolderDownloadController.downloadZip`
- **Headers:**
  - `X-User-Id` *(Bắt buộc)*: UUID của người dùng
  - `X-Share-Access-Token` *(Tùy chọn)*: Một token hoặc danh sách nhiều token phân cách bằng dấu phẩy `,` cho các mục được chia sẻ có mật khẩu khác nhau
- **Đầu vào (Request Body - `DownloadZipRequest`):**

```json
{
  "node_ids": ["12", "18", "25"],
  "archive_name": "tai-lieu-du-an"
}
```

| Trường | Kiểu dữ liệu | Bắt buộc | Ràng buộc / Alias |
|---|---|:---:|---|
| `node_ids` | List<String> | Có | Không rỗng, mỗi phần tử không blank, tối đa `100` ID (`nodeIds`) |
| `archive_name` | String | Không | Tối đa `120` ký tự; hệ thống tự làm sạch và gắn hậu tố `.zip` (`archiveName`) |

### 4.3. Giới hạn & Quy tắc xử lý an toàn (Guardrails)

- **Giới hạn mặc định (`app.download.zip.*`):** Tối đa `1000` tệp và tối đa `500 MB` (`524288000` bytes) tổng dung lượng cho mỗi lượt ZIP; vượt ngưỡng trả về HTTP `413` JSON.
- **Giới hạn đồng thời:** Tối đa `10` luồng stream toàn hệ thống và `2` luồng đồng thời trên mỗi user/scope; vượt ngưỡng trả về HTTP `429 Too Many Requests` JSON.
- **Khử trùng & an toàn đường dẫn:** Làm sạch ký tự điều khiển và ngăn Zip Slip (`..`, `\`, `/`); khử trùng tên không phân biệt chữ hoa/thường (`report.pdf` -> `report (1).pdf`); giữ lại các thư mục rỗng bằng directory entry kết thúc bằng `/`.
- **Đối tượng thiếu trên MinIO:** Kiểm tra mở stream MinIO trước khi ghi ZipEntry; nếu tệp vật lý bị thiếu trên object storage, phần tải vẫn tiếp tục và đính kèm tệp `_MISSING_FILES.txt` ở gốc archive.

---

## 5. Các Mã Lỗi Thường Gặp

| HTTP Status | Trường hợp xảy ra |
|:---:|---|
| `400 Bad Request` | Thiếu thông tin bắt buộc trong request body, kích thước file âm, node ở trạng thái `PENDING`/`DELETED`, hoặc người dùng đã vượt hạn mức dung lượng (Quota exceeded) |
| `401 Unauthorized` | Thiếu hoặc sai header `X-User-Id` |
| `403 Forbidden` | Không có quyền đọc file/thư mục được yêu cầu hoặc thiếu `X-Share-Access-Token` hợp lệ đối với node bảo vệ mật khẩu |
| `404 Not Found` | Không tìm thấy node tương ứng hoặc node không khả dụng |
| `413 Payload Too Large` | Số lượng tệp (> 1000) hoặc tổng dung lượng (> 500 MB) vượt ngưỡng cho phép của một lượt tải ZIP |
| `429 Too Many Requests` | Vượt số luồng tải ZIP đồng thời cho phép (tối đa 2 luồng/user hoặc 10 luồng toàn service) |
| `500 Internal Server Error` | Lỗi kết nối tới MinIO SDK khi khởi tạo URL có chữ ký hoặc stream dữ liệu |
