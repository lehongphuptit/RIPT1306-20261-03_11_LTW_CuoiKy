# VIETMAP trong Wanderly

Đặt `VIETMAP_TILE_KEY` trong `server/.env` ở máy cá nhân hoặc trong biến môi trường của backend khi triển khai. Dùng Tilemap Key có quyền truy cập bản đồ đường phố.

Khởi động lại backend sau khi đổi key. Frontend tải tài nguyên từ đường dẫn `/map` bên dưới địa chỉ API của Wanderly. Khi hai phần chạy ở hai tên miền khác nhau, đặt `VITE_API_URL` thành địa chỉ API của backend và cấu hình `CLIENT_URL` trên server.

Nếu key cũ từng dùng trong bản frontend đã chia sẻ, tạo key mới, kiểm tra bản đồ rồi thu hồi key cũ trong VIETMAP Console.