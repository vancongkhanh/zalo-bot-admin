# Bot TTHC Đảng

Bot Zalo trả lời câu hỏi hướng dẫn sử dụng trong nhóm Zalo. Người dùng nhắn `@Bot TTHC Đảng <câu hỏi>`. AI (Claude Haiku 5.5) **chỉ chọn** mục phù hợp trong kho tri thức đã duyệt, rồi bot gửi **nguyên văn** nội dung mục đó. Câu không trả lời được thì bot gửi tin chuyển ca, và câu đó hiện trên trang quản trị để bạn bổ sung đáp án.

- Dự án Firebase: `zalo-bot-tthc-dang` (Cloud Functions thế hệ 2, Node.js 24, vùng `asia-southeast1`)
- Webhook: `https://asia-southeast1-zalo-bot-tthc-dang.cloudfunctions.net/zaloWebhook`
- Trang quản trị: `https://vancongkhanh.github.io/zalo-bot-admin/` (kho GitHub riêng `zalo-bot-admin`)
- Báo cáo chi tiết từng bước: [báo cáo/](báo%20cáo/), spec: [spec/](spec/), kế hoạch tổng: [zalo-bot-ke-hoach-thuc-hien.md](zalo-bot-ke-hoach-thuc-hien.md)

## Trạng thái (cập nhật 12/12/2026)

Nhánh đang làm: `bot-hieu-la` (tách từ `main` sau commit `f3eedc7`, 26/11/2026).

| Bước | Nội dung | Commit | Trạng thái |
|---|---|---|---|
| Giai đoạn 1 | Webhook: xác thực, chống trùng, nhóm được phép, nhật ký, bộ đếm | `344e688` | Đã triển khai, qua cổng duyệt |
| B | Script nạp/xuất/duyệt kho từ Excel (`scripts/kb`) | `079dae8` | Xong, đạt B1-B6 |
| C | AI chọn mục, trả lời nguyên văn, chuyển ca, `unanswered`, thống kê | `faf5f8e` | Đã triển khai 16/11 16:21, `ai_enabled` đang bật; C2, C3, C8 đạt khi chạy thật |
| D | Trang quản trị + quy tắc Firestore | `435e60b` | Quy tắc đã triển khai; trang trên GitHub Pages |
| E | Ảnh trong câu trả lời (Firebase Storage, `sendPhoto`) | `773ea60`, `4b27bce` | Đã triển khai 16/11/2026 (Storage `US-CENTRAL1`). Xem [spec/spec-buoc-E-anh.md](spec/spec-buoc-E-anh.md) |
| F | AI đọc ảnh người dùng gửi (có @bot trong chú thích) | `76b1d4c` | Đã triển khai 17/11/2026; `image_ai_enabled` mặc định tắt. [spec/spec-buoc-F-doc-anh.md](spec/spec-buoc-F-doc-anh.md) |
| G, G2 | Tab Lịch sử (ẩn thông tin cá nhân, `pii_views`), xem ảnh gốc qua `photo_url`; tỷ giá VND, gợi ý cách hỏi bằng AI | `76b1d4c` | Đã triển khai 17/11/2026 (`zalowebhook-00010-wuv`). [spec/spec-buoc-G-lich-su.md](spec/spec-buoc-G-lich-su.md), [spec/spec-buoc-G2-xem-anh-goc.md](spec/spec-buoc-G2-xem-anh-goc.md) |
| OA-0, OA-0b | Webhook Zalo OA tối thiểu `zaloOaWebhook` (chỉ ghi log) + tệp xác thực URL | `f8ef94c`, `43779e6`, `d6b5850` | OA-0 đã chạy thật 25/11/2026: chữ ký xác nhận là V2 với `ZALO_OA_SECRET_KEY` (khóa app không ký). Chưa làm OA-1 (trả lời qua OA) |
| Trả lời người hỏi | Admin gửi đáp án vào đúng nhóm người đã hỏi (`sendReplyToAskers`, `skipAsks`, `asks`) | `1b31ff2` | Mã và kiểm thử xong 25/11/2026; điều kiện tiên quyết (bot gửi tin vào nhóm khi không ai @bot) đạt 25/11. [docs/spec-tra-loi-nguoi-hoi.md](docs/spec-tra-loi-nguoi-hoi.md) |
| Câu gợi ý | Thêm câu người dùng hỏi vào cách hỏi của mục, từ tab Lịch sử (`addSuggestedQuestion`) | `f8069cb` | Mã và kiểm thử xong 25/11/2026. [docs/spec-them-cau-hoi-goi-y.md](docs/spec-them-cau-hoi-goi-y.md) |
| Tải lại, lọc Thống kê | Nút ↻ Tải lại ở 4 tab; Thống kê lọc theo khoảng ngày Từ–Đến | `f3eedc7` | Mã xong 26/11/2026 (chỉ trang quản trị) |
| Bot hiểu là | AI trả thêm `hieu_la` (tóm tắt người dùng muốn gì) và `muc_gan_nhat`; lưu `ai_understanding`, `nearest_slug` vào `conversations`; thẻ Lịch sử hiện "Bot hiểu là", "Mục gần nhất", độ tin cậy kèm nghĩa | `8c51ade` | `zaloWebhook` đã triển khai 12/12/2026 21:05 (`zalowebhook-00015-cix`); trang quản trị đã tải lên `zalo-bot-admin` (`cd7dd3f`) |
| Danh sách hỗ trợ | Câu chỉ @bot, chỉ chào, hoặc chung chung (luật, không gọi AI; hoặc AI không chọn được mục với câu ≤ 4 âm tiết): gửi danh sách mọi mục đã duyệt đánh số, mục mới tạo lên trước (dài thì chia nhiều tin); người trong nhóm nhắn "@bot 3" thì nhận nguyên văn câu trả lời mục 3 (danh sách theo nhóm, còn hạn 10 phút). `menu.ts`, `menu_sessions`, Cài đặt > Danh sách hỗ trợ | `7bf6033`; bản hiện tất cả chưa commit | Bản đầu (tối đa 20 mục, nhóm theo chủ đề) đã triển khai 12/12/2026 22:36 (`zalowebhook-00017-pam`, quy tắc, TTL `menu_sessions`). Bản hiện tất cả mục, mới → cũ, chia nhiều tin: mã và kiểm thử xong, chưa triển khai. Trang quản trị chưa tải lên `zalo-bot-admin`; `menu_enabled` mặc định tắt |
| Gemini miễn phí, so khớp chữ | Chọn dịch vụ AI `ai_provider` (`anthropic`/`gemini`); Gemini API gói miễn phí qua REST (`gemini.ts`); AI lỗi hoặc hết hạn mức thì so khớp chữ với cách hỏi (`textMatch.ts`) | chưa commit | Đã triển khai 12/12/2026 21:41 (`zaloWebhook`, `suggestQuestions`, quy tắc Firestore; secret `GEMINI_API_KEY` v1); trang quản trị `a530fc5`. `eval-run` 5 câu: Gemini và Haiku cùng đúng 3/5; Gemini sai thêm 1 câu ở cặp `ky-so`/`cau-hinh-chu-ky` (Haiku chuyển ca) |

