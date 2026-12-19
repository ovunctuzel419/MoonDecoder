const video = document.querySelector('#camera');
const frame = document.querySelector('#camera-frame');
const placeholder = document.querySelector('#placeholder');
const status = document.querySelector('#status');
const liveLabel = document.querySelector('#live-label');
const retryButton = document.querySelector('#retry-camera');
const slotRow = document.querySelector('#slot-row');
const slotCountLabel = document.querySelector('#slot-count');
const fewerButton = document.querySelector('#fewer-slots');
const moreButton = document.querySelector('#more-slots');
const scanPreview = document.querySelector('#scan-preview');
const ocrOutput = document.querySelector('#ocr-output');
const ocrNote = document.querySelector('#ocr-note');

const CAPTURE_WIDTH = 851;
const API_BASE = location.hostname === 'ovunctuzel419.github.io'
  ? 'https://magazine-ecology-plain-reserve.trycloudflare.com' : '';
const captureHeight = () => Math.min(300, Math.max(67, Math.round(67 * 34 / slotCount)));
let slotCount = 5;
let stream = null;
let requestId = 0;
let sending = false;

function positionSlots() {
  const height = frame.clientWidth * captureHeight() / CAPTURE_WIDTH;
  slotRow.style.height = `${height}px`;
  slotRow.style.top = `${frame.clientHeight * 0.62 - height * 0.87}px`;
}

function updateSlots() {
  slotCountLabel.textContent = slotCount;
  fewerButton.disabled = slotCount <= 3;
  moreButton.disabled = slotCount >= 50;
  slotRow.replaceChildren(...Array.from({ length: slotCount }, () => {
    const slot = document.createElement('span');
    slot.className = 'slot';
    slot.style.width = `${100 / slotCount}%`;
    return slot;
  }));
  positionSlots();
}

function captureStrip() {
  const rect = video.getBoundingClientRect();
  const scale = Math.max(rect.width / video.videoWidth, rect.height / video.videoHeight);
  const visibleWidth = rect.width / scale;
  const visibleLeft = (video.videoWidth - visibleWidth) / 2;
  const visibleTop = (video.videoHeight - rect.height / scale) / 2;
  const bandHeight = visibleWidth * captureHeight() / CAPTURE_WIDTH;
  const guideY = visibleTop + rect.height * 0.62 / scale;
  const bandTop = Math.max(0, Math.min(video.videoHeight - bandHeight, guideY - bandHeight * 0.87));
  const context = scanPreview.getContext('2d');
  scanPreview.height = captureHeight();
  context.drawImage(video, visibleLeft, bandTop, visibleWidth, bandHeight, 0, 0, CAPTURE_WIDTH, scanPreview.height);
  return new Promise(resolve => scanPreview.toBlob(resolve, 'image/png'));
}

async function sendCrop() {
  if (sending || !stream || !video.videoWidth || document.hidden) return;
  sending = true;
  try {
    const crop = await captureStrip();
    if (!crop) throw new Error('Could not capture the camera line.');
    const response = await fetch(`${API_BASE}/api/decode?count=${slotCount}`, {
      method: 'POST', body: crop, headers: { 'Content-Type': 'image/png' }
    });
    const result = await response.json();
    if (!response.ok) throw new Error(result.error || `Server error ${response.status}`);
    ocrOutput.textContent = result.text;
    ocrNote.textContent = `Updated in ${(result.milliseconds / 1000).toFixed(1)} seconds`;
    status.textContent = 'Streaming aligned crops to the PC.';
  } catch (error) {
    status.textContent = `Decoder unavailable: ${error.message || error}`;
  } finally {
    sending = false;
  }
}

function stopCamera() {
  requestId++;
  if (stream) stream.getTracks().forEach(track => track.stop());
  stream = null;
  video.srcObject = null;
  video.classList.remove('ready');
  liveLabel.textContent = 'OFFLINE';
  liveLabel.classList.remove('on');
}

function showLive() {
  video.classList.add('ready');
  placeholder.classList.add('hidden');
  retryButton.hidden = true;
  liveLabel.textContent = 'LIVE';
  liveLabel.classList.add('on');
  status.textContent = 'Streaming aligned crops to the PC.';
  sendCrop();
}

async function startCamera() {
  if (stream) return;
  const currentRequest = ++requestId;
  retryButton.hidden = true;
  placeholder.textContent = 'Opening camera…';
  placeholder.classList.remove('hidden');
  const fallbackTimer = setTimeout(() => {
    if (currentRequest !== requestId || video.classList.contains('ready')) return;
    placeholder.textContent = 'Tap below to open the camera';
    retryButton.textContent = 'Open camera';
    retryButton.hidden = false;
  }, 3500);
  try {
    if (!window.isSecureContext || !navigator.mediaDevices?.getUserMedia) {
      throw new Error('Camera access requires HTTPS and a supported browser.');
    }
    const nextStream = await navigator.mediaDevices.getUserMedia({
      audio: false, video: { facingMode: { ideal: 'environment' } }
    });
    if (currentRequest !== requestId) {
      nextStream.getTracks().forEach(track => track.stop());
      return;
    }
    stream = nextStream;
    video.srcObject = stream;
    await video.play();
    clearTimeout(fallbackTimer);
    showLive();
    nextStream.getVideoTracks()[0]?.addEventListener('ended', () => {
      if (stream === nextStream) {
        stopCamera();
        placeholder.textContent = 'Camera disconnected';
        placeholder.classList.remove('hidden');
        retryButton.hidden = false;
      }
    });
  } catch (error) {
    clearTimeout(fallbackTimer);
    if (currentRequest !== requestId) return;
    stopCamera();
    const messages = {
      NotAllowedError: 'Camera access was denied. Allow it in browser settings, then retry.',
      NotFoundError: 'No camera was found on this device.',
      NotReadableError: 'The camera is busy in another app.'
    };
    const message = messages[error.name] || error.message || 'Could not open the camera.';
    placeholder.textContent = message;
    status.textContent = message;
    retryButton.hidden = false;
  }
}

fewerButton.addEventListener('click', () => { slotCount = Math.max(3, slotCount - 1); updateSlots(); });
moreButton.addEventListener('click', () => { slotCount = Math.min(50, slotCount + 1); updateSlots(); });
retryButton.addEventListener('click', async () => {
  if (!stream) return startCamera();
  try { await video.play(); showLive(); }
  catch (error) { status.textContent = error.message || 'Could not play the camera feed.'; }
});
window.addEventListener('pagehide', stopCamera);
window.addEventListener('pageshow', event => { if (event.persisted) startCamera(); });
updateSlots();
startCamera();
if ('ResizeObserver' in window) new ResizeObserver(positionSlots).observe(frame);
else window.addEventListener('resize', positionSlots);
setInterval(sendCrop, 500);
