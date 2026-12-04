# MindCanvas V6.8.57 — Hướng dẫn lần đầu theo tính năng

Áp dụng trên **V6.8.56**. Chạy `supabase/migrations/0056_feature_guide_progress.sql` sau 0055 trước khi triển khai web.

- Tài khoản tạo từ lúc chạy migration trở đi tự mở hướng dẫn khi chủ động dùng một tính năng lần đầu. Khách và tài khoản cũ có thể mở hướng dẫn trong Wiki.
- Hướng dẫn bắt đầu ở màn hình đang dùng. Lượt mở đang chờ bị hủy khi chuyển trang hoặc đóng giao diện tính năng. Khi tài khoản mở cùng tính năng ở hai tab, chỉ một tab được nhận lượt tự mở.
- Bỏ qua hoặc hoàn tất được lưu theo tài khoản. Tải lại trang, đăng nhập trên thiết bị khác và mở lại tính năng đều không tự phát lại hướng dẫn. Nút Chạy hướng dẫn trong Wiki vẫn cho xem lại.
- Canvas tự mở hướng dẫn trên bảng vẽ hiện có, còn bản hướng dẫn trong Wiki vẫn có bài thực hành riêng.
