const express = require('express');
const http = require('http');
const { Server } = require('socket.io');
const path = require('path');
require('dotenv').config();
const cookieParser = require('cookie-parser');
const { OAuth2Client } = require('google-auth-library');
const jwt = require('jsonwebtoken');
const db = require('./db');

const app = express();
const server = http.createServer(app);

// Auth Setup
const GOOGLE_CLIENT_ID = process.env.GOOGLE_CLIENT_ID;
const JWT_SECRET = process.env.JWT_SECRET || 'syncbeats_super_secret_key_2026'; // Fallback for dev
const client = new OAuth2Client(GOOGLE_CLIENT_ID);
const io = new Server(server, {
  cors: { origin: '*' }
});

const PORT = process.env.PORT || 3000;

// Middleware
app.use(express.json());
app.use(cookieParser());

// Serve static files
app.use(express.static(path.join(__dirname, 'public')));

// ==== API Routes ====

// Config route for frontend
app.get('/api/config', (req, res) => {
  res.json({ clientId: GOOGLE_CLIENT_ID });
});

// Middleware to verify JWT
const authenticateUser = (req, res, next) => {
  const token = req.cookies.auth_token;
  if (!token) return res.status(401).json({ error: 'Unauthorized' });
  try {
    const decoded = jwt.verify(token, JWT_SECRET);
    req.user = decoded;
    next();
  } catch (err) {
    res.status(401).json({ error: 'Invalid token' });
  }
};

// Verify Google Token and Login
app.post('/api/auth/google', async (req, res) => {
  try {
    const { credential } = req.body;
    const ticket = await client.verifyIdToken({
      idToken: credential,
      audience: GOOGLE_CLIENT_ID,
    });
    const payload = ticket.getPayload();
    const { sub: googleId, email, name, picture } = payload;

    // Check if user exists, or insert
    db.get('SELECT id FROM users WHERE google_id = ?', [googleId], (err, row) => {
      if (err) return res.status(500).json({ error: 'Database error' });

      let userId;
      if (row) {
        // User exists, just sign token
        userId = row.id;
        signAndSendToken(res, userId, googleId, email, name, picture);
      } else {
        // Insert new user
        db.run(
          'INSERT INTO users (google_id, email, name, picture) VALUES (?, ?, ?, ?)',
          [googleId, email, name, picture],
          function (err) {
            if (err) return res.status(500).json({ error: 'Database error' });
            userId = this.lastID;
            signAndSendToken(res, userId, googleId, email, name, picture);
          }
        );
      }
    });
  } catch (err) {
    console.error('Google Auth Error:', err);
    res.status(401).json({ error: 'Authentication failed' });
  }
});

function signAndSendToken(res, id, googleId, email, name, picture) {
  const token = jwt.sign({ id, googleId, email, name, picture }, JWT_SECRET, { expiresIn: '7d' });
  res.cookie('auth_token', token, {
    httpOnly: true,
    secure: process.env.NODE_ENV === 'production',
    sameSite: 'lax',
    maxAge: 7 * 24 * 60 * 60 * 1000 // 7 days
  });
  res.json({ success: true, user: { id, email, name, picture } });
}

// Get Current User
app.get('/api/me', authenticateUser, (req, res) => {
  res.json({ user: req.user });
});

// Logout
app.post('/api/auth/logout', (req, res) => {
  res.clearCookie('auth_token');
  res.json({ success: true });
});

// Get Playlist
app.get('/api/playlist', authenticateUser, (req, res) => {
  db.get('SELECT playlist_data FROM playlists WHERE user_id = ?', [req.user.id], (err, row) => {
    if (err) return res.status(500).json({ error: 'Database error' });
    if (row && row.playlist_data) {
      try {
        res.json({ playlist: JSON.parse(row.playlist_data) });
      } catch (e) {
        res.json({ playlist: [] });
      }
    } else {
      res.json({ playlist: [] });
    }
  });
});

// Save Playlist
app.post('/api/playlist', authenticateUser, (req, res) => {
  const { playlist } = req.body;
  if (!Array.isArray(playlist)) return res.status(400).json({ error: 'Invalid playlist data' });

  const playlistStr = JSON.stringify(playlist);

  db.run(
    'INSERT INTO playlists (user_id, playlist_data) VALUES (?, ?) ON CONFLICT(user_id) DO UPDATE SET playlist_data = ?',
    [req.user.id, playlistStr, playlistStr],
    (err) => {
      if (err) return res.status(500).json({ error: 'Database error' });
      res.json({ success: true });
    }
  );
});

// Room state storage
const rooms = new Map();

function generateRoomCode() {
  const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  let code = '';
  for (let i = 0; i < 6; i++) {
    code += chars.charAt(Math.floor(Math.random() * chars.length));
  }
  return code;
}

