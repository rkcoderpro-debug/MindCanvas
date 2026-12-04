# MindCanvas v6.8.36

## Tệp của tôi

- Mở **+ Mới** để tạo Quiz hoặc bộ Flashcard tại thư mục đang xem. Từ **Tất cả tài liệu** và **Gần đây**, mục mới được lưu ở thư mục gốc.
- Dùng bộ lọc **Quiz** và **Flashcard** cùng ô tìm kiếm. Trong **Tất cả tài liệu**, bạn có thể lọc xuyên các thư mục. Kết quả trong thư mục có đường dẫn như **Vật lý > Lớp 11 > Ôn học kỳ**. Bấm đường dẫn để mở thư mục chứa mục đó.
- Quiz và bộ thẻ chưa được xếp trong **Tệp của tôi** xuất hiện ở gốc. Menu ba chấm cho phép chuyển các mục vào thư mục hoặc về gốc. Những thư mục đang dùng trong **Không gian học tập** tiếp tục hoạt động với cách sắp xếp riêng.
- Mở Quiz hoặc Flashcard ngay từ danh sách. Khi quay lại, **Tệp của tôi** khôi phục bộ lọc, từ khóa và vị trí cuộn.

## Cập nhật từ v6.8.35

Chép các tệp trong thư mục giải nén vào gốc MindCanvas, nơi chứa `package.json` và `apps/`. Chạy `supabase/migrations/0050_workspace_learning_placements.sql` trên Supabase trước khi triển khai web để đồng bộ vị trí Quiz và Flashcard theo tài khoản. Migration thêm nơi lưu vị trí riêng cho **Tệp của tôi**.
