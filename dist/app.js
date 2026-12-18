const video = document.querySelector('#camera');
const toggleButton = document.querySelector('#toggle-camera');
const flipButton = document.querySelector('#flip-camera');
const placeholder = document.querySelector('#placeholder');
const status = document.querySelector('#status');
const frameStatus = document.querySelector('#frame-status');
const liveDot = document.querySelector('#live-dot');
const frameMode = document.querySelector('#frame-mode');
const filterCount = document.querySelector('#filter-count');
const filterButtons = [...document.querySelectorAll('[data-filter]')];

let stream = null;
let facingMode = 'environment';
let requestId = 0;

function showStopped(message = 'Camera stopped.') {
  video.className = '';
  video.srcObject = null;
  placeholder.classList.remove('hidden');
  toggleButton.textContent = 'Start camera';
  toggleButton.disabled = false;
  flipButton.disabled = true;
  frameStatus.textContent = 'STANDBY';
  liveDot.classList.remove('on');
  status.textContent = message;
}

function stopCamera() {
  requestId += 1;
  if (stream) stream.getTracks().forEach(track => track.stop());
  stream = null;
  showStopped();
}

async function startCamera() {
  if (!window.isSecureContext) {
    showStopped('Camera access needs HTTPS (or localhost on this device).');
    return;
  }
  if (!navigator.mediaDevices?.getUserMedia) {
    showStopped('This browser does not support camera access.');
    return;
  }
  const currentRequest = ++requestId;
  toggleButton.disabled = true;
  flipButton.disabled = true;
  status.textContent = 'Requesting camera access…';
  try {
    const nextStream = await navigator.mediaDevices.getUserMedia({
      audio: false,
      video: { facingMode: { ideal: facingMode } }
    });
    if (currentRequest !== requestId) {
      nextStream.getTracks().forEach(track => track.stop());
      return;
    }
    if (stream) stream.getTracks().forEach(track => track.stop());
    stream = nextStream;
    video.srcObject = stream;
    await video.play();
    video.classList.add('ready');
    placeholder.classList.add('hidden');
    toggleButton.textContent = 'Stop camera';
    toggleButton.disabled = false;
    flipButton.disabled = false;
    frameStatus.textContent = 'LIVE SIGNAL';
    liveDot.classList.add('on');
    status.textContent = 'Camera is live. Try a color signal below.';
    stream.getVideoTracks()[0]?.addEventListener('ended', () => {
      if (stream === nextStream) stopCamera();
    });
  } catch (error) {
    if (currentRequest !== requestId) return;
    if (stream) stream.getTracks().forEach(track => track.stop());
    stream = null;
    const messages = {
      NotAllowedError: 'Camera permission was denied. Allow access in your browser settings and try again.',
      NotFoundError: 'No camera was found on this device.',
      NotReadableError: 'The camera is busy in another app. Close it and try again.',
      OverconstrainedError: 'This camera setting is unavailable. Try flipping the camera.'
    };
    showStopped(messages[error.name] || `Could not start the camera: ${error.message || error.name}`);
  }
}

toggleButton.addEventListener('click', () => stream ? stopCamera() : startCamera());
flipButton.addEventListener('click', async () => {
  facingMode = facingMode === 'environment' ? 'user' : 'environment';
  if (stream) stream.getTracks().forEach(track => track.stop());
  stream = null;
  await startCamera();
});

filterButtons.forEach((button, index) => button.addEventListener('click', () => {
  const filter = button.dataset.filter;
  filterButtons.forEach(item => {
    const active = item === button;
    item.classList.toggle('active', active);
    item.setAttribute('aria-pressed', String(active));
  });
  video.className = `${video.classList.contains('ready') ? 'ready ' : ''}${filter === 'normal' ? '' : filter}`.trim();
  frameMode.textContent = filter.toUpperCase();
  filterCount.textContent = `${String(index + 1).padStart(2, '0')} / 04`;
}));

window.addEventListener('pagehide', stopCamera);
