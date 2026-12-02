# VIETMAP trong Wanderly

1. Tạo `client/.env.local` với `VITE_VIETMAP_TILE_KEY=YOUR_TILEMAP_KEY`. Không đưa Services API Key vào Vite.
2. Chạy `cd client && npm install && npm run dev`.
3. Nếu xuất hiện lỗi `Unable to parse the tile`, vào F12 > Network, chọn file `.pbf`, kiểm tra HTTP Status và Response (che API key).
4. Theo tài liệu VIETMAP, tài khoản Trial có thể chưa được bật Tile API; HTTP 423 có thể là thiếu quyền, hết quota hoặc sai loại key. Liên hệ VIETMAP để bật quyền nếu cần. Đổi code frontend không thể cấp quyền server.
5. Bản đồ tự chuyển sang OpenFreeMap nếu tile VIETMAP lỗi nhiều lần. Trước khi trình bày, kiểm tra tên địa danh và đường ranh giới, đặc biệt là Hoàng Sa và Trường Sa, trên nguồn bản đồ đang hiển thị ở mức thu phóng phù hợp.

Tài liệu: https://maps.vietmap.vn/docs/map-api/tilemap/ và https://maps.vietmap.vn/docs/map-api/errors/

Lưu ý: Tilemap key được gửi qua browser; hạn chế referrer/domain trong Console và tạo lại key đã chia sẻ công khai.
