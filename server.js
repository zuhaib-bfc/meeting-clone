const express = require('express');
const http = require('http');
const { Server } = require('socket.io');
const path = require('path');
const { v4: uuidv4 } = require('uuid');

const app = express();
const server = http.createServer(app);
const io = new Server(server, {
  cors: { origin: '*' }
});

app.use(express.json());
app.use(express.static(path.join(__dirname, 'public')));

// rooms: Map<roomId, Map<socketId, { userName }>>
const rooms = new Map();

app.get('/api/room/new', (req, res) => {
  const roomId = uuidv4().slice(0, 8);
  res.json({ roomId });
});

app.get('/api/room/:roomId/exists', (req, res) => {
  res.json({ exists: rooms.has(req.params.roomId) });
});

app.get('/room/:roomId', (req, res) => {
  res.sendFile(path.join(__dirname, 'public', 'room.html'));
});

io.on('connection', (socket) => {
  let currentRoom = null;

  socket.on('join-room', (roomId, userName) => {
    currentRoom = roomId;
    socket.join(roomId);

    if (!rooms.has(roomId)) {
      rooms.set(roomId, new Map());
    }

    const room = rooms.get(roomId);

    // Collect existing users before adding the new one
    const existingUsers = [];
    room.forEach((user, socketId) => {
      existingUsers.push({ userId: socketId, userName: user.userName });
    });

    room.set(socket.id, { userName });

    // Tell the new joiner who's already here
    socket.emit('existing-users', existingUsers);

    // Notify others that someone new joined
    socket.to(roomId).emit('user-connected', { userId: socket.id, userName });
  });

  // Relay WebRTC signaling messages to the intended peer
  socket.on('offer', ({ offer, toUserId }) => {
    const room = currentRoom && rooms.get(currentRoom);
    const fromUserName = room?.get(socket.id)?.userName ?? 'Unknown';
    io.to(toUserId).emit('offer', { offer, fromUserId: socket.id, fromUserName });
  });

  socket.on('answer', ({ answer, toUserId }) => {
    io.to(toUserId).emit('answer', { answer, fromUserId: socket.id });
  });

  socket.on('ice-candidate', ({ candidate, toUserId }) => {
    io.to(toUserId).emit('ice-candidate', { candidate, fromUserId: socket.id });
  });

  socket.on('disconnect', () => {
    if (!currentRoom) return;
    const room = rooms.get(currentRoom);
    if (room) {
      room.delete(socket.id);
      if (room.size === 0) rooms.delete(currentRoom);
    }
    socket.to(currentRoom).emit('user-disconnected', socket.id);
  });
});

const PORT = process.env.PORT || 3000;
server.listen(PORT, () => {
  console.log(`Server running on http://localhost:${PORT}`);
});
