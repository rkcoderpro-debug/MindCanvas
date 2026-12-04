# MindCanvas V6.8.55 — Zoom canvas trên nội dung DOCX

Chép đè các tệp từ ZIP vào gốc repository **V6.8.54** theo đúng cấu trúc. Bản này dùng các migration hiện có.

- Ctrl/Cmd + lăn chuột hoặc cử chỉ zoom trackpad trên phần nội dung DOCX nhúng sẽ phóng to hoặc thu nhỏ canvas tại con trỏ. Tỉ lệ của trang trình duyệt và mức zoom riêng của tài liệu không đổi.
- Lăn chuột thông thường tiếp tục cuộn tài liệu. Các nút zoom của DOCX vẫn chỉnh riêng tài liệu.
- Luồng xử lý chỉ được gắn khi DOCX nằm trên canvas và ở chế độ nhúng.

Kịch bản kiểm tra Chromium dùng tệp DOCX nhiều trang và gửi lệnh lăn chuột trực tiếp lên vùng nội dung. Cũng kiểm tra cuộn đọc DOCX, PDF, ảnh và HTML nhúng trên canvas.
