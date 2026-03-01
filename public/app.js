/* ===========================
   SyncBeats v2 — YouTube Sync
   =========================== */

// ---- DOM Elements ----
const $ = id => document.getElementById(id);
const landingPage = $('landingPage');
const playerPage = $('playerPage');
const createRoomBtn = $('createRoomBtn');
const joinRoomBtn = $('joinRoomBtn');
const roomCodeInput = $('roomCodeInput');
const joinError = $('joinError');
const displayRoomCode = $('displayRoomCode');
const copyCodeBtn = $('copyCodeBtn');
const connectionStatus = $('connectionStatus');
const trackTitle = $('trackTitle');
const videoUrlInput = $('videoUrlInput');
const addVideoBtn = $('addVideoBtn');
const urlError = $('urlError');
const playlistItems = $('playlistItems');
const playlistEmpty = $('playlistEmpty');
const playlistCount = $('playlistCount');
const savePlaylistBtn = $('savePlaylistBtn');
const loadPlaylistBtn = $('loadPlaylistBtn');
const toast = $('toast');

// Auth DOM
const googleBtnContainer = $('googleBtnContainer');
const userProfile = $('userProfile');
const userAvatar = $('userAvatar');
const userName = $('userName');
const logoutBtn = $('logoutBtn');

// ---- State ----
let player = null;           // YouTube IFrame player
let playerReady = false;
let playlist = [];           // [{videoId, title, thumbnail}, ...]
let currentIndex = -1;
let ignoreStateChange = false; // prevent sync echo loops
let seekDebounce = null;
let currentUser = null;      // Currently logged in user

// ---- Socket.io ----
const socket = io();

// ---- Auth Logic ----
async function checkAuthStatus() {
    try {
        const res = await fetch('/api/me');
        if (res.ok) {
            const data = await res.json();
            currentUser = data.user;
            updateAuthUI();
        } else {
            initGoogleAuth();
        }
    } catch (err) {
        initGoogleAuth();
    }
}

async function initGoogleAuth() {
    try {
        const res = await fetch('/api/config');
        const { clientId } = await res.json();

        if (clientId) {
            // Need to wait for google library to load if it hasn't
            const checkGoogle = setInterval(() => {
                if (window.google && window.google.accounts) {
                    clearInterval(checkGoogle);
                    google.accounts.id.initialize({
                        client_id: clientId,
                        callback: handleGoogleLogin
                    });
                    google.accounts.id.renderButton(
                        googleBtnContainer,
                        { theme: 'outline', size: 'large', shape: 'pill' }
                    );
                    updateAuthUI();
                }
            }, 100);
        }
    } catch (err) {
        console.error('Failed to init Google Auth', err);
    }
}

async function handleGoogleLogin(response) {
    try {
        const res = await fetch('/api/auth/google', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ credential: response.credential })
        });

        const data = await res.json();
        if (data.success) {
            currentUser = data.user;
            updateAuthUI();
            showToast(`Welcome back, ${currentUser.name.split(' ')[0]}! 👋`);
        }
    } catch (err) {
        console.error('Login failed', err);
        showToast('Login failed. Please try again.');
    }
}

logoutBtn.addEventListener('click', async () => {
    try {
        await fetch('/api/auth/logout', { method: 'POST' });
        currentUser = null;
        updateAuthUI();
        showToast('Logged out successfully');
    } catch (err) {
        console.error('Logout error', err);
    }
});

function updateAuthUI() {
    if (currentUser) {
        googleBtnContainer.classList.add('hidden');
        userProfile.classList.remove('hidden');
        userAvatar.src = currentUser.picture;
        userName.textContent = currentUser.name;
    } else {
        googleBtnContainer.classList.remove('hidden');
        userProfile.classList.add('hidden');
    }
}

// ---- Background Animation ----
function createFloatingHearts() {
    const container = $('bgAnimation');
    const hearts = ['💜', '🎵', '♪', '💕', '🎶', '✨'];
    for (let i = 0; i < 15; i++) {
        const el = document.createElement('span');
        el.className = 'floating-heart';
        el.textContent = hearts[Math.floor(Math.random() * hearts.length)];
        el.style.left = Math.random() * 100 + '%';
        el.style.animationDelay = Math.random() * 8 + 's';
        el.style.animationDuration = (6 + Math.random() * 6) + 's';
        el.style.fontSize = (0.8 + Math.random() * 0.8) + 'rem';
        container.appendChild(el);
    }
}
createFloatingHearts();

