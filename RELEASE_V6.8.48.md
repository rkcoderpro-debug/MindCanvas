# MindCanvas V6.8.48 · Landing page tự học

Áp dụng trên **V6.8.47**. Giữ nguyên cấu trúc thư mục trong gói cập nhật khi chép vào gốc repository.

## Cài đặt

1. Chạy `supabase/migrations/0054_landing_experience.sql` trong Supabase, sau các migration trước đó. Bản này thêm dữ liệu bản nháp, bản công khai, phiên bản liền trước và kho riêng cho tài nguyên landing.
2. Đẩy thay đổi để Render cập nhật cả Web và API. Dùng `/?view=intro` để mở trực tiếp trang giới thiệu. Trang gốc tiếp tục tự chọn landing hoặc Workspace theo phiên của người dùng.
3. Từ tài khoản Admin, mở **Bảng điều khiển admin → Landing page**. Chọn một mục, tải tài liệu của bạn, xem trước, lưu nháp và bấm **Xuất bản**. Mục **Video showcase và Lab đã đăng** giữ các nội dung đã có từ bản cũ.
4. Kiểm tra bằng một cửa sổ khách. Thử mở tài liệu mới, thay theme, làm bài thi và chuyển từ landing sang Workspace sau khi bấm thêm playlist.

## Những nội dung có thể thay

| Mục | Tài nguyên |
|---|---|
| Mở đầu | Logo, tiêu đề, mô tả và thứ tự theme. Trắng tinh luôn là mặc định. |
| Canvas | Project Canvas vô hạn xuất từ MindCanvas, tệp đi kèm và vùng nhìn cho từng nút. Sau khi chọn project, trình biên tập liệt kê các tài liệu thư viện cần gắn lại. |
| Flashcard và Quiz | JSON Flashcard có mặt trước/mặt sau và JSON Quiz có đáp án/lời giải theo định dạng nhập của MindCanvas. |
| Lab | Tệp HTML tự chứa và ảnh bìa. Có thể thay mô phỏng mặc định bằng trò chơi bạn tự tạo. |
| Takenote | Prompt mẫu và kết quả HTML, PDF hoặc DOCX. |
| Đề thi | Prompt mẫu và JSON đề thi trực tuyến với 5 phút, tổng 10 điểm, đáp án tự chấm và lời giải. |
| Quản lý tệp | Tệp mẫu, tên hiển thị và đường dẫn các thư mục lồng nhau. Hỗ trợ xem định dạng hiện có, chú thích PDF và sửa mã HTML trên bản thử. |
| Nhạc | Link playlist và ảnh đại diện. |
| Gallery | Thẻ tính năng, ảnh hoặc video, mô tả, liên kết và thứ tự. |
| Người sáng tạo | Ảnh chân dung, giới thiệu và URL Facebook/Zalo. Các liên kết hiện sau khi được điền. |

Tệp upload tối đa 40 MB. HTML dùng UTF-8, tự chứa và tối đa 1,5 MB. Nội dung đã xuất bản mới xuất hiện trên landing. **Khôi phục** chuyển trang công khai về bản đã xuất bản ngay trước đó. Bản nháp hiện có vẫn xuất hiện trong trình biên tập.

## Kiểm tra

- Kiểm thử trên Chromium với nội dung mẫu, bao gồm xem trước/chốt theme, sửa canvas, lật thẻ, làm quiz, chạy Lab, mở Takenote, chấm đề, lọc tệp và chuyển sang Workspace với cùng trình phát. Phần kiểm tra nhạc mô phỏng phản hồi của Spotify.
- 149 kiểm thử Web đã qua. Migration 0054 được chạy trên PostgreSQL thử với các vai trò Supabase mô phỏng để kiểm tra bản nháp, xuất bản, quyền xem tệp, xung đột và khôi phục.
- Môi trường kiểm thử chưa có hai gói LiveKit và không kết nối được registry npm. Kiểm tra kiểu của cả Web và API bị chặn ở mô-đun phòng họp. Bản cập nhật chưa được xác nhận trên Render, Supabase thật hoặc Safari trên thiết bị.
