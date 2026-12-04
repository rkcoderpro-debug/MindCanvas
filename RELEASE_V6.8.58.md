# MindCanvas V6.8.58 · Chia sẻ Canvas và bố cục của người nhận

Áp dụng từ **V6.8.57**. Chép các tệp trong ZIP vào gốc dự án theo đúng cấu trúc.

1. Trên Supabase, áp dụng `supabase/migrations/0057_canvas_friend_invitations.sql` sau các migration trước đó, gồm 0056 nếu chưa áp dụng.
2. Build và triển khai lại frontend. API Express hiện có chuyển tiếp phản hồi của RPC lưu Canvas, nên migration cung cấp số phiên bản mới cho cả các lần lưu sau.
3. Trong **Thao tác project → Chia sẻ → Mời bạn bè**, chọn một người đã kết nối và quyền **Chỉ xem** hoặc **Có thể chỉnh sửa**. Người nhận có thể chấp nhận từ **Thông báo**, sau đó mở lại Canvas qua **Được chia sẻ với tôi**. Chủ Canvas quản lý lời mời và quyền thành viên trong trang Chia sẻ.

- Canvas mở qua link dùng phần chiều cao còn lại của màn hình. Thanh đầu Canvas chứa tên và trạng thái lưu; **Đổi tên Canvas**, **Tệp đính kèm** và **Mở lại** nằm trong menu thao tác. Khi đang sửa mà chọn mở lại hoặc mở tệp, ứng dụng hỏi trước khi bỏ bản sửa.
- Thanh công cụ, danh sách công cụ, nút zoom trên điện thoại và chế độ tập trung dùng lựa chọn của người đang mở. Góc nhìn khi kéo hoặc zoom được giữ theo phiên của người đó. Việc lưu nội dung từ link hoặc từ tài khoản cộng tác giữ nguyên góc nhìn đã lưu của Canvas nguồn.
- Lời mời gắn với tài khoản nhận. Chủ Canvas có thể đổi quyền hoặc thu hồi quyền thành viên. Link chia sẻ được quản lý bằng quyền riêng đã cấp cho link.

## Kiểm thử

- 142 kiểm thử web và 4 kiểm thử API được chọn đã qua. Kiểm tra bố cục trên Chrome với 7 kích thước, gồm Canvas vô hạn, Canvas A4 và chế độ chỉ xem.
- Migration 0057 được kiểm tra trên PostgreSQL cục bộ với vai trò mô phỏng. Các ca gồm mời lại đổi quyền, từ chối, thu hồi, sai tài khoản, link email cũ, quyền ghi, hai lần lưu theo phiên bản và giữ góc nhìn, tệp nhúng của Canvas gốc.
- Build toàn bộ ở máy kiểm thử thiếu `livekit-client` và `livekit-server-sdk`. Chưa áp dụng migration hoặc triển khai lên Supabase và Render thật.