// ---- Page Navigation ----
function showPage(page) {
    document.querySelectorAll('.page').forEach(p => p.classList.remove('active'));
    page.classList.add('active');
}

// ---- Toast ----
let toastTimer;
function showToast(msg) {
    toast.textContent = msg;
    toast.classList.add('show');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => toast.classList.remove('show'), 3000);
}

// ---- YouTube URL Parsing ----
function extractVideoId(url) {
    if (!url) return null;
    url = url.trim();

    // Standard: youtube.com/watch?v=ID
    let match = url.match(/[?&]v=([a-zA-Z0-9_-]{11})/);
    if (match) return match[1];

    // Short: youtu.be/ID
    match = url.match(/youtu\.be\/([a-zA-Z0-9_-]{11})/);
    if (match) return match[1];

    // Embed: youtube.com/embed/ID
    match = url.match(/youtube\.com\/embed\/([a-zA-Z0-9_-]{11})/);
    if (match) return match[1];

    // Shorts: youtube.com/shorts/ID
    match = url.match(/youtube\.com\/shorts\/([a-zA-Z0-9_-]{11})/);
    if (match) return match[1];

    // Music: music.youtube.com/watch?v=ID
    match = url.match(/music\.youtube\.com\/watch\?v=([a-zA-Z0-9_-]{11})/);
    if (match) return match[1];

    // Just a video ID?
    match = url.match(/^([a-zA-Z0-9_-]{11})$/);
    if (match) return match[1];

    return null;
}

// ---- YouTube IFrame API ----
function loadYouTubeAPI() {
    return new Promise((resolve) => {
        if (window.YT && window.YT.Player) {
            resolve();
            return;
        }
        const tag = document.createElement('script');
        tag.src = 'https://www.youtube.com/iframe_api';
        document.head.appendChild(tag);
        window.onYouTubeIframeAPIReady = resolve;
    });
}

async function initPlayer() {
    await loadYouTubeAPI();

    // Clear the placeholder
    const wrapper = document.querySelector('.video-wrapper');
    wrapper.innerHTML = '<div id="ytplayer"></div>';

    player = new YT.Player('ytplayer', {
        height: '100%',
        width: '100%',
        playerVars: {
            autoplay: 0,
            controls: 1,
            rel: 0,
            modestbranding: 1,
            fs: 1,
            playsinline: 1
        },
        events: {
            onReady: () => {
                playerReady = true;
                console.log('YouTube player ready');
            },
            onStateChange: onPlayerStateChange
        }
    });
}

function onPlayerStateChange(event) {
    if (ignoreStateChange) return;

    const state = event.data;

    if (state === YT.PlayerState.PLAYING) {
        socket.emit('sync-play', { currentTime: player.getCurrentTime() });
    } else if (state === YT.PlayerState.PAUSED) {
        socket.emit('sync-pause', { currentTime: player.getCurrentTime() });
    } else if (state === YT.PlayerState.ENDED) {
        // Auto-play next
        if (currentIndex < playlist.length - 1) {
            playVideoAt(currentIndex + 1, true);
        }
    }
}

// Monitor seeking via polling (YouTube API doesn't have a seek event)
let lastKnownTime = 0;
setInterval(() => {
    if (!player || !playerReady) return;
    try {
        const currentTime = player.getCurrentTime();
        const state = player.getPlayerState();

        if (state === YT.PlayerState.PLAYING || state === YT.PlayerState.PAUSED) {
            // Detect user seeking (big jump in time)
            const diff = Math.abs(currentTime - lastKnownTime);
            if (diff > 2 && !ignoreStateChange) {
                clearTimeout(seekDebounce);
                seekDebounce = setTimeout(() => {
                    socket.emit('sync-seek', { currentTime: player.getCurrentTime() });
                }, 300);
            }
        }
        lastKnownTime = currentTime;
    } catch (e) {
        // player might not be initialized yet
    }
}, 500);

function playVideoAt(index, emit = false) {
    if (index < 0 || index >= playlist.length) return;
    currentIndex = index;
    const video = playlist[index];

    if (playerReady && player.loadVideoById) {
        ignoreStateChange = true;
        player.loadVideoById(video.videoId);
        setTimeout(() => { ignoreStateChange = false; }, 1000);
    }

    trackTitle.textContent = video.title;
    renderPlaylist();

    if (emit) {
        socket.emit('sync-video-change', { index });
    }
}

