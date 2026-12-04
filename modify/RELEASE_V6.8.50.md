# MindCanvas V6.8.50 · Theme, Lab và cuộn trên landing page

Áp dụng trên **V6.8.49**. Chép các tệp trong thư mục cập nhật vào gốc repository theo đúng đường dẫn. Bản này dùng migration 0054 hiện có. Mở trang giới thiệu bằng `/?view=intro` sau khi triển khai.

## Thay đổi

- **Theme.** Cập nhật nền, nút, hàng được chọn, nhãn định dạng và thanh cuộn của khu vực Tệp của tôi. Khung tìm tệp, nút xem tài liệu, Flashcard và khung phát nhạc dùng màu landing. Tài liệu HTML, PDF, ảnh và Lab giữ cách trình bày của nội dung gốc.
- **Lab.** Khi bấm Chạy Lab, khung giãn hoặc thu theo nội dung HTML và vị trí các phần tiếp theo thay đổi cùng nó. Lab còn có thể dừng, chạy lại và mở toàn màn hình. Chế độ xem nhúng dùng cuộn trang cho nội dung Lab tự giãn.
- **Cuộn trang.** Thanh cuộn dọc mỏng khoảng 5 px trên Chromium desktop. Con lăn nhận quán tính ngắn trên landing và danh sách tệp. Đổi chiều, kéo thanh cuộn và dùng điều hướng hủy đà. Cử chỉ cuộn nhỏ, màn hình cảm ứng, giảm chuyển động và các khung Canvas/PDF dùng cơ chế cuộn sẵn có.
- **Nhạc.** Playlist mẫu dùng link YouTube Music `PLSGUlJ8UXGqI`. Khi người dùng chọn phát trên landing, trình phát lấy danh sách từ YouTube, chọn ngẫu nhiên bài đầu và bật xáo trộn cho lượt phát. Playlist tự đặt trong Admin tiếp tục được ưu tiên. Nếu danh sách không nhúng được, mở link nguồn để nghe trên YouTube.

## Kiểm tra

- 128 kiểm thử Web thuộc các nhóm App, CanvasBoard, LandingPage, MusicPlayer và Lab đã qua.
- Kịch bản Chromium kiểm tra khung Lab dài, mở rộng và thu lại, cuộn qua Lab, theme, thanh cuộn, quán tính con lăn và zoom Canvas. Kịch bản nhạc mô phỏng YouTube để kiểm tra danh sách tải trễ, chọn bài đầu, xáo trộn và giữ bài qua Workspace.
- Khả năng phát của playlist thật tùy quyền nhúng trên YouTube. Build đầy đủ trên môi trường kiểm thử bị chặn do thiếu `livekit-client`.