Ngày triển khai thật của các hàm callable (`sendReplyToAskers`, `skipAsks`, `addSuggestedQuestion`) và trang quản trị bản mới nhất chưa được ghi lại trong tài liệu: kiểm tra trong Firebase Console > Functions và kho `zalo-bot-admin` trước khi tin.

**Sắp tới hạn:** khóa Anthropic `key_zalo_bot` (nếu để hạn mặc định 30 ngày) hết hạn khoảng **16/12/2026** và sẽ không gia hạn. Thay bằng Gemini gói miễn phí: tạo khóa ở aistudio.google.com, `firebase functions:secrets:set GEMINI_API_KEY`, `firebase deploy --only functions:zaloWebhook,functions:suggestQuestions` (kèm `firestore` cho quy tắc mới), tải trang quản trị mới, rồi trên trang > Cài đặt chọn **Dịch vụ AI: Gemini**. Secret `ANTHROPIC_API_KEY` vẫn phải tồn tại (hàm khai báo cả hai) dù khóa đã hết hạn.

Ý tưởng tạm gác (26/11/2026): bot xử lý cả tin nhóm có @Khánh. Zalo Bot chỉ gửi webhook tin có tag bot (81 bản ghi thật, 0 `no_mention`); hướng còn lại là thử đưa Zalo OA vào nhóm.

Xem [báo cáo/bao-cao-buoc-B-C-D.md](báo%20cáo/bao-cao-buoc-B-C-D.md) để biết tiêu chí bước B-D, chi phí đo được và việc còn lại lúc đó (16/11).

## Cấu trúc

