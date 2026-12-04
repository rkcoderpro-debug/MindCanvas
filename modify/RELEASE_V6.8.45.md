# MindCanvas V6.8.45

Bản vá đóng gói lại landing page từ V6.8.42 đến V6.8.44. Có thể áp dụng trực tiếp trên V6.8.41, V6.8.42, V6.8.43 hoặc commit V6.8.44 bị lỗi build.

Render báo TS2307 khi LandingEditor import landingRoute mà tệp chưa tồn tại trong commit. Bản này kèm apps/web/src/lib/landingRoute.ts, App.tsx và main.tsx để nút Xem trang công khai mở /?view=intro đúng cách.

Giải nén các tệp vào đúng thư mục dự án rồi commit và push. Nếu đã chạy các migration 0052 và 0053, có thể triển khai lại ngay. Bản vá không thêm migration.

Các thông báo npm audit trong log là một vấn đề riêng. Lỗi dừng build trong log là TypeScript không tìm thấy landingRoute.
