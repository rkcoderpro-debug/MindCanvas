# MindCanvas v6.8.39

- Takenote có mục tiêu tra cứu, hiểu bài, luyện theo dạng và ôn tương tác. Công tắc **Câu hỏi tự ôn** áp dụng cho Learning Hub HTML ở cả AI Auto và AI Manual.
- Trong Tạo đề → AI Manual → Làm trực tiếp trên MindCanvas, có thể chọn tạo đề mới hoặc số hóa đề gốc, xác nhận số câu, thang điểm và điểm theo từng dạng. JSON v2 hỗ trợ câu Đúng/Sai theo nhóm, rubric, bảng, ảnh nhúng và hình chiếu có nét khuất. Cảnh báo cần rà soát chặn bắt đầu làm bài cho tới khi người tạo xử lý.
- Màn hình **Phiếu thi** chia sẻ cùng bài làm với màn hình **Trên đề**. Ô trả lời hiển thị mức độ hoàn thành. Sau khi xác nhận nộp, người học xem điểm, đáp án và lời giải theo từng câu.
- Đề JSON đã lưu vẫn mở được. Tệp JSON tải xuống mang theo tên tài liệu tham chiếu. Bản gốc được lưu theo luồng tải nguồn hiện có.
- Tệp Takenote, Lab và đề xuất từ các màn hình đã cập nhật dùng tên dạng `MindCanvas_<chủ đề>.<đuôi>`.
- AI Auto soạn đề theo prompt và cấu trúc đã xác nhận, với đầu ra PDF hiện có. Tệp đề JSON tương tác thuộc luồng AI Manual trong bản này.

## Cập nhật

Áp dụng trên v6.8.38. Chép đúng cấu trúc tệp vào gốc dự án chứa `package.json` và `apps/`. Triển khai lại web và API để dùng prompt và trình tạo Takenote mới.