```
firebase.json, .firebaserc
firestore.rules           quy tắc: chỉ admins/{uid} đọc/ghi qua trang quản trị; mọi thứ khác từ chối
storage.rules             quy tắc Storage (bước E): admins tải ảnh vào kb_images/{slug}/, không ghi đè, không xóa
firestore.indexes.json    chỉ mục unanswered; TTL cho processed_events, conversations, asks, menu_sessions (expire_at)
functions/src/
  index.ts       khai báo các hàm: zaloWebhook, zaloOaWebhook (HTTP); suggestQuestions, usdVndRate,
                 sendReplyToAskers, skipAsks, addSuggestedQuestion (callable, chỉ admins)
  suggest.ts     trang quản trị: AI gợi ý "cách hỏi" cho một mục (chỉ admins gọi được; gợi ý không gửi người dùng Zalo)
  webhook.ts     luồng xử lý chính (giai đoạn 1, bước C, ảnh bước E, đọc ảnh người dùng bước F, ghi asks)
  selector.ts    gọi Claude chọn mục: trả {slug, confidence} + hieu_la, muc_gan_nhat (chỉ cho quản trị), kiểm tra đầu ra;
                 bước F: chọn mục từ ảnh (+ mô tả, chữ trên ảnh cho quản trị)
  adminReply.ts, replyStore.ts   trả lời người hỏi: gom asks theo nhóm, gửi, ghi admin_replies, conversations admin_reply_…
  replyMessage.ts                dựng tin trả lời người hỏi (trang quản trị chép y hệt; chung bộ mẫu fixtures/reply-message.json)
  suggestion.ts, suggestionStore.ts   thêm câu gợi ý: kiểm trùng, chặn 50 câu và thông tin cá nhân, transaction ghi kho + log
  oaWebhook.ts   OA-0: nhận sự kiện Zalo OA, chỉ ghi log đã che dữ liệu, thử chữ ký V1-V4
  zaloVerifier.ts  OA-0b: trả tệp HTML xác thực quyền sở hữu URL (nội dung nhúng, bản gốc trong docs/)
  gemini.ts      client Gemini API (REST, không thêm thư viện) cùng giao diện messages.create với client Anthropic:
                 đổi yêu cầu/kết quả qua lại, nên selector, suggest, eval-run dùng chung prompt và lược đồ JSON
  menu.ts        danh sách hỗ trợ: nhận diện câu trống/chỉ chào/chung chung (luật, không AI), dựng danh sách đánh số
                 (mới → cũ; mỗi tin ≤ 2.000 ký tự, dài thì chia nhiều tin), đọc số người dùng chọn ("3", "số 3", "chọn 3 ạ")
  textMatch.ts   so khớp chữ dự phòng: bỏ dấu, so tập âm tiết (Dice ≥ 0,85) với tiêu đề và cách hỏi của mục đã duyệt
  fxRate.ts      tỷ giá bán USD Vietcombank cho ô chi phí AI (đọc XML công khai, đệm 6 giờ ở fx_rates/usd_vnd; chỉ admins gọi)
  imageFetch.ts  bước F: tải ảnh người dùng từ photo_url (https, ≤ 5 MB, 10 giây, nhận dạng JPEG/PNG/WebP/GIF), không lưu
  kb.ts          mục kho, ghép câu trả lời + link, chọn ảnh gửi/thành link, chuẩn hóa câu hỏi cho unanswered
  zaloClient.ts  sendMessage, sendPhoto, setWebhook, deleteWebhook, getMe, getWebhookInfo
  mention.ts     cắt @tên bot
  security.ts    so sánh secret thời gian không đổi
  store.ts       Firestore: chống trùng, nhật ký, bộ đếm, cấu hình, kho, unanswered, stats_daily
  config.ts      secrets, đọc config/main, ngày/tháng theo giờ Việt Nam
functions/test/  kiểm thử đơn vị (vitest)
scripts/
  webhook-set.mjs, webhook-delete.mjs, check-bot.mjs   đăng ký, xóa, chẩn đoán webhook
  send-sample.mjs, sample-event.json                   gửi sự kiện mẫu (giá trị giả) tới hàm
  test-photo.mjs      thử sendPhoto với một link ảnh
  kb/                 kho tri thức và đo chất lượng (bước B, C), xem scripts/kb/README.md
admin/
  index.html          trang quản trị (bước D), một tệp; bản chạy thật chép sang kho zalo-bot-admin
  test/               kiểm thử logic trang và quy tắc Firestore, Storage (emulator), dữ liệu giả để xem trước
  README.md           cài đặt, quyền, kiểm thử, xem trước
spec/                 spec các bước giai đoạn 1, A-D, E, F, G, G2
docs/                 spec OA-0, trả lời người hỏi, câu gợi ý; tệp giao việc cho Claude Code; tệp xác thực Zalo
báo cáo/              báo cáo giai đoạn 1 (Word) và bước B-C-D
input/                Excel dữ liệu thật (không commit)
```

## Bí mật

Không bao giờ ghi token, secret, khóa hay mã nhóm thật vào mã nguồn, Git hay nhật ký. Không tạo tệp khóa dịch vụ.

| Tên | Lưu ở | Ghi chú |
|---|---|---|
| `ZALO_BOT_TOKEN` | Firebase secret | Token bot |
| `ZALO_WEBHOOK_SECRET` | Firebase secret | 8-256 ký tự, **chỉ `A-Z a-z 0-9 _ -`** (Zalo từ chối ký tự khác). Đang dùng phiên bản 2 |
| `ZALO_OA_SECRET_KEY`, `ZALO_APP_SECRET_KEY` | Firebase secret | Chỉ hàm `zaloOaWebhook` (OA-0) dùng, để thử chữ ký. **Cả hai phải tồn tại** trước khi deploy hàm này; chưa có khóa thật thì đặt giá trị `none` (hàm ghi `skipped`) |
| `ANTHROPIC_API_KEY` | Firebase secret | Khóa Anthropic (workspace Zalo-bot, hạn mức chi tiêu tháng đặt ở Anthropic Console). **Phải có trước khi triển khai** hàm, kể cả khi `ai_enabled` tắt hoặc đã chuyển sang Gemini. Khóa có hạn dùng |
| `GEMINI_API_KEY` | Firebase secret | Khóa Google AI Studio (Gemini API, gói miễn phí, không cần thẻ). Dùng khi `ai_provider` = `gemini`. **Phải có trước khi triển khai** `zaloWebhook`, `suggestQuestions`. Hạn mức miễn phí theo phút/ngày xem ở AI Studio > Rate limit; hết lượt thì API trả 429, bot ghi lỗi `gemini_429` và dùng so khớp chữ |
| Mã nhóm | Firestore `config/main` | Không ghi vào mã |
| Cấu hình Web app Firebase | `admin/index.html` | Công khai theo thiết kế; an toàn dựa vào đăng nhập Google và quy tắc Firestore |

Đặt hoặc đổi secret (gõ giá trị tại dấu nhắc; dán bằng chuột phải trong cmd):

```
firebase functions:secrets:set ZALO_BOT_TOKEN
firebase functions:secrets:set ZALO_WEBHOOK_SECRET
firebase functions:secrets:set ANTHROPIC_API_KEY
firebase functions:secrets:set GEMINI_API_KEY
```

Tạo secret ngẫu nhiên hợp lệ: `node -e "console.log(require('crypto').randomBytes(32).toString('base64url'))"`

Sau khi đổi secret phải **triển khai lại** (`firebase deploy --only functions`), vì hàm gắn với một phiên bản secret cụ thể. Đổi `ZALO_WEBHOOK_SECRET` thì chạy lại `webhook-set` với giá trị mới.

