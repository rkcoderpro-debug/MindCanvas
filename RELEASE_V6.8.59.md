# MindCanvas V6.8.59 · Tải tệp từ Canvas chia sẻ

Áp dụng trên V6.8.58. Chép các tệp trong ZIP vào gốc dự án. Trên Supabase, chạy `supabase/migrations/0058_shared_canvas_attachment_download.sql` sau 0057. Triển khai **API Render và frontend**.

- Mỗi khung tài liệu trên Canvas chia sẻ có **Tải xuống**. Tệp được xác định theo khung, kể cả khi có nhiều tệp trùng tên. Người nhận có quyền **Chỉ xem** hoặc **Có thể chỉnh sửa** đều tải được tài liệu được cấp quyền.
- Nút tải có trên Canvas mở bằng link và Canvas mở qua lời mời. Tài liệu gốc giữ tên tệp khi tải. Canvas mở qua link tải tệp đồng bộ và tệp tham chiếu theo yêu cầu.
- Với tài liệu cũ chỉ lưu trên thiết bị chủ Canvas, mở **Chia sẻ → Đồng bộ tất cả tài liệu** trên thiết bị có bản gốc rồi cho người nhận mở lại Canvas. Khung tài liệu hiển thị hướng dẫn khi chưa tìm thấy bản có thể tải.
- Nút mở bảng **Thuộc tính** chỉ hiện biểu tượng. Nút vẫn có chú giải khi rê chuột và nhãn cho trình đọc màn hình.

## Kiểm thử

- 156 kiểm thử web và 4 kiểm thử API đạt. Chrome xác nhận nút tải hoạt động trong Canvas chỉ xem và nút Thuộc tính chỉ hiện biểu tượng. Đã đo bố cục ở 7 kích thước.
- PostgreSQL cục bộ xác nhận quyền tải của chủ Canvas, người xem và người chỉnh sửa. Tài khoản ngoài Canvas và tài khoản đã bị thu hồi quyền bị từ chối.
- Build đầy đủ tại máy kiểm thử bị chặn do thiếu thư viện LiveKit. Chưa triển khai lên Supabase và Render thật.
