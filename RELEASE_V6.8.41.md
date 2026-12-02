# MindCanvas V6.8.41

Áp dụng trên MindCanvas V6.8.40. Chép các tệp vào đúng đường dẫn trong thư mục gốc chứa package.json, apps/, packages/ và supabase/.

## Triển khai

Chạy migration Supabase `supabase/migrations/0051_online_exam_sharing.sql` một lần trước khi deploy frontend và API. API sử dụng cấu hình Supabase và service role hiện có của Workspace. Cần deploy cả hai phần để dùng link mới.

## Chia sẻ đề

- Mở đề đã tạo trong AI Auto hoặc đề tương tác đã nhập trong AI Manual. Chọn **Chia sẻ đề → Tạo link chia sẻ → Sao chép link**. Có thể dán link vào chat.
- Người nhận mở link và chọn **Bắt đầu làm bài**. Người nhận có thể làm bài khi chưa đăng nhập, dùng phiếu thi, xem điểm và lời giải sau khi nộp. Bài làm lưu trên trình duyệt của người nhận.
- Người tạo có thể cập nhật nội dung ở cùng link hoặc chọn **Tắt link**. Bài làm đã lưu gắn với phiên bản đề đã mở. Xóa đề tương tác trong thư viện cũng thu hồi link đã phát hành.
- Với **Chia sẻ đề Word**, lưu bản đề vào **Tệp của tôi** rồi chọn quyền chia sẻ hoặc mời bằng email. Bản đáp án Word ở trong thư viện đề của người tạo.

## Kiểm tra

Đã kiểm tra tạo, cập nhật và thu hồi link với API giả lập. Đã kiểm tra bằng Chromium luồng khách mở đề, nộp lại sau lỗi kết nối, khôi phục kết quả và link đã thu hồi. Migration chưa áp dụng trên Supabase production.
