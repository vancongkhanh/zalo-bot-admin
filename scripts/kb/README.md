# Script kho tri thức (bước B, C)

Nạp, xuất, duyệt kho `kb_items` từ Excel và đo chất lượng chọn mục. Chạy trên máy bạn, ghi thẳng vào Firestore dự án trong `.firebaserc`.
Không đụng `zaloWebhook`, `config/main`, `usage`, `conversations`, `processed_events`.

Từ bước D có thể sửa kho ngay trên trang quản trị. Hai cách dùng song song được; trang báo lỗi nếu mục vừa bị script sửa trong lúc đang mở. Nên chọn một nơi làm chính để Excel không lệch với Firestore: sửa trên trang thì `kb-export` ra Excel trước khi sửa Excel lần sau.

## Chuẩn bị (một lần)

1. Cài Google Cloud CLI: https://cloud.google.com/sdk/docs/install (bản Windows).
2. Đăng nhập Application Default Credentials (mở trình duyệt, chọn tài khoản Google sở hữu dự án Firebase):
   ```
   gcloud auth application-default login
   ```
   Tệp đăng nhập nằm trong `%APPDATA%\gcloud`, ngoài thư mục dự án. **Không tạo tệp khóa dịch vụ.**
3. Cài gói: `cd scripts/kb` rồi `npm install`.

Tệp Excel dữ liệu thật đặt trong `input/` (thư mục này không được commit).

## Lệnh (chạy trong `scripts/kb`)

| Lệnh | Việc |
|---|---|
| `node kb-import.mjs ../../input/kho.xlsx --thu` | Chạy thử: in kế hoạch (mới, cập nhật, không đổi, xung đột, từ chối, cảnh báo), **không ghi** |
| `node kb-import.mjs ../../input/kho.xlsx` | Nạp thật |
| `node kb-import.mjs ../../input/kho.xlsx --ghi-de-approved` | Cho phép ghi đè mục đang `approved` (version tăng) |
| `node kb-export.mjs ../../input/kho-xuat.xlsx` | Xuất kho ra Excel cùng cột, thêm cột chỉ đọc `so_anh` ở cuối (thêm `--ghi-de-tep` nếu tệp đã có) |
| `node kb-approve.mjs slug-1 slug-2` | Duyệt (cần có trả lời, ≥ 2 cách hỏi, có nguồn) |
| `node kb-hide.mjs slug-1` | Ẩn: bot không dùng, mục vẫn còn |
| `node kb-list.mjs [--trang-thai=approved]` | Liệt kê |
| `node check-images.mjs [n]` | Bước E, chỉ đọc: n lần trả lời có ảnh gần nhất (số ảnh gửi, lỗi, `duration_ms`) và bộ đếm tháng |
| `node eval-import-testset.mjs ../../input/kho.xlsx [--thu]` | Nạp sheet `Bo_thu` vào `eval_testset` |
| `node eval-run.mjs [--nha-cung-cap=anthropic\|gemini] [--model=haiku\|sonnet\|<mã model>] [--nguong=0.7] [--gioi-han=N]` | Chạy bộ thử qua đúng hàm chọn mục của bot (bước C). Không gửi Zalo, không ghi gì vào Firestore. Mặc định theo `ai_provider` trong `config/main`. Claude: **tốn phí API**. Gemini: cần biến môi trường `GEMINI_API_KEY`, tốn lượt miễn phí trong ngày (nghỉ 4,5 giây giữa các câu để không vượt hạn mức mỗi phút) |
| `npm test` | Kiểm thử đơn vị (không cần mạng) |

## Quy tắc nạp

