(function () {
  const userNameInput = document.getElementById('userName');
  const roomCodeInput = document.getElementById('roomCode');
  const createBtn = document.getElementById('createBtn');
  const joinBtn = document.getElementById('joinBtn');

  // Restore saved name
  const savedName = sessionStorage.getItem('meetUserName');
  if (savedName) userNameInput.value = savedName;

  function getName() {
    return userNameInput.value.trim();
  }

  function saveName(name) {
    sessionStorage.setItem('meetUserName', name);
  }

  function showToast(msg, duration = 3000) {
    const toast = document.getElementById('toast');
    toast.textContent = msg;
    toast.classList.remove('hidden');
    clearTimeout(toast._timer);
    toast._timer = setTimeout(() => toast.classList.add('hidden'), duration);
  }

  function goToRoom(roomId) {
    window.location.href = `/room/${roomId}`;
  }

  createBtn.addEventListener('click', async () => {
    const name = getName();
    if (!name) {
      showToast('Please enter your name first.');
      userNameInput.focus();
      return;
    }
    saveName(name);
    createBtn.disabled = true;
    createBtn.textContent = 'Creating…';
    try {
      const res = await fetch('/api/room/new');
      const { roomId } = await res.json();
      goToRoom(roomId);
    } catch {
      showToast('Could not create meeting. Try again.');
      createBtn.disabled = false;
      createBtn.innerHTML = `
        <svg width="18" height="18" viewBox="0 0 24 24" fill="none">
          <path d="M12 5v14M5 12h14" stroke="currentColor" stroke-width="2.5" stroke-linecap="round"/>
        </svg>
        New Meeting`;
    }
  });

  joinBtn.addEventListener('click', () => {
    const name = getName();
    const code = roomCodeInput.value.trim();
    if (!name) {
      showToast('Please enter your name first.');
      userNameInput.focus();
      return;
    }
    if (!code) {
      showToast('Please enter a meeting code.');
      roomCodeInput.focus();
      return;
    }
    saveName(name);
    goToRoom(code);
  });

  roomCodeInput.addEventListener('keydown', (e) => {
    if (e.key === 'Enter') joinBtn.click();
  });

  userNameInput.addEventListener('keydown', (e) => {
    if (e.key === 'Enter') createBtn.click();
  });
})();