## Cấu hình `config/main` (Firestore)

| Trường | Kiểu | Ý nghĩa |
|---|---|---|
| `allowed_chat_ids` | array chuỗi | Mã nhóm được phép (`zgr-...`). Gói Basic cho tối đa 3 nhóm |
| `chat_labels` | map | Tên dễ nhớ cho từng mã nhóm (trang quản trị dùng; bot bỏ qua) |
| `bot_mention_name` | string | `Bot TTHC Đảng` |
| `monthly_message_limit` | number | `3000` |
| `reply_enabled` | boolean | `false` để tạm tắt trả lời, vẫn ghi nhật ký |
| `log_raw_body` | boolean | `true`: ghi thân yêu cầu (đã che nội dung, tên, mã người dùng) ra Cloud Logging. Tắt khi không cần |
| `ai_enabled` | boolean | Mặc định `false`: trả lời như giai đoạn 1 ("Đã nhận: ..."). `true`: trả lời bằng kho qua AI |
| `ai_model` | string | Mặc định `claude-haiku-5-5` (dùng khi `ai_provider` = `anthropic`) |
| `ai_provider` | string | `anthropic` (mặc định) hoặc `gemini`. Dịch vụ AI cho bot và nút gợi ý cách hỏi; sửa ở trang quản trị > Cài đặt, có hiệu lực từ tin tiếp theo |
| `gemini_model` | string | Mặc định `gemini-flash-lite-latest` (bí danh luôn trỏ bản Flash-Lite mới nhất). Dạng `gemini-…`; chỉ sửa trong Firestore Console |
| `text_match_enabled` | boolean | Mặc định `true`. AI lỗi (kể cả hết lượt miễn phí, khóa hết hạn) hoặc hết `monthly_ai_call_limit`: câu chữ gần như trùng tiêu đề/cách hỏi của một mục đã duyệt thì trả lời bằng mục đó thay vì chuyển ca. Không áp dụng cho ảnh |
| `confidence_threshold` | number 0-1 | Mặc định `0.7`. Dưới ngưỡng thì chuyển ca |
| `monthly_ai_call_limit` | number | Mặc định `6000`. Hết hạn mức: không gọi AI, gửi tin chuyển ca |
| `handoff_message` | string | Tin chuyển ca (tối đa 1.000 ký tự) |
| `ai_timeout_ms` | number | Mặc định `15000`, cho phép 1.000-50.000 |
| `max_images_per_answer` | number | Bước E. Mặc định `4`, số nguyên 0-10. Số ảnh gửi kèm một câu trả lời (mỗi ảnh tính 1 tin); ảnh còn lại thành link trong tin chữ; `0` = không gửi ảnh |
| `image_ai_enabled` | boolean | Bước F. Mặc định `false`. `true` (cùng `ai_enabled`): đọc ảnh có gọi tên bot trong chú thích bằng AI để chọn mục |
| `monthly_image_ai_limit` | number | Bước F. Mặc định `300`, số nguyên 0-10.000. Lượt đọc ảnh mỗi tháng; vẫn tính vào `monthly_ai_call_limit` |
| `image_quota_message` | string | Bước F. Tin gửi khi hết hạn mức đọc ảnh (tối đa 500 ký tự) |
| `image_summary_enabled` | boolean | Bước F. Mặc định `true`: AI trả thêm mô tả ngắn của ảnh, chỉ lưu cho quản trị, không gửi người dùng |
| `image_text_enabled` | boolean | Bước G. Mặc định `true`: AI chép chữ đọc được trên ảnh (tối đa 1.000 ký tự, thông tin cá nhân bọc `⟦…⟧`) vào `conversations.image_text`, chỉ quản trị xem trên màn Lịch sử, không gửi người dùng, không ghi log |
| `menu_enabled` | boolean | Danh sách hỗ trợ. Mặc định `false`. `true`: câu trống, chỉ chào hoặc chung chung nhận danh sách mục đánh số; "@bot 3" trả lời mục 3. Chạy cả khi `ai_enabled` tắt |
| `menu_intro` | string | Câu mở đầu danh sách (tối đa 500 ký tự). Mặc định "Bot có thể hỗ trợ anh/chị các nội dung sau:" |
| `menu_slugs` | array chuỗi | Mục và thứ tự trong danh sách (tối đa 50 slug; mục không còn `approved` bị bỏ). Có chọn: thêm dòng `[topic]` mỗi khi chủ đề đổi. Rỗng (mặc định): mọi mục đã duyệt, mới tạo trước (`created_at` giảm dần, cùng lúc thì theo tiêu đề), không chia nhóm |
| `menu_ttl_minutes` | number | Mặc định `10`, số nguyên 1-120. Danh sách còn hiệu lực để chọn số trong bao nhiêu phút |
| `suggestion_warn_confidence` | number 0-1 | Câu gợi ý. Chỉ trang quản trị dùng (bot bỏ qua). Mặc định `0.85`: độ tin cậy dưới mức này thì hộp thoại "Thêm vào câu gợi ý" cảnh báo vàng |
| `updated_at`, `updated_by` | | Trang quản trị ghi khi lưu Cài đặt |

Giá trị sai kiểu hoặc ngoài khoảng: hàm dùng mặc định và ghi cảnh báo "Cấu hình config/main". Hàm đọc lại cấu hình ở mỗi yêu cầu: sửa trong Console hoặc trang quản trị là có hiệu lực từ tin tiếp theo.