- Dòng có `slug` bắt đầu bằng `vi-du` và dòng trống bị bỏ qua. Cột `do_dai_tra_loi` (công thức) và `ghi_chu` không nạp.
- Từ chối dòng: `slug` trống, sai định dạng hoặc trùng trong tệp (mọi dòng trùng); `tieu_de` hoặc `tra_loi` trống; `tra_loi` quá 1.500 ký tự; link không phải `Nhãn | https://...`; `trang_thai` khác `draft`, `approved`, `hidden`.
- `cach_hoi` dưới 2 cách hoặc `nguon` trống: cảnh báo nếu `draft`, từ chối nếu `approved`.
- Link không có nhãn: nhãn tự đặt theo nền tảng (YouTube, Facebook, Drive, Liên kết).
- Mục mới: `version` 1. Nội dung đổi: `version` tăng; chỉ đổi trạng thái thì không.
- Mục đang `approved`: không bị ghi đè hay hạ trạng thái nếu không có `--ghi-de-approved`; script báo trường khác.
- Mục có trong kho nhưng không còn trong tệp: giữ nguyên, chỉ liệt kê. Script **không bao giờ xóa** mục.
- **Ảnh (bước E):** chỉ tải lên từ trang quản trị. `kb-import` không đọc cột `so_anh` và không bao giờ ghi `images`, kể cả với `--ghi-de-approved`: nạp lại Excel không làm mất ảnh. Mục mới tạo từ Excel có `images: []`.
- `approved_by`: `kb-import` (duyệt qua Excel), `kb-approve`, hoặc email người duyệt trên trang quản trị.
- **Cẩn thận với `--ghi-de-approved`:** cột `trang_thai` trong Excel là nguồn chuẩn. Dòng để trống hoặc `draft` sẽ đưa mục đang `approved` về `draft` (bot ngừng dùng). Ghi `approved` cho các mục muốn giữ, và xem cột trạng thái ở bước `--thu` (dạng `approved → draft`) trước khi nạp thật.

Lệnh chạy được từ thư mục gốc dự án, ví dụ `node scripts/kb/kb-import.mjs input/mau-kho-tri-thuc.xlsx --thu` (đường dẫn tệp tính từ thư mục đang đứng). Đứng trong `functions` thì lệnh báo `Cannot find module`.

## Bộ thử (`Bo_thu`)

Cột `stt`, `cau_hoi_that`, `slug_dung`, `ghi_chu`. Mã tài liệu `t-01`, `t-02`… theo `stt`; nạp lại ghi đè câu cùng `stt`, không xóa câu cũ. `slug_dung` trống = bot đúng khi chuyển ca. Cảnh báo nếu `slug_dung` chưa có trong kho.

## Đo chất lượng (`eval-run`, bước C)

1. Build hàm một lần (sau mỗi lần sửa mã hàm): `cd functions` rồi `npm run build`.
2. Khóa Anthropic cho máy bạn: đăng nhập `ant auth login`, hoặc đặt biến môi trường `ANTHROPIC_API_KEY` trong cửa sổ cmd hiện tại (`set ANTHROPIC_API_KEY=...`, chỉ có hiệu lực trong cửa sổ đó). Không ghi khóa vào tệp trong dự án.
3. Chạy `node scripts/kb/eval-run.mjs --model=haiku` rồi `--model=sonnet` để so. So Gemini: `node scripts/kb/eval-run.mjs --nha-cung-cap=gemini` (đặt `$env:GEMINI_API_KEY` trong PowerShell trước, không ghi khóa vào tệp).

Ngưỡng và model mặc định lấy từ `config/main`. Kết luận: `đúng`, `SAI MỤC`, `chuyển ca đúng`, `chuyển ca thừa`, `TRẢ LỜI SAI KHI KHO KHÔNG CÓ`, `lỗi AI`. Mục mong đợi chưa `approved` được tính như kho không có.

Kết quả đo 16/11/2026 (Haiku, ngưỡng 0,7, 4 mục approved, 5 câu thử): 3 đúng, 1 sai mục, 1 chuyển ca thừa, 0 lỗi; trung vị 1,8 giây; khoảng $0,15 / 1.000 câu. Cặp `ky-so` và `cau-hinh-chu-ky` bị nhầm: AI chỉ thấy `tieu_de` và `cach_hoi`, nên cần viết hai mục này cho rõ ranh giới. Không chép nguyên câu thử vào `cach_hoi` (điểm đo sẽ đẹp giả). Chưa so với Sonnet. Chi phí tăng theo số mục vì mỗi lần hỏi gửi kèm danh sách mục.

Số token vào không đổi giữa hai lần chạy nghĩa là danh sách mục không đổi: kho trên Firestore chưa được nạp lại (nạp lại câu thử bằng `eval-import-testset` không cập nhật kho).
