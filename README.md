# hau-bot

Bot Discord cho cộng đồng **Banh bóng cùng Dưa Hấu** (BLV Hấu).

## Tính năng v1
- Nhắc trận theo lịch bình luận: T-60 và T-10 vào kênh thông báo, bóng lăn vào kênh đang-bình-luận.
- Tỉ số trực tiếp qua ESPN scoreboard trong khung trận của lịch: bóng lăn, bàn thắng, hết hiệp 1, hết trận.
- Lệnh slash: `/lich`, `/tran`, `/tiso`, `/ping`.
- Giám sát uptime 3 web mỗi 5 phút, báo kênh mod khi trạng thái đổi.
- Health endpoint HTTP trên `SERVER_PORT` (panel cấp) hoặc `PORT`.

Lịch trận nằm ở `src/schedule.json` (giờ VN). Trận `espnSlug: null` chỉ nhắc, không poll tỉ số.

## Chạy
```bash
npm install
DISCORD_TOKEN=... npm start
```
Biến môi trường xem `.env.example`. Token lấy từ Discord Developer Portal → ứng dụng → Bot → Reset Token.
Mời bot vào server cần quyền: View Channel, Send Messages, Embed Links, Read Message History, Use Application Commands.

## Deploy Solare (Node.js egg)
1. Tạo máy Node.js, đặt Git repository là repo này (clone khi cài đặt) hoặc tải file qua SFTP/file manager.
2. Đặt biến môi trường `DISCORD_TOKEN` (và `GUILD_ID` nếu muốn lệnh hiện ngay) trong panel.
3. Lệnh khởi động mặc định chạy `npm install` rồi `node src/index.js` (điều chỉnh theo biến startup của panel).
4. Dependencies cài lại mỗi lần start theo cơ chế egg — bình thường.

## Lưu ý vận hành
- Bot chạy song song Carl-bot (role/welcome/automod vẫn của Carl-bot).
- `state.json` lưu trạng thái nhắc trận/tỉ số/monitor; mất file thì bot có thể nhắc lại trong khung giờ đang diễn ra.
- Nguồn tỉ số ESPN không chính thức, có thể chậm vài chục giây; trận không có slug ESPN thì bot chỉ nhắc lịch.