**Tắt AI khẩn cấp:** đặt `ai_enabled` = `false` (trang quản trị > Cài đặt, hoặc Firestore Console). Không cần triển khai lại. Chỉ tắt đọc ảnh: `image_ai_enabled` = `false`.

## Luồng xử lý một câu hỏi

1. Kiểm tra header bí mật, loại sự kiện, nhóm được phép, chống trùng theo `message_id` (ghi **trước** khi gọi AI), cắt @tên bot, hạn mức tin tháng.
1a. **Danh sách hỗ trợ** (`menu_enabled`, chỉ tin chữ): câu chỉ là một số (`3`, `số 3`, `chọn số 3 ạ`, `#3`): danh sách gần nhất của nhóm còn hạn và có mục đó thì gửi nguyên văn câu trả lời của mục như bước 4 (kèm ảnh), không gọi AI (`match_source: "menu"`, `menu_pick`); hết hạn, chưa có hoặc số sai thì gửi lại danh sách. Câu trống, chỉ lời chào (`chào bot`, `bot ơi`), hoặc chỉ gồm cụm chung chung (`cho em hỏi chút`, `hướng dẫn với`, `hỗ trợ`): gửi danh sách, không gọi AI. Nhận diện bằng bộ cụm từ trong `menu.ts` (so sau khi bỏ dấu); thêm một chữ có nội dung (`hướng dẫn ký số`) là đi AI như cũ. Danh sách: `menu_intro`, các mục đánh số 1..N (tối đa 99; tự động thì mọi mục đã duyệt, mới tạo trước; admin chọn thì theo `menu_slugs`, có dòng `[chủ đề]` khi chủ đề đổi), tiêu đề đầy đủ (không cắt, Zalo tự xuống hàng), dòng hướng dẫn "Nhắn @tên bot kèm số…". Quá 2.000 ký tự thì chia nhiều tin (câu mở đầu ở tin đầu, hướng dẫn ở tin cuối, số nối tiếp; mỗi tin tính 1 tin vào hạn mức; tối đa 5 tin, mục cũ hơn nữa bị bỏ); một tin lỗi thì dừng và không lưu danh sách. Gửi được thì lưu `menu_sessions` cho cả nhóm (ai trong nhóm cũng chọn được), hạn `menu_ttl_minutes`. Zalo chỉ chuyển tin có tag bot, nên người dùng phải nhắn kèm @tên bot. Kho chưa có mục duyệt nào: đi luồng cũ.
2. `ai_enabled = false`: trả "Đã nhận: ..." như giai đoạn 1. Câu hỏi rỗng: gửi tin hướng dẫn.
3. Đọc các mục `approved` (bộ nhớ đệm 60 giây). Gọi Claude **một lần** với câu hỏi và danh sách mục (slug, tiêu đề, cách hỏi; **không gửi nội dung trả lời**). Đầu ra JSON `{slug, confidence}` được kiểm tra: JSON hợp lệ, slug có trong danh sách, confidence 0-1. AI trả thêm `hieu_la` (≤ 200 ký tự) và `muc_gan_nhat`, đặt sau phần quyết định; hai trường này chỉ lưu cho quản trị (`ai_understanding`, `nearest_slug`), sai kiểu thì bỏ, không ảnh hưởng trả lời.
4. Slug hợp lệ và `confidence >= confidence_threshold`: gửi nguyên văn `answer` + link (`Nhãn: URL`), tối đa 2.000 ký tự.
   Mục có ảnh (bước E): `max_images_per_answer` ảnh đầu được gửi **sau** tin chữ, mỗi ảnh một tin `sendPhoto`, chú thích riêng hoặc "Bước i/n"; ảnh còn lại thành dòng `Ảnh i: URL` cuối tin chữ. Nếu đã gửi + 1 + số ảnh vượt `monthly_message_limit` thì chỉ gửi tin chữ, mọi ảnh thành link. Tin chữ lỗi thì không gửi ảnh; một ảnh lỗi thì ghi lỗi và gửi tiếp ảnh sau.
   AI gọi theo `ai_provider`: Claude qua SDK Anthropic, hoặc Gemini qua `gemini.ts` (cùng prompt, cùng lược đồ JSON, cùng bước kiểm tra).
5. Lỗi/hết giờ AI hoặc hết hạn mức AI, câu chữ, `text_match_enabled`: thử so khớp chữ; khớp thì làm như bước 4 (`match_source: "text"`).
5a. `menu_enabled`, câu chữ ≤ 4 âm tiết, AI trả không có slug hoặc dưới ngưỡng (không tính lỗi AI): gửi danh sách hỗ trợ thay tin chuyển ca, không ghi `unanswered` (`outcome: "menu"`, `menu_reason: "ai_vague"`, vẫn lưu `ai_understanding`, `confidence`).
6. Không có slug, dưới ngưỡng, lỗi/hết giờ AI, hết hạn mức AI (không khớp chữ): gửi `handoff_message`, ghi `unanswered` và một lượt hỏi `asks/{message_id}` (để admin trả lời lại đúng nhóm sau khi có đáp án).
7. Ghi `conversations`, `usage`, `stats_daily`, `hit_count`. Luôn trả HTTP 200.

