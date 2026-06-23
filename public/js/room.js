(function () {
  // ── State ────────────────────────────────────────────────────
  const socket = io();
  const peers = {}; // socketId → { pc: RTCPeerConnection, userName: string }
  let localStream = null;
  let screenStream = null;
  let isMuted = false;
  let isCameraOff = false;
  let isScreenSharing = false;

  const roomId = window.location.pathname.split('/').pop();
  const userName = sessionStorage.getItem('meetUserName') || 'Guest';

  const ICE_CONFIG = {
    iceServers: [
      { urls: 'stun:stun.l.google.com:19302' },
      { urls: 'stun:stun1.l.google.com:19302' },
      { urls: 'stun:stun2.l.google.com:19302' },
    ],
  };

  // ── DOM refs ─────────────────────────────────────────────────
  const videoGrid      = document.getElementById('videoGrid');
  const muteBtn        = document.getElementById('muteBtn');
  const cameraBtn      = document.getElementById('cameraBtn');
  const screenBtn      = document.getElementById('screenBtn');
  const leaveBtn       = document.getElementById('leaveBtn');
  const copyLinkBtn    = document.getElementById('copyLinkBtn');
  const roomIdLabel    = document.getElementById('roomIdLabel');
  const participantCount = document.getElementById('participantCount');
  const overlay        = document.getElementById('overlay');
  const overlayMsg     = document.getElementById('overlayMsg');
  const micOnIcon      = document.getElementById('micOnIcon');
  const micOffIcon     = document.getElementById('micOffIcon');
  const camOnIcon      = document.getElementById('camOnIcon');
  const camOffIcon     = document.getElementById('camOffIcon');
  const screenOnIcon   = document.getElementById('screenOnIcon');
  const screenOffIcon  = document.getElementById('screenOffIcon');
  const muteLabel      = document.getElementById('muteLabel');
  const cameraLabel    = document.getElementById('cameraLabel');
  const screenLabel    = document.getElementById('screenLabel');

  // ── Init ─────────────────────────────────────────────────────
  roomIdLabel.textContent = roomId;
  document.title = `${roomId} — MeetNow`;
  showOverlay('Joining meeting…');

  async function init() {
    try {
      localStream = await navigator.mediaDevices.getUserMedia({
        video: { width: { ideal: 1280 }, height: { ideal: 720 }, facingMode: 'user' },
        audio: { echoCancellation: true, noiseSuppression: true },
      });
    } catch {
      // Fallback: audio only
      try {
        localStream = await navigator.mediaDevices.getUserMedia({ audio: true });
        isCameraOff = true;
      } catch {
        localStream = new MediaStream();
        isCameraOff = true;
        isMuted = true;
        showToast('No camera or microphone access — joining as viewer.');
      }
    }

    addVideoTile('local', localStream, userName, true);
    updateMuteUI();
    updateCameraUI();

    socket.emit('join-room', roomId, userName);
    hideOverlay();
  }

  init();

  // ── Socket events ────────────────────────────────────────────
  socket.on('existing-users', (users) => {
    users.forEach(({ userId, userName: peerName }) => {
      createAndSendOffer(userId, peerName);
    });
  });

  socket.on('user-connected', ({ userId, userName: peerName }) => {
    showToast(`${peerName} joined`);
  });

  socket.on('offer', async ({ offer, fromUserId, fromUserName }) => {
    const pc = createPeerConnection(fromUserId, fromUserName);
    await pc.setRemoteDescription(new RTCSessionDescription(offer));
    const answer = await pc.createAnswer();
    await pc.setLocalDescription(answer);
    socket.emit('answer', { answer, toUserId: fromUserId });
  });

  socket.on('answer', async ({ answer, fromUserId }) => {
    const peer = peers[fromUserId];
    if (peer) await peer.pc.setRemoteDescription(new RTCSessionDescription(answer));
  });

  socket.on('ice-candidate', async ({ candidate, fromUserId }) => {
    const peer = peers[fromUserId];
    if (peer) {
      try { await peer.pc.addIceCandidate(new RTCIceCandidate(candidate)); } catch {}
    }
  });

  socket.on('user-disconnected', (userId) => {
    const peer = peers[userId];
    if (peer) showToast(`${peer.userName} left`);
    removePeer(userId);
  });

  // ── WebRTC helpers ───────────────────────────────────────────
  async function createAndSendOffer(toUserId, toUserName) {
    const pc = createPeerConnection(toUserId, toUserName);
    const offer = await pc.createOffer();
    await pc.setLocalDescription(offer);
    socket.emit('offer', { offer, toUserId });
  }

  function createPeerConnection(userId, peerName) {
    const pc = new RTCPeerConnection(ICE_CONFIG);
    peers[userId] = { pc, userName: peerName };

    // Add local tracks (camera or screen)
    const tracksToSend = isScreenSharing && screenStream ? screenStream : localStream;
    if (tracksToSend) {
      tracksToSend.getTracks().forEach((track) => {
        pc.addTrack(track, tracksToSend);
      });
    }

    pc.onicecandidate = ({ candidate }) => {
      if (candidate) socket.emit('ice-candidate', { candidate, toUserId: userId });
    };

    pc.ontrack = ({ streams }) => {
      if (streams[0]) addVideoTile(userId, streams[0], peerName, false);
    };

    pc.onconnectionstatechange = () => {
      if (pc.connectionState === 'failed' || pc.connectionState === 'disconnected') {
        removePeer(userId);
      }
    };

    return pc;
  }

  function removePeer(userId) {
    if (peers[userId]) {
      peers[userId].pc.close();
      delete peers[userId];
    }
    removeVideoTile(userId);
    updateParticipantCount();
  }

  // ── Video tile management ────────────────────────────────────
  function addVideoTile(userId, stream, displayName, isLocal) {
    const existing = document.getElementById(`tile-${userId}`);
    if (existing) {
      existing.querySelector('video').srcObject = stream;
      return;
    }

    const tile = document.createElement('div');
    tile.className = 'video-tile';
    tile.id = `tile-${userId}`;

    const video = document.createElement('video');
    video.srcObject = stream;
    video.autoplay = true;
    video.playsInline = true;
    if (isLocal) video.muted = true;

    const avatar = document.createElement('div');
    avatar.className = 'avatar';

    const circle = document.createElement('div');
    circle.className = 'avatar-circle';
    circle.textContent = displayName.charAt(0).toUpperCase();

    const avatarName = document.createElement('div');
    avatarName.className = 'avatar-name';
    avatarName.textContent = displayName;

    avatar.appendChild(circle);
    avatar.appendChild(avatarName);

    const nameTag = document.createElement('div');
    nameTag.className = 'name-tag';
    nameTag.textContent = isLocal ? `${displayName} (You)` : displayName;

    const mutedBadge = document.createElement('div');
    mutedBadge.className = 'muted-badge';
    mutedBadge.innerHTML = `<svg width="14" height="14" viewBox="0 0 24 24" fill="none">
      <path d="M3 3l18 18M9 9v1a3 3 0 0 0 5.12 2.12M12 1a4 4 0 0 1 4 4v5M8 11a4 4 0 0 0 7.46 2" stroke="#fff" stroke-width="2" stroke-linecap="round"/>
      <path d="M19 11a7 7 0 0 1-1.2 3.9M16.7 16.7A7 7 0 0 1 5 11M12 19v4M8 23h8" stroke="#fff" stroke-width="2" stroke-linecap="round"/>
    </svg>`;

    tile.appendChild(video);
    tile.appendChild(avatar);
    tile.appendChild(nameTag);
    tile.appendChild(mutedBadge);

    videoGrid.appendChild(tile);
    updateGridLayout();
    updateParticipantCount();
  }

  function removeVideoTile(userId) {
    const tile = document.getElementById(`tile-${userId}`);
    if (tile) tile.remove();
    updateGridLayout();
    updateParticipantCount();
  }

  function updateGridLayout() {
    const count = videoGrid.children.length;
    videoGrid.setAttribute('data-count', String(count));
  }

  function updateParticipantCount() {
    const count = videoGrid.children.length;
    participantCount.textContent = `${count} participant${count !== 1 ? 's' : ''}`;
  }

  // ── Controls ─────────────────────────────────────────────────
  muteBtn.addEventListener('click', toggleMute);
  cameraBtn.addEventListener('click', toggleCamera);
  screenBtn.addEventListener('click', toggleScreenShare);
  leaveBtn.addEventListener('click', leaveRoom);
  copyLinkBtn.addEventListener('click', copyLink);

  function toggleMute() {
    isMuted = !isMuted;
    localStream.getAudioTracks().forEach((t) => (t.enabled = !isMuted));
    updateMuteUI();

    // Show muted badge on local tile
    const badge = document.querySelector('#tile-local .muted-badge');
    if (badge) badge.classList.toggle('visible', isMuted);
  }

  function updateMuteUI() {
    micOnIcon.classList.toggle('hidden', isMuted);
    micOffIcon.classList.toggle('hidden', !isMuted);
    muteLabel.textContent = isMuted ? 'Unmute' : 'Mute';
    muteBtn.classList.toggle('active', isMuted);
  }

  function toggleCamera() {
    isCameraOff = !isCameraOff;
    localStream.getVideoTracks().forEach((t) => (t.enabled = !isCameraOff));
    updateCameraUI();
  }

  function updateCameraUI() {
    camOnIcon.classList.toggle('hidden', isCameraOff);
    camOffIcon.classList.toggle('hidden', !isCameraOff);
    cameraLabel.textContent = isCameraOff ? 'Start video' : 'Stop video';
    cameraBtn.classList.toggle('active', isCameraOff);

    const localTile = document.getElementById('tile-local');
    if (localTile) localTile.classList.toggle('cam-off', isCameraOff);
  }

  async function toggleScreenShare() {
    if (isScreenSharing) {
      stopScreenShare();
    } else {
      await startScreenShare();
    }
  }

  async function startScreenShare() {
    try {
      screenStream = await navigator.mediaDevices.getDisplayMedia({
        video: { cursor: 'always' },
        audio: false,
      });
    } catch (e) {
      if (e.name !== 'NotAllowedError') showToast('Could not start screen sharing.');
      return;
    }

    const screenTrack = screenStream.getVideoTracks()[0];

    // Replace video track in all existing peer connections
    Object.values(peers).forEach(({ pc }) => {
      const sender = pc.getSenders().find((s) => s.track?.kind === 'video');
      if (sender) sender.replaceTrack(screenTrack).catch(() => {});
      else pc.addTrack(screenTrack, screenStream);
    });

    // Update local tile to show screen
    const localTile = document.getElementById('tile-local');
    if (localTile) {
      const localVideo = localTile.querySelector('video');
      const combined = new MediaStream([screenTrack, ...localStream.getAudioTracks()]);
      localVideo.srcObject = combined;
      localTile.classList.add('screen-share');
      localTile.querySelector('.name-tag').textContent = `${userName} (presenting)`;
    }

    isScreenSharing = true;
    updateScreenShareUI();

    // Browser's native "stop sharing" button
    screenTrack.addEventListener('ended', stopScreenShare);
  }

  function stopScreenShare() {
    if (!isScreenSharing) return;
    isScreenSharing = false;

    const cameraTrack = localStream.getVideoTracks()[0];

    Object.values(peers).forEach(({ pc }) => {
      const sender = pc.getSenders().find((s) => s.track?.kind === 'video');
      if (sender && cameraTrack) sender.replaceTrack(cameraTrack).catch(() => {});
    });

    // Restore local tile to camera
    const localTile = document.getElementById('tile-local');
    if (localTile) {
      localTile.querySelector('video').srcObject = localStream;
      localTile.classList.remove('screen-share');
      localTile.querySelector('.name-tag').textContent = `${userName} (You)`;
    }

    if (screenStream) {
      screenStream.getTracks().forEach((t) => t.stop());
      screenStream = null;
    }

    updateScreenShareUI();
    updateCameraUI();
  }

  function updateScreenShareUI() {
    screenOnIcon.classList.toggle('hidden', isScreenSharing);
    screenOffIcon.classList.toggle('hidden', !isScreenSharing);
    screenLabel.textContent = isScreenSharing ? 'Stop' : 'Present';
    screenBtn.classList.toggle('active', isScreenSharing);
  }

  function leaveRoom() {
    // Stop all media
    localStream?.getTracks().forEach((t) => t.stop());
    screenStream?.getTracks().forEach((t) => t.stop());
    Object.values(peers).forEach(({ pc }) => pc.close());
    socket.disconnect();
    window.location.href = '/';
  }

  async function copyLink() {
    const url = window.location.href;
    try {
      await navigator.clipboard.writeText(url);
      showToast('Meeting link copied to clipboard');
    } catch {
      showToast(`Share this link: ${url}`);
    }
  }

  // ── Helpers ───────────────────────────────────────────────────
  function showToast(msg, duration = 3000) {
    const toast = document.getElementById('toast');
    toast.textContent = msg;
    toast.classList.remove('hidden');
    clearTimeout(toast._timer);
    toast._timer = setTimeout(() => toast.classList.add('hidden'), duration);
  }

  function showOverlay(msg) {
    overlayMsg.textContent = msg;
    overlay.classList.remove('hidden');
  }

  function hideOverlay() {
    overlay.classList.add('hidden');
  }

  // ── Keyboard shortcuts ───────────────────────────────────────
  document.addEventListener('keydown', (e) => {
    if (e.target.tagName === 'INPUT') return;
    if (e.key === 'd') toggleMute();
    if (e.key === 'e') toggleCamera();
    if (e.key === 'Escape' && isScreenSharing) stopScreenShare();
  });
})();