// ---- Fetch Video Info ----
async function getVideoInfo(videoId) {
    // Use oEmbed API for title (no API key needed)
    try {
        const res = await fetch(`https://noembed.com/embed?url=https://www.youtube.com/watch?v=${videoId}`);
        const data = await res.json();
        return {
            videoId,
            title: data.title || 'Unknown Video',
            thumbnail: `https://img.youtube.com/vi/${videoId}/mqdefault.jpg`
        };
    } catch {
        return {
            videoId,
            title: 'YouTube Video',
            thumbnail: `https://img.youtube.com/vi/${videoId}/mqdefault.jpg`
        };
    }
}

// ---- Playlist Rendering ----
function renderPlaylist() {
    // Clear items except empty state
    const items = playlistItems.querySelectorAll('.playlist-item');
    items.forEach(i => i.remove());

    playlistEmpty.style.display = playlist.length === 0 ? 'block' : 'none';
    playlistCount.textContent = `${playlist.length} video${playlist.length !== 1 ? 's' : ''}`;

    playlist.forEach((video, i) => {
        const el = document.createElement('div');
        el.className = 'playlist-item' + (i === currentIndex ? ' active' : '');
        el.innerHTML = `
      <span class="playlist-item-num">${i === currentIndex ? '▶' : (i + 1)}</span>
      <img class="playlist-item-thumb" src="${video.thumbnail}" alt="" loading="lazy">
      <div class="playlist-item-info">
        <div class="playlist-item-title" title="${video.title}">${video.title}</div>
      </div>
      <button class="playlist-item-delete" title="Remove" data-index="${i}">
        <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><line x1="18" y1="6" x2="6" y2="18"/><line x1="6" y1="6" x2="18" y2="18"/></svg>
      </button>
    `;

        // Click to play
        el.addEventListener('click', (e) => {
            if (e.target.closest('.playlist-item-delete')) return;
            playVideoAt(i, true);
        });

        // Delete button
        el.querySelector('.playlist-item-delete').addEventListener('click', (e) => {
            e.stopPropagation();
            socket.emit('remove-from-playlist', i);
        });

        playlistItems.appendChild(el);
    });
}

// ---- Add Video ----
addVideoBtn.addEventListener('click', addVideo);
videoUrlInput.addEventListener('keydown', (e) => {
    if (e.key === 'Enter') addVideo();
});

async function addVideo() {
    const url = videoUrlInput.value.trim();
    urlError.textContent = '';

    if (!url) {
        urlError.textContent = 'Please paste a YouTube link';
        return;
    }

    const videoId = extractVideoId(url);
    if (!videoId) {
        urlError.textContent = 'Invalid YouTube link. Try a youtube.com or youtu.be URL';
        return;
    }

    addVideoBtn.disabled = true;
    addVideoBtn.querySelector('span').textContent = 'Adding...';

    const info = await getVideoInfo(videoId);

    socket.emit('add-to-playlist', info, (res) => {
        addVideoBtn.disabled = false;
        addVideoBtn.querySelector('span').textContent = 'Add';
        videoUrlInput.value = '';

        if (res && res.success) {
            showToast(`Added "${info.title}" 🎵`);
        }
    });
}

// ---- Room Actions ----
createRoomBtn.addEventListener('click', () => {
    createRoomBtn.disabled = true;
    createRoomBtn.querySelector('span').textContent = 'Creating...';

    socket.emit('create-room', (res) => {
        createRoomBtn.disabled = false;
        createRoomBtn.querySelector('span').textContent = 'Create Room';

        if (res.success) {
            enterRoom(res.roomCode);
            showToast('Room created! Share the code with your partner 💜');
        }
    });
});

joinRoomBtn.addEventListener('click', () => {
    const code = roomCodeInput.value.trim();
    if (!code) {
        joinError.textContent = 'Please enter a room code';
        return;
    }

    joinRoomBtn.disabled = true;
    joinError.textContent = '';

    socket.emit('join-room', code, (res) => {
        joinRoomBtn.disabled = false;

        if (res.success) {
            enterRoom(res.roomCode);
            showToast('Connected with your partner! 💕');

            // Apply existing state
            if (res.state) {
                playlist = res.state.playlist || [];
                currentIndex = res.state.currentIndex;
                renderPlaylist();

                if (currentIndex >= 0 && currentIndex < playlist.length) {
                    // Give player a moment to initialize
                    setTimeout(() => playVideoAt(currentIndex, false), 1500);
                }
            }

            updateConnectionUI(true);
        } else {
            joinError.textContent = res.error;
        }
    });
});