**Tin ảnh (bước F, `message.image.received`):** chỉ xử lý khi chú thích có `@tên bot`, `ai_enabled` và `image_ai_enabled` cùng bật; nếu không thì `ignored` (`no_mention`, `image_ai_disabled`), không tải ảnh, không gọi AI. Hết `monthly_image_ai_limit` hoặc `monthly_ai_call_limit`: gửi `image_quota_message`. Hàm tải ảnh từ `photo_url` vào bộ nhớ (lỗi: gửi `handoff_message`, lý do `image_fetch_error`), gửi Claude ảnh base64 kèm chú thích đã cắt tên bot. Đầu ra `{slug, confidence, mo_ta, noi_dung_anh}` được kiểm tra như câu chữ; từ đó giống hệt bước 4-6. **Không lưu ảnh.** Bước G2: tin ảnh có gọi tên bot được lưu `photo_url` (link https của Zalo) vào `conversations` để quản trị xem lại; không bao giờ ghi vào log, `unanswered` hay gửi đi đâu khác. Spec: [spec/spec-buoc-F-doc-anh.md](spec/spec-buoc-F-doc-anh.md).

## Dữ liệu trong Firestore

| Nơi | Nội dung |
|---|---|
| `processed_events/{message_id}` | `received_at`, `state` (`processing`/`done`/`failed`), `expire_at` (+7 ngày, TTL tự xóa) |
| `conversations/{message_id}` | `chat_id`, `from_id`, `display_name`, `question`, `reply_text`, `outcome` (`replied`/`ignored`/`error`/`answered`/`handoff`), `ignore_reason`, `error`, `duration_ms`, `created_at`, `expire_at` (+90 ngày, TTL). Khi qua AI thêm `matched_slug`, `confidence`, `ai_understanding` (AI tóm tắt người dùng muốn gì, thông tin cá nhân bọc `⟦…⟧`, chỉ quản trị xem), `nearest_slug` (mục gần nhất AI thấy, kể cả khi chuyển ca; không ảnh hưởng trả lời), `reason` (`no_match`/`low_confidence`/`ai_error`/`ai_quota`/`image_quota`/`image_fetch_error`), `ai_ms`, `send_ok`. Mục có ảnh thêm `images_sent`, `image_errors`, `images_as_links`. Tin ảnh (bước F) thêm `source: "image"`, `image_bytes`, `image_type`, `image_summary`, `fetch_ms`; bước G thêm `image_text` (chữ trên ảnh, thông tin cá nhân bọc `⟦…⟧`); bước G2 thêm `photo_url` (chỉ tin ảnh có gọi tên bot, link https ≤ 2.000 ký tự, nếu không thì `null`). Câu gợi ý: `suggestion_added_at`, `suggestion_kb_item_id` khi admin đã thêm câu này vào mục. `ai_provider` (dịch vụ AI đã gọi, `null` khi không gọi AI); trả lời bằng so khớp chữ thêm `match_source: "text"`, `text_match_score`. Danh sách hỗ trợ: `outcome: "menu"`, `menu_reason` (`empty`/`greeting`/`generic`/`ai_vague`/`pick_expired`/`pick_invalid`), `menu_size`, `menu_messages` (số tin của danh sách), `menu_pick` (số người dùng nhắn, nếu có); chọn số được trả lời thì `outcome: "answered"`, `match_source: "menu"`, `menu_pick`. Tin admin gửi (Trả lời người hỏi): `conversations/admin_reply_{batchId}_{n}`, `outcome: "admin_reply"`, `reply_to_names`, `sent_by`; không tính vào `stats_daily` |
| `usage/{YYYY-MM}` | `messages_sent` (đếm mọi lần gọi `sendMessage` và `sendPhoto`, kể cả lỗi, gồm cả tin admin gửi), `send_errors`, `admin_replies_sent`, `admin_reply_errors`, `photos_sent`, `photo_errors`, `suggest_calls`, `suggest_errors`, `suggest_input_tokens`, `suggest_output_tokens` (nút gợi ý cách hỏi; không tính vào hạn mức AI của bot), `quota_warning_sent`, `ai_calls`, `ai_errors`, `ai_input_tokens`, `ai_output_tokens` (gồm cả lượt đọc ảnh), `image_ai_calls`, `image_ai_errors`, `image_input_tokens`, `image_output_tokens`, `image_fetch_errors` (bước F), `gemini_calls`, `gemini_errors`, `gemini_input_tokens`, `gemini_output_tokens` (phần của `ai_*` đi qua Gemini; trang quản trị không tính tiền phần này), `suggest_gemini_calls`, `suggest_gemini_input_tokens`, `suggest_gemini_output_tokens` (tháng theo giờ Việt Nam) |
| `stats_daily/{YYYY-MM-DD}` | `questions`, `answered`, `handoff`, `ai_errors`, `photos_sent`, `image_questions` (bước F), `text_matched` (trả lời bằng so khớp chữ; đã tính trong `answered`), `menu_shown` (số lần gửi danh sách hỗ trợ; không tính vào `questions`), `menu_picked` (chọn số được trả lời; đã tính trong `questions`, `answered`), `item_hits.{slug}` (ngày theo giờ Việt Nam; chung mọi nhóm) |
| `menu_sessions/{băm chat_id}` | Danh sách hỗ trợ gửi gần nhất của nhóm: `chat_id`, `slugs` (mục số i là `slugs[i-1]`), `created_at`, `expire_at` (+`menu_ttl_minutes`, TTL tự xóa; bot vẫn tự so hạn vì TTL xóa trễ). Gửi danh sách mới thì ghi đè. Chỉ hàm ghi/đọc; trang không đọc được |
| `pii_views/{auto}` | Bước G. Mỗi lần quản trị bấm "Hiện thông tin cá nhân" trên màn Lịch sử: `conversation_id`, `viewed_by`, `viewed_at`. Chỉ thêm, không sửa, không xóa |
| `unanswered/{id}` | Câu chuyển ca gộp theo câu đã chuẩn hóa (bỏ dấu, chữ thường). `cluster_key`, `samples` (≤ 3), `count`, `first_asked_at`, `last_asked_at`, `reason`, `best_guess_slug`, `best_guess_confidence`, `status` (`new`/`answered`/`ignored`), `answered_slug`, `answered_at`, `handled_by`. Tin ảnh (bước F): `source: "image"`, `image_summary`, mẫu có tiền tố `[Ảnh] `; ảnh không chú thích thì mỗi tin một bản ghi `img_{message_id}`. Không lưu mã người dùng. Hỏi lại câu đã xử lý mà bot vẫn chuyển ca thì về lại `new`. `pending_ask_count`: số lượt hỏi còn chờ trả lời |
| `unanswered/{id}/asks/{message_id}` | Trả lời người hỏi. Mỗi lượt hỏi chuyển ca một bản ghi: `chat_id`, `chat_type`, `from_id`, `display_name`, `question` (≤ 500 ký tự), `message_id`, `source`, `asked_at`, `reply_status` (`pending`/`sent`/`failed`/`skipped`), `replied_at`, `reply_error`, `reply_batch_id`, `expire_at` (+90 ngày, TTL). Chỉ hàm ghi; trang chỉ đọc (truy vấn collectionGroup) |
| `admin_replies/{batchId}` | Mỗi lần admin bấm gửi: `unanswered_id`, `kb_item_id`, `answer_text`, `sent_by`, `created_at`, `results[]` theo nhóm. Chỉ `sendReplyToAskers` ghi |
| `kb_suggestion_log/{auto}` | Mỗi câu gợi ý được thêm: `kb_item_id`, `question`, `original_text`, `history_ref`, `confidence`, `item_changed`, `duplicate_in_other_item`, `added_by`, `added_by_uid`, `added_at`. Chỉ `addSuggestedQuestion` ghi |
| `kb_items/{slug}` | `title`, `topic`, `questions[]`, `answer` (≤ 1.500 ký tự), `links[]` (`label`, `url`, `platform`), `keywords[]`, `source`, `status` (`draft`/`approved`/`hidden`), `version`, `hit_count`, `last_hit_at`, `steps[]` (chừa cho nhập PDF), `images[]` (bước E: `url`, `path`, `caption`, `width`, `height`, `bytes`; tối đa 10; chỉ tải từ trang quản trị), `image_urls[]` (cũ, không còn ghi), `created_at`, `updated_at`, `updated_by`, `approved_at`, `approved_by`. Bot chỉ dùng `approved` |
| `eval_testset/t-NN` | Bộ thử cho `eval-run` (`stt`, `question`, `expected_slug`); bot không đọc |
| `admins/{uid}` | Tài khoản được dùng trang quản trị (bạn tạo thủ công) |
| `config/main` | Cấu hình ở trên |

