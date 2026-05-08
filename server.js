// ==================== server.js (Cloud Ready) ====================
const express = require('express');
const http = require('http');
const { Server } = require('socket.io');
const os = require('os');
const path = require('path');

const app = express();
const server = http.createServer(app);

// Cấu hình Socket.IO với giới hạn file 50MB
const io = new Server(server, {
  maxHttpBufferSize: 50 * 1024 * 1024,
  pingTimeout: 60000,
  pingInterval: 25000,
  cors: {
    origin: "*",  // Cho phép mọi nguồn truy cập (có thể giới hạn lại nếu cần)
    methods: ["GET", "POST"]
  }
});

// Tin tưởng proxy để lấy IP thật (quan trọng trên cloud)
app.set('trust proxy', true);

// Phục vụ file tĩnh từ thư mục hiện tại
app.use(express.static(__dirname));

// Route chính
app.get('/', (req, res) => {
  res.sendFile(path.join(__dirname, 'index.html'));
});

// Lưu thông tin thiết bị
const connectedDevices = {};

// Hàm lấy IP nội bộ của server (chỉ hiển thị nếu chạy local)
function getLocalIP() {
  const interfaces = os.networkInterfaces();
  for (const name of Object.keys(interfaces)) {
    for (const iface of interfaces[name]) {
      if (iface.family === 'IPv4' && !iface.internal) {
        return iface.address;
      }
    }
  }
  return '127.0.0.1';
}

// Lấy IP thực của client (đã qua proxy)
function getClientIP(socket) {
  // Lấy từ header x-forwarded-for (nếu có) hoặc từ handshake
  const forwarded = socket.handshake.headers['x-forwarded-for'];
  if (forwarded) return forwarded.split(',')[0].trim();
  return socket.handshake.address.replace('::ffff:', '');
}

// Broadcast danh sách thiết bị cho tất cả
function broadcastDeviceList() {
  const list = {};
  for (const [sid, info] of Object.entries(connectedDevices)) {
    list[sid] = { name: info.name, ip: info.ip };
  }
  io.emit('device-list', list);
}

// Socket.IO connection
io.on('connection', (socket) => {
  const clientIP = getClientIP(socket);
  const defaultName = 'Thiết bị ' + socket.id.substring(0, 4);

  connectedDevices[socket.id] = {
    name: defaultName,
    ip: clientIP,
  };

  console.log(`🟢 Kết nối: ${defaultName} - IP: ${clientIP}`);

  socket.emit('welcome', { yourIP: clientIP, yourId: socket.id });
  socket.broadcast.emit('device-joined', {
    id: socket.id,
    name: defaultName,
    ip: clientIP,
  });
  broadcastDeviceList();

  // Đổi tên
  socket.on('update-name', (data) => {
    if (data.name && data.name.trim().length >= 2) {
      connectedDevices[socket.id].name = data.name.trim();
      io.emit('device-name-changed', { id: socket.id, name: data.name.trim() });
      broadcastDeviceList();
    }
  });

  // Gửi text đến thiết bị cụ thể
  socket.on('send-text', (data) => {
    const { targetId, content, senderName } = data;
    if (targetId && connectedDevices[targetId] && content) {
      io.to(targetId).emit('receive-text', {
        senderId: socket.id,
        senderName: senderName || connectedDevices[socket.id]?.name,
        content: content,
        broadcast: false,
      });
    }
  });

  // Gửi text quảng bá
  socket.on('broadcast-text', (data) => {
    const { content, senderName } = data;
    if (content) {
      socket.broadcast.emit('receive-text', {
        senderId: socket.id,
        senderName: senderName || connectedDevices[socket.id]?.name,
        content: content,
        broadcast: true,
      });
    }
  });

  // Gửi file đến thiết bị cụ thể
  socket.on('send-file', (data) => {
    const { targetId, fileName, fileSize, fileType, data: fileData, isImage, senderName } = data;
    if (targetId && connectedDevices[targetId] && fileData) {
      io.to(targetId).emit('receive-file', {
        senderId: socket.id,
        senderName: senderName || connectedDevices[socket.id]?.name,
        fileName, fileSize, fileType,
        data: fileData,
        isImage: isImage || false,
        broadcast: false,
      });
    }
  });

  // Gửi file quảng bá
  socket.on('broadcast-file', (data) => {
    const { fileName, fileSize, fileType, data: fileData, isImage, senderName } = data;
    if (fileData) {
      socket.broadcast.emit('receive-file', {
        senderId: socket.id,
        senderName: senderName || connectedDevices[socket.id]?.name,
        fileName, fileSize, fileType,
        data: fileData,
        isImage: isImage || false,
        broadcast: true,
      });
    }
  });

  socket.on('disconnect', () => {
    const info = connectedDevices[socket.id];
    console.log(`🔴 Mất kết nối: ${info?.name}`);
    const name = info?.name || 'Unknown';
    delete connectedDevices[socket.id];
    io.emit('device-left', { id: socket.id, name: name });
    broadcastDeviceList();
  });
});

// Khởi động server
const PORT = process.env.PORT || 3000;
server.listen(PORT, '0.0.0.0', () => {
  console.log(`✅ Server đang chạy trên cổng ${PORT}`);
  console.log(`🌐 Local: http://localhost:${PORT}`);
  console.log(`📡 IP nội bộ (nếu có): http://${getLocalIP()}:${PORT}`);
});