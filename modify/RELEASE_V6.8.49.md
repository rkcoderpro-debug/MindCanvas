# MindCanvas V6.8.49 · Giao diện và chuyển động trên landing page

Áp dụng trên **V6.8.48**. Chép các tệp bên trong thư mục cập nhật vào gốc repository, giữ cấu trúc đường dẫn. Có thể mở trang giới thiệu bằng \`/?view=intro\` sau khi triển khai. Bản này dùng migration 0054 từ V6.8.48.

## Nội dung thay đổi

- **Theme.** Trắng tinh là mặc định với nền \`#FFFFFF\` và chữ tiêu đề \`#111111\`. Đen thuần có nền \`#0D0D0D\` và chữ tiêu đề \`#F5F5F5\`. Hai theme xuất hiện ngay trong bảng chọn. Các màu Workspace mở qua **Thêm màu**. Rê chuột hoặc dùng bàn phím để xem thử, bấm hoặc chạm để áp dụng.
- **Hero và Canvas.** Tiêu đề vào theo từng dòng. Các thẻ minh họa trôi nhẹ theo nhịp cuộn. Khung Canvas mở gần hơn vào tài liệu, sơ đồ và ảnh mẫu. Có thể mở rộng khung trên điện thoại. Hiệu ứng của cảnh Canvas dùng độ mờ để giữ thao tác kéo và zoom ổn định.
- **Ôn tập và Lab.** Flashcard chuyển thẻ theo thao tác đánh dấu. Quiz cho kiểm tra đáp án từng câu và xem tổng kết sau khi nộp. Lab giữ chiều cao khi chuyển từ ảnh bìa sang mô phỏng.
- **Takenote và đề thi.** Bắt đầu gõ prompt mẫu khi phần tương ứng vào vùng nhìn. Dừng tự gõ khi bạn chỉnh nội dung. Hộp kết quả mở từ nút tạo. Kết quả mẫu do Admin quản lý và prompt tùy chỉnh được chuyển sang Workspace.
- **Tệp và bộ sưu tập.** Tệp mẫu mở ở cột bên cạnh danh sách trên desktop và trong hộp xem trên màn hình hẹp. Bộ sưu tập có chỉ báo cuộn và nút chuyển ở hai đầu.
- **Nhạc.** Dynamic Island gắn vào thanh điều hướng sau khi phát nhạc. Chuyển vào Workspace tiếp tục dùng cùng phiên phát.
- **Admin.** Dùng **Bảng điều khiển admin → Landing page** để sửa nội dung và đăng lại tài liệu, hình hoặc video. Giao diện tôn trọng cài đặt giảm chuyển động của thiết bị.

## Kiểm tra

- 128 kiểm thử Web đã qua ở App, CanvasBoard, LandingPage, MusicPlayer và ExamOnlineRunner.
- Chromium kiểm tra hai bảng màu, thao tác Canvas, flashcard, quiz, Lab, Takenote, đề thi, bộ lọc và bản xem tệp, tiếp tục phát nhạc qua Workspace và thao tác chạm mô phỏng. Dịch vụ nhạc dùng phản hồi mô phỏng trong kiểm thử.
- Kiểm tra zoom qua HTML, ảnh và PDF cho thấy chỉ tỷ lệ Canvas thay đổi.
- Build đầy đủ còn bị chặn do môi trường thiếu \`livekit-client\` và không phân giải được registry npm. Kết quả kiểm tra Chromium dùng bản bundle kiểm thử.
