# SyncBeats 🎧💜
Link - https://syncbeats-27ay.onrender.com/

SyncBeats is a real-time synchronized music/video listening application designed for couples and friends. Paste a YouTube link, and listen together in perfect sync, no matter the distance.

<img width="1912" height="876" alt="image" src="https://github.com/user-attachments/assets/ec8a88ee-5bbf-4e02-a977-871d0f460666" />


## ✨ Features

- 🔗 **YouTube Integration**: Support for all YouTube URLs (Standard, Music, Shorts).
- 🔄 **Real-time Synchronization**: Play, Pause, and Seek events are synced instantly via WebSockets.
- 📜 **Shared Playlist**: Add multiple videos to a queue that everyone in the room can see and manage.
- 💾 **Personal Playlist**: Save your favorite tracks to your browser's local storage and load them in any session.
- 🎨 **Premium Aesthetic**: Modern dark-themed UI with glassmorphism, floating animations, and a responsive layout.
- 📱 **Mobile Friendly**: Works perfectly on desktops, tablets, and smartphones.

## 🚀 Getting Started

### Prerequisites
- [Node.js](https://nodejs.org/) (v16 or higher)
- npm (comes with Node)

### Installation
1. Clone the repository:
   ```bash
   git clone https://github.com/Shelbybosss/SyncBeats.git
   cd SyncBeats
   ```
2. Install dependencies:
   ```bash
   npm install
   ```
3. Start the server:
   ```bash
   npm start
   ```
4. Open your browser and go to `http://localhost:3000`.

## 🛠️ Tech Stack

- **Backend**: Node.js, Express, Socket.io
- **Frontend**: HTML5, Vanilla CSS, JavaScript
- **API**: YouTube IFrame Player API

## 🌐 Deployment

This app is optimized for deployment on platforms that support WebSockets:
- **Render** (Recommended)
- **Railway**
- **Fly.io**

*Note: Standard serverless platforms like Vercel/Netlify may have issues with persistent Socket.io connections.*

## 📄 License
This project is open-source and available under the MIT License.

---
Built with 💜 for music lovers everywhere.