roomCodeInput.addEventListener('keydown', (e) => {
    if (e.key === 'Enter') joinRoomBtn.click();
});

async function enterRoom(code) {
    displayRoomCode.textContent = code;
    showPage(playerPage);
    await initPlayer();
}

// Copy code
copyCodeBtn.addEventListener('click', () => {
    const code = displayRoomCode.textContent;
    navigator.clipboard.writeText(code).then(() => {
        showToast('Room code copied! 📋');
    }).catch(() => {
        const ta = document.createElement('textarea');
        ta.value = code;
        document.body.appendChild(ta);
        ta.select();
        document.execCommand('copy');
        document.body.removeChild(ta);
        showToast('Room code copied! 📋');
    });
});

// ---- Connection Status ----
function updateConnectionUI(connected) {
    const dot = connectionStatus.querySelector('.status-dot');
    const text = connectionStatus.querySelector('.status-text');
    if (connected) {
        dot.className = 'status-dot connected';
        text.textContent = 'Partner connected 💕';
    } else {
        dot.className = 'status-dot disconnected';
        text.textContent = 'Partner disconnected';
    }
}

// ---- Socket Sync Events ----
socket.on('partner-joined', () => {
    updateConnectionUI(true);
    showToast('Your partner has joined! 💕');
});

socket.on('partner-left', () => {
    updateConnectionUI(false);
    showToast('Your partner disconnected 😢');
});

socket.on('playlist-updated', (newPlaylist) => {
    playlist = newPlaylist;
    renderPlaylist();
});

socket.on('sync-current-index', (data) => {
    currentIndex = data.index;
    renderPlaylist();
});

socket.on('sync-play', (data) => {
    if (!player || !playerReady) return;
    ignoreStateChange = true;
    if (Math.abs(player.getCurrentTime() - data.currentTime) > 1.5) {
        player.seekTo(data.currentTime, true);
    }
    player.playVideo();
    setTimeout(() => { ignoreStateChange = false; }, 500);
});

socket.on('sync-pause', (data) => {
    if (!player || !playerReady) return;
    ignoreStateChange = true;
    player.seekTo(data.currentTime, true);
    player.pauseVideo();
    setTimeout(() => { ignoreStateChange = false; }, 500);
});

socket.on('sync-seek', (data) => {
    if (!player || !playerReady) return;
    ignoreStateChange = true;
    player.seekTo(data.currentTime, true);
    setTimeout(() => { ignoreStateChange = false; }, 500);
});

socket.on('sync-video-change', (data) => {
    if (data.index >= 0 && data.index < playlist.length) {
        playVideoAt(data.index, false);
    }
});

// ---- Personal Playlist (Database) ----
savePlaylistBtn.addEventListener('click', async () => {
    if (playlist.length === 0) {
        showToast('No videos to save');
        return;
    }

    if (!currentUser) {
        showToast('Please login to save your playlist');
        return;
    }

    try {
        const res = await fetch('/api/playlist', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ playlist })
        });

        if (res.ok) {
            showToast(`Saved ${playlist.length} video${playlist.length > 1 ? 's' : ''} to your playlist 💾`);
        } else {
            showToast('Failed to save playlist');
        }
    } catch (err) {
        showToast('Error saving playlist');
    }
});

loadPlaylistBtn.addEventListener('click', async () => {
    if (!currentUser) {
        showToast('Please login to load your playlist');
        return;
    }

    try {
        const res = await fetch('/api/playlist');
        if (!res.ok) {
            showToast('Failed to load playlist');
            return;
        }

        const data = await res.json();
        const videos = data.playlist;

        if (!Array.isArray(videos) || videos.length === 0) {
            showToast('Saved playlist is empty');
            return;
        }

        // Add all saved videos to room
        let added = 0;
        videos.forEach(video => {
            socket.emit('add-to-playlist', video, () => {
                added++;
                if (added === videos.length) {
                    showToast(`Loaded ${added} video${added > 1 ? 's' : ''} from your playlist 🎵`);
                }
            });
        });
    } catch (err) {
        showToast('Error loading saved playlist');
    }
});

// ---- Init ----
renderPlaylist();
checkAuthStatus();