io.on('connection', (socket) => {
  console.log(`✨ User connected: ${socket.id}`);

  // Create a room
  socket.on('create-room', (callback) => {
    let roomCode = generateRoomCode();
    while (rooms.has(roomCode)) {
      roomCode = generateRoomCode();
    }

    rooms.set(roomCode, {
      host: socket.id,
      guest: null,
      playlist: [],
      currentIndex: -1,
      isPlaying: false,
      currentTime: 0
    });

    socket.join(roomCode);
    socket.roomCode = roomCode;
    socket.isHost = true;

    console.log(`🎵 Room created: ${roomCode}`);
    callback({ success: true, roomCode });
  });

  // Join a room
  socket.on('join-room', (roomCode, callback) => {
    const code = roomCode.toUpperCase().trim();
    const room = rooms.get(code);

    if (!room) {
      return callback({ success: false, error: 'Room not found. Check the code and try again.' });
    }
    if (room.guest) {
      return callback({ success: false, error: 'Room is full. Only two listeners per room.' });
    }

    room.guest = socket.id;
    socket.join(code);
    socket.roomCode = code;
    socket.isHost = false;

    console.log(`💕 ${socket.id} joined room: ${code}`);
    io.to(room.host).emit('partner-joined');

    callback({
      success: true,
      roomCode: code,
      state: {
        playlist: room.playlist,
        currentIndex: room.currentIndex,
        isPlaying: room.isPlaying,
        currentTime: room.currentTime
      }
    });
  });

  // Add video to playlist
  socket.on('add-to-playlist', (videoData, callback) => {
    if (!socket.roomCode) return;
    const room = rooms.get(socket.roomCode);
    if (!room) return;

    room.playlist.push(videoData);
    const index = room.playlist.length - 1;

    // Broadcast to everyone in room (including sender for confirmation)
    io.to(socket.roomCode).emit('playlist-updated', room.playlist);
    console.log(`➕ Added "${videoData.title}" to ${socket.roomCode}`);

    // If it's the first video, auto-play it
    if (room.playlist.length === 1) {
      room.currentIndex = 0;
      room.isPlaying = true;
      room.currentTime = 0;
      io.to(socket.roomCode).emit('sync-video-change', { index: 0 });
    }

    if (callback) callback({ success: true, index });
  });

  // Remove from playlist
  socket.on('remove-from-playlist', (index) => {
    if (!socket.roomCode) return;
    const room = rooms.get(socket.roomCode);
    if (!room || index < 0 || index >= room.playlist.length) return;

    room.playlist.splice(index, 1);

    // Adjust current index
    if (index < room.currentIndex) {
      room.currentIndex--;
    } else if (index === room.currentIndex) {
      // Current video removed
      if (room.playlist.length === 0) {
        room.currentIndex = -1;
        room.isPlaying = false;
      } else if (room.currentIndex >= room.playlist.length) {
        room.currentIndex = room.playlist.length - 1;
      }
      io.to(socket.roomCode).emit('sync-video-change', { index: room.currentIndex });
    }

    io.to(socket.roomCode).emit('playlist-updated', room.playlist);
    io.to(socket.roomCode).emit('sync-current-index', { index: room.currentIndex });
    console.log(`➖ Removed track #${index} from ${socket.roomCode}`);
  });

  // Sync: Play
  socket.on('sync-play', (data) => {
    if (!socket.roomCode) return;
    const room = rooms.get(socket.roomCode);
    if (room) {
      room.isPlaying = true;
      room.currentTime = data.currentTime || 0;
      socket.to(socket.roomCode).emit('sync-play', { currentTime: data.currentTime });
    }
  });

  // Sync: Pause
  socket.on('sync-pause', (data) => {
    if (!socket.roomCode) return;
    const room = rooms.get(socket.roomCode);
    if (room) {
      room.isPlaying = false;
      room.currentTime = data.currentTime || 0;
      socket.to(socket.roomCode).emit('sync-pause', { currentTime: data.currentTime });
    }
  });

  // Sync: Seek
  socket.on('sync-seek', (data) => {
    if (!socket.roomCode) return;
    const room = rooms.get(socket.roomCode);
    if (room) {
      room.currentTime = data.currentTime || 0;
      socket.to(socket.roomCode).emit('sync-seek', { currentTime: data.currentTime });
    }
  });

  // Sync: Video change (play a specific playlist item)
  socket.on('sync-video-change', (data) => {
    if (!socket.roomCode) return;
    const room = rooms.get(socket.roomCode);
    if (room) {
      room.currentIndex = data.index;
      room.currentTime = 0;
      room.isPlaying = true;
      socket.to(socket.roomCode).emit('sync-video-change', { index: data.index });
    }
  });

  // Disconnect
  socket.on('disconnect', () => {
    console.log(`👋 User disconnected: ${socket.id}`);
    if (socket.roomCode) {
      const room = rooms.get(socket.roomCode);
      if (room) {
        socket.to(socket.roomCode).emit('partner-left');
        if (socket.isHost) {
          rooms.delete(socket.roomCode);
          console.log(`🗑️  Room ${socket.roomCode} deleted (host left)`);
        } else {
          room.guest = null;
        }
      }
    }
  });
});

server.listen(PORT, () => {
  console.log(`\n  🎧 SyncBeats is running!\n  🌐 Open http://localhost:${PORT}\n`);
});