`ignore_reason`: `unsupported_event:<event_name>`, `not_group:<chat_type>`, `no_mention`, `reply_disabled`, `quota`.
Nhóm không có trong danh sách: không ghi `conversations`, chỉ ghi dòng Cloud Logging "Nhóm không được phép" kèm `chat_id`.

## Phát triển và kiểm thử

| Phần | Lệnh | Ghi chú |
|---|---|---|
| Hàm | `cd functions`, `npm install`, `npm run build`, `npm test` | 368 kiểm thử, đạt 12/12/2026 (riêng OA-0/OA-0b: `npx vitest run test/oaWebhook.test.ts test/zaloVerifier.test.ts`) |
| Script kho | `cd scripts/kb`, `npm install`, `npm test` | 50 kiểm thử, đạt 12/12/2026 |
| Trang quản trị | `cd admin`, `npm install`, `npm test` | 122 kiểm thử logic, đạt 12/12/2026 |
| Quy tắc Firestore và Storage | `cd admin`, `npm run test:rules` | 107 kiểm thử trên emulator, đạt 12/12/2026, cần Java 21 (Temurin) |

## Triển khai

| Việc | Lệnh |
|---|---|
| Chỉ hàm | `firebase deploy --only functions` |
| Chỉ webhook OA-0 | `firebase deploy --only functions:zaloOaWebhook` (không đụng `zaloWebhook`) |
| Chỉ bot (ví dụ "Bot hiểu là") | `firebase deploy --only functions:zaloWebhook` |
| Hàm của trang quản trị | `firebase deploy --only functions:sendReplyToAskers,functions:skipAsks,functions:addSuggestedQuestion` (kèm `firestore` nếu đổi quy tắc, chỉ mục) |
| Chỉ quy tắc và chỉ mục | `firebase deploy --only firestore` |
| Cả hai | `firebase deploy --only functions,firestore` |
| Quy tắc Storage (bước E) | `firebase deploy --only storage`. Chỉ chạy được **sau khi bật Storage** trong Console. Lần đầu CLI có thể hỏi cấp quyền cho Storage đọc Firestore (cần cho kiểm tra `admins`): trả lời Yes |
| Trang quản trị | Tải `admin/index.html` lên kho GitHub `zalo-bot-admin` (thay tệp cũ). Xem [admin/README.md](admin/README.md) |

Nếu `firebase deploy` báo "User code failed to load ... Timeout after 10000": chạy lại với `$env:FUNCTIONS_DISCOVERY_TIMEOUT = "60"` (PowerShell) trước lệnh deploy.

