# MindCanvas V6.8.60 · Lưu tài liệu chia sẻ để mở ngay trong Canvas

Áp dụng trên V6.8.59. Giải nén vào gốc dự án. Trên Supabase, chạy `supabase/migrations/0059_canvas_attachment_library_copy.sql` sau 0058, rồi triển khai lại frontend.

- Trong từng khung tài liệu trên Canvas nhận qua link hoặc lời mời, chọn **Lưu vào Tệp của tôi**. MindCanvas lưu bản sao vào thư mục gốc của người nhận và mở nội dung ngay trong khung đó bằng trình xem có sẵn.
- Bản sao được dùng lại khi mở Canvas lần sau, kể cả khi người nhận đã chuyển thư mục hoặc đổi tên tệp. Tài khoản chỉ xem có thể dùng trình xem của bản sao. Tài khoản khách cần đăng nhập để lưu vào thư viện.
- Bản sao thuộc thư viện cá nhân của người nhận. Quyền chỉnh sửa Canvas tiếp tục kiểm soát thao tác lên các phần tử trên bảng.

## Kiểm thử

- 162 kiểm thử web và 4 kiểm thử API đạt.
- Chrome đã kiểm tra luồng lưu DOCX, HTML vào thư viện, mở ngay trong khung, dùng điều khiển thu phóng DOCX và mở lại Canvas với các bản sao đã lưu. Bài kiểm thử trình duyệt dùng dữ liệu chia sẻ và lưu trữ giả lập.
- Migration 0059 chạy lại được trên PostgreSQL cục bộ. Đã kiểm tra quyền sở hữu, lưu đồng thời, đổi tên, chuyển thư mục và tải tệp thông thường.
- Build toàn dự án dừng vì môi trường cục bộ thiếu `livekit-client`. Chưa triển khai lên môi trường đang phục vụ người dùng.
