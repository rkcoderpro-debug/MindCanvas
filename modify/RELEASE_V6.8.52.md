# MindCanvas V6.8.52 · Tệp của tôi và kết nối theo username

Áp dụng trên **V6.8.51**. Giữ đúng đường dẫn khi chép các tệp vào gốc repository.

## Triển khai

1. Chạy `supabase/migrations/0055_connection_usernames.sql` trên Supabase sau 0054.
2. Triển khai mã Web. Từ **Không gian học tập → Kết nối**, nhập đúng username có trong hồ sơ người bạn muốn tìm.
3. Kiểm tra từ hai tài khoản. Gửi một lời mời theo username, rồi mở thông báo ở tài khoản nhận để chấp nhận.

## Thay đổi

- **Tệp của tôi** thu gọn tiêu đề, đặt nút **Mới** cùng thanh chuyển chế độ xem và làm rõ loại tệp, đường dẫn và menu thao tác trên từng dòng.
- **Kết nối** có khu vực tìm bạn và khu vực hội thoại riêng. Trên màn hình hẹp, tìm bạn nằm trên hội thoại. Các cách mời qua email, mã hoặc liên kết nằm dưới ô tìm bạn.
- **Tìm theo username** chấp nhận tên chính xác, có hoặc không có dấu `@`. Kết quả hiện tên hiển thị và username. Lời mời theo username gửi thẳng vào tài khoản được chọn, bao gồm thông báo. Bản ghi mời này gắn với ID người nhận và dùng chung giới hạn gửi với các cách mời cũ.

Migration 0055 đã được kiểm tra trên PostgreSQL cục bộ với các vai trò người dùng mô phỏng. Máy kiểm thử hiện thiếu `livekit-client` để chạy build đầy đủ.