Lần triển khai gần nhất: hàm có bước C (16/11/2026 16:21), quy tắc và chỉ mục bước D (16/11/2026). Bước E (16/11/2026): `firebase deploy --only storage`, rồi `--only firestore,functions`. Nên luôn dùng `--only` để triển khai đúng phần cần. Nếu `firebase deploy` báo lỗi "Failed to make request ... adminSdkConfig", chạy lại: thường là lỗi mạng tạm thời.

## Webhook Zalo OA (OA-0)

Hàm `zaloOaWebhook` ([functions/src/oaWebhook.ts](functions/src/oaWebhook.ts), spec [docs/spec-oa-0-webhook-toi-thieu.md](docs/spec-oa-0-webhook-toi-thieu.md)) chỉ nhận và ghi log, luôn trả 200 `{"ok":true}`. Hàm không gửi tin, không gọi API Zalo, không dùng Firestore hay token.

- Log: một dòng `zalo_oa_event` (severity INFO) trong Logs Explorer. Chỉ ghi độ dài text, 8 ký tự băm của ID, tên header, loại đính kèm, `sig_match` theo từng khóa (`oa_key`, `app_key`: `V1`-`V4`, `none` hoặc `skipped`).
- Đổi khóa: `firebase functions:secrets:set ZALO_OA_SECRET_KEY` (hoặc `ZALO_APP_SECRET_KEY`), rồi `firebase deploy --only functions:zaloOaWebhook`.
- Lưu ý: `firebase deploy --only functions` (toàn bộ) cũng cần hai secret này tồn tại.
- OA-0b, xác thực quyền sở hữu URL: `GET`/`HEAD` tới `.../zaloOaWebhook/zalo_verifier<TÊN>.html` trả nguyên tệp HTML của Zalo (`text/html`). Nội dung nhúng trong [functions/src/zaloVerifier.ts](functions/src/zaloVerifier.ts), bản gốc ở `docs/`; test so từng byte. Tên tệp được đối chiếu nguyên văn với danh sách cho phép, lúc chạy không đọc file. Log `zalo_verifier_hit` chỉ ghi tên tệp và `matched`. Thêm tệp mới: chép vào `docs/`, thêm một mục vào `VERIFIER_FILES`, chạy test, deploy lại.

## Đăng ký webhook

```
npm --prefix functions run build
node scripts/check-bot.mjs      # kiểm tra token (getMe) và webhook hiện tại
node scripts/webhook-set.mjs    # đăng ký; phản hồi có verification.outcome = webhook.ok là đạt
node scripts/webhook-delete.mjs # xóa, khi cần quay lại getUpdates
```

Script đọc `ZALO_BOT_TOKEN`, `ZALO_WEBHOOK_SECRET`, `ZALO_WEBHOOK_URL` từ biến môi trường; nếu không có thì hỏi (bí mật được hỏi ẩn ký tự). Script in "dấu vân tay" (độ dài + 8 ký tự đầu SHA-256) để đối chiếu mà không lộ giá trị, và từ chối chuỗi có ký tự điều khiển (thường do Ctrl+V không dán được trong cmd).

## Thử nhanh bằng sự kiện mẫu

```
node scripts/send-sample.mjs --get            # mong đợi 405
node scripts/send-sample.mjs --no-secret      # mong đợi 401
node scripts/send-sample.mjs --wrong-secret   # mong đợi 401
node scripts/send-sample.mjs                  # 200; nhóm giả nên chỉ ghi "Nhóm không được phép"
node scripts/send-sample.mjs --id X; node scripts/send-sample.mjs --id X   # lần 2 là "Sự kiện trùng"
```

Cảnh báo: dùng `--chat` với mã nhóm có trong `allowed_chat_ids` thì bot gửi tin **thật** vào nhóm (trừ khi `--id` đã được xử lý). Khi `ai_enabled` bật, mỗi lần như vậy còn tốn một lượt gọi AI.

## Xem nhật ký

```
firebase functions:log --only zaloWebhook
```

Hoặc Firebase Console, Functions, Logs. Các dòng đáng chú ý: "Nhóm không được phép" (lấy mã nhóm), "Sự kiện trùng", "Đã xử lý sự kiện" (có `duration_ms`), "Đã dùng 80% hạn mức", "Gửi tin thất bại", lỗi AI (`timeout`, `api_<mã>`), "Cấu hình config/main". Nhật ký không ghi nội dung câu hỏi.

## Điều khác với tài liệu Zalo đã gặp

- `secret_token` chỉ nhận `A-Z a-z 0-9 _ -` (tài liệu chỉ nêu độ dài 8-256).
- `getWebhookInfo` trả `error_code 404 "Not Found"` khi chưa đăng ký webhook.
- `setWebhook` thành công trả `updated_at: 0`.
- Sau `setWebhook`, Zalo gửi yêu cầu thử `event_name: "webhook.test"`, `message_id: "webhook-test"`, không có `chat`/`from`, `date` tính bằng giây. Hàm bỏ qua và trả 200.
- Lỗi API trả HTTP 200 kèm `ok: false`, `error_code`, `description`.
- Bộ đếm tin của Zalo có vẻ tính cả lần gửi lỗi, nên `messages_sent` đếm mọi lần gọi `sendMessage`.
- `sendPhoto` gửi được ảnh từ link công khai, trả `message_type: "CHAT_PHOTO"`. Zalo máy tính hiện ô tải xuống thay vì ảnh cho tới khi bấm vào; điện thoại hiện ảnh bình thường (16/11/2026).
