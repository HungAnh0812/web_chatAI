# MỘC VỊ V5 — Giao diện khách hàng (Gemini + RAG)

Đây là bản **chỉnh sửa từ project bạn gửi**, dành cho khách hàng thực tế. Website bán bánh, ảnh sản phẩm và kho tri thức giữ nguyên. Chatbot chỉ còn một chế độ **Gemini + RAG**. Không có nút chuyển mô hình, bảng thử nghiệm, điểm số hoặc trích dẫn nguồn trong khung chat.

## 1. Chạy trên Windows từ bản V5 cũ

1. Giải nén file ZIP mới. Mở thư mục **`Moc_Vi_V5_Khach_Hang`** trong VS Code.
2. **Copy file `.env` từ thư mục V5 cũ** sang thư mục mới (đặt cùng cấp `server.py`). Đây là cách giữ `GEMINI_API_KEY` của bạn. **Tuyệt đối không đưa file `.env` lên GitHub hoặc gửi người khác**. ZIP mới không đóng gói `.env` để bảo vệ key.
3. Mở CMD hoặc Terminal ở **đúng thư mục mới**, chạy lần lượt:

   ```bat
   py -m pip install -r requirements.txt
   py tao_cau_hinh.py
   py server.py
   ```
4. Ở lệnh `py tao_cau_hinh.py`, hệ thống hỏi **mật khẩu quản trị mới** và yêu cầu gõ lại. Mật khẩu tối thiểu 10 ký tự, khuyên dùng mật khẩu mạnh. Lúc nhập trong CMD/PowerShell, ký tự **không hiện ra** là bình thường. Mật khẩu được lưu **dưới dạng mã băm** trong `.env`, không lưu mật khẩu rõ.
5. Mở website **http://127.0.0.1:5500** rồi hỏi thử chatbot. **Không dùng Live Server cổng 5500** để chạy website này.
6. Mở trang quản trị riêng **http://127.0.0.1:5500/quan-tri.html**, nhập **mật khẩu vừa đặt**, nhấn **Đăng nhập**. Bạn có thể tải/xóa/xem tài liệu và đánh dấu tệp nào được phép trả lời khách. Có nút **Đăng xuất**.

Bạn cũng có thể chạy bằng `CHAY_V5_WINDOWS.bat`, chương trình sẽ tự cài thư viện và khởi tạo cấu hình rồi chạy server.

**Nếu không muốn copy `.env` cũ:** copy `.env.example` thành `.env`, điền dòng `GEMINI_API_KEY=...` bằng key đang sử dụng, sau đó chạy 3 lệnh trên.

## 2. Cách đổi mật khẩu quản trị

Dừng server (`Ctrl+C`). Trong Terminal tại thư mục project chạy:

```bat
py tao_cau_hinh.py --change-password
py server.py
```

Khi đổi mật khẩu, phiên đăng nhập trước sẽ không còn hợp lệ sau khi khởi động lại server.

## 3. Kho tài liệu và quyền sử dụng

- **Đã giữ nguyên `knowledge/` từ ZIP bạn gửi**, bao gồm cơ sở dữ liệu và các tài liệu đã tải lên. Đừng xóa thư mục này nếu muốn giữ kiến thức chatbot đang dùng.
- Tài liệu **không được bật cho chatbot** không được gửi sang Gemini.
- Bật cho chatbot **chỉ với thông tin được phép công bố** (giá, thành phần công khai, lịch sử cửa hàng...); tránh bật công thức bí mật, thông tin khách hàng hoặc dữ liệu nội bộ.
- Các tệp TXT/DOCX/XLSX vẫn được xử lý trong `rag_engine.py`; Gemini chỉ nhận các đoạn được truy xuất phù hợp. Mặc dù **không hiện nguồn cho khách**, máy chủ vẫn dùng tài liệu như trước.

## 4. File có thể tự sửa

| File                                           | Nội dung                                                                        |
| ---------------------------------------------- | -------------------------------------------------------------------------------- |
| `index.html` + `styles.css`                | Giao diện khách; độ cao chat hiện khoảng **650 px** trên máy tính |
| `app.js`                                     | Chỉ gửi câu hỏi sang `/api/chat` (Gemini + RAG)                            |
| `data.js`                                    | Thông tin, ảnh, giá và mô tả bánh                                         |
| `server.py`                                  | Gemini/RAG + đăng nhập mật khẩu + phiên quản trị                         |
| `rag_engine.py`                              | Lưu/chia đoạn/tìm kiếm tài liệu                                           |
| `quan-tri.html`, `admin.js`, `admin.css` | Giao diện quản trị bằng mật khẩu                                           |
| `tao_cau_hinh.py`                            | Tạo/đổi mật khẩu và khóa phiên đăng nhập                              |
| `.env`                                       | API key và mã băm mật khẩu, KHÔNG đăng công khai                        |

## 5. Lưu ý bảo mật và triển khai

- Trang quản trị được mở qua URL riêng, **không còn liên kết trên footer dành cho khách**. Tuy vậy, **ẩn liên kết không phải là bảo mật**: các API quản trị yêu cầu đăng nhập bằng mật khẩu ở phía server.
- Đăng nhập dùng **cookie HTTP-only**, SameSite Strict, **CSRF token** cho thao tác thêm/xóa/sửa. Không lưu mật khẩu hoặc token quản trị vào JavaScript của trang.
- Có giới hạn số lần nhập sai mật khẩu. Nếu nhập sai quá nhiều, chờ 15 phút rồi thử lại.
- Các file bí mật `.env`, `knowledge/`, `.sqlite3` và mã Python không được phục vụ qua địa chỉ website.
- Đang chạy server Flask để trình diễn **trên máy cá nhân** (`127.0.0.1`). Để triển khai Internet thật cần **HTTPS + máy chủ WSGI an toàn** và đổi `COOKIE_SECURE=true` trong `.env`. Không mở Flask development server trực tiếp ra Internet.
- Nếu bạn đăng ZIP/code lên nơi công khai, **xóa hoặc sao lưu riêng `knowledge/`** vì chứa các tài liệu bạn đã tải lên. Không bao giờ đưa `.env` lên đó.

## 6. Xử lý lỗi thường gặp

- **Chưa có Gemini API key:** điền `.env` rồi khởi động lại `py server.py`.
- **Trang quản trị bảo chưa có mật khẩu:** chạy `py tao_cau_hinh.py`, khởi động lại server.
- **Nhập mật khẩu đúng nhưng vẫn bị từ chối:** kiểm tra bạn đã chạy `server.py` trong **thư mục project mới**, không phải V5 cũ; không chạy nhiều server cùng cổng.
- **Trả lời về tài liệu không đúng:** kiểm tra tài liệu đã bật **cho trợ lý sử dụng** và nội dung có chữ đọc được (không phải ảnh scan trong Word).
- **Gemini hết hạn mức:** 429; chờ hạn mức phục hồi hoặc kiểm tra Google AI Studio.
