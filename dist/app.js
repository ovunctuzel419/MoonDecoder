import { prepareGlyphs, decodeLine, makeInkMask } from './ocr-core.mjs';

const video = document.querySelector('#camera');
const frame = document.querySelector('#camera-frame');
const placeholder = document.querySelector('#placeholder');
const status = document.querySelector('#status');
const liveLabel = document.querySelector('#live-label');
const retryButton = document.querySelector('#retry-camera');
const scanButton = document.querySelector('#scan-line');
const slotRow = document.querySelector('#slot-row');
const slotCountLabel = document.querySelector('#slot-count');
const fewerButton = document.querySelector('#fewer-slots');
const moreButton = document.querySelector('#more-slots');
const scanPreview = document.querySelector('#scan-preview');
const ocrOutput = document.querySelector('#ocr-output');
const ocrNote = document.querySelector('#ocr-note');

const CAPTURE_WIDTH = 851;
const CAPTURE_HEIGHT = 67;
const SLOT_MARGIN = 0.025;
let slotCount = 34;
let stream = null;
let requestId = 0;
let glyphsPromise = null;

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

function positionSlots() {
  const bandHeight = frame.clientWidth * CAPTURE_HEIGHT / CAPTURE_WIDTH;
  slotRow.style.height = `${bandHeight}px`;
  slotRow.style.top = `${frame.clientHeight * 0.62 - bandHeight * 0.87}px`;
}

async function loadGlyphs() {
  if (!glyphsPromise) glyphsPromise = (async () => {
    const images = {};
    await Promise.all([..."ABCDEFGHIJKLMNOPQRSTUVWXYZ"].map(async letter => {
      const image = new Image();
      image.src = `./glyphs/${letter}.png`;
      await image.decode();
      const canvas = document.createElement('canvas');
      canvas.width = image.naturalWidth;
      canvas.height = image.naturalHeight;
      const context = canvas.getContext('2d', { willReadFrequently: true });
      context.drawImage(image, 0, 0);
      images[letter] = context.getImageData(0, 0, canvas.width, canvas.height);
    }));
    return prepareGlyphs(images);
  })();
  return glyphsPromise;
}

async function scanLine() {
  if (!stream || !video.videoWidth || !video.videoHeight) return;
  scanButton.disabled = true;
  ocrOutput.textContent = 'Reading…';
  ocrNote.textContent = '';
  await new Promise(resolve => requestAnimationFrame(resolve));
  try {
    const rect = video.getBoundingClientRect();
    const scale = Math.max(rect.width / video.videoWidth, rect.height / video.videoHeight);
    const visibleWidth = rect.width / scale;
    const visibleLeft = (video.videoWidth - visibleWidth) / 2;
    const visibleTop = (video.videoHeight - rect.height / scale) / 2;
    const bandHeight = visibleWidth * CAPTURE_HEIGHT / CAPTURE_WIDTH;
    const guideY = visibleTop + rect.height * 0.62 / scale;
    const bandTop = Math.max(0, Math.min(video.videoHeight - bandHeight, guideY - bandHeight * 0.87));
    const context = scanPreview.getContext('2d', { willReadFrequently: true });
    context.drawImage(video, visibleLeft, bandTop, visibleWidth, bandHeight, 0, 0, CAPTURE_WIDTH, CAPTURE_HEIGHT);
    const image = context.getImageData(0, 0, CAPTURE_WIDTH, CAPTURE_HEIGHT);
    const glyphs = await loadGlyphs();
    const ink = makeInkMask(image, 'green');
    const pitch = CAPTURE_WIDTH * (1 - SLOT_MARGIN * 2) / slotCount;
    const startX = CAPTURE_WIDTH * SLOT_MARGIN + pitch / 2;
    const result = decodeLine(image, glyphs, {
      mode: 'green', pitch, startX, count: slotCount,
      baselineY: ink.bounds ? ink.bounds.maxY + 1 : undefined
    });
    ocrOutput.textContent = result.text || 'No glyphs found';
    ocrNote.textContent = result.text ? '' : result.message;
  } catch (error) {
    ocrOutput.textContent = 'Could not scan this line';
    ocrNote.textContent = error.message || String(error);
  } finally {
    scanButton.disabled = !stream;
  }
}

function stopCamera() {
  requestId++;
  if (stream) stream.getTracks().forEach(track => track.stop());
  stream = null;
  video.srcObject = null;
  video.classList.remove('ready');
  scanButton.disabled = true;
  liveLabel.textContent = 'OFFLINE';
  liveLabel.classList.remove('on');
}

async function startCamera() {
  if (stream) return;
  const currentRequest = ++requestId;
  retryButton.hidden = true;
  placeholder.textContent = 'Opening camera…';
  placeholder.classList.remove('hidden');
  status.textContent = 'Allow camera access when prompted.';
  const fallbackTimer = setTimeout(() => {
    if (currentRequest !== requestId || video.classList.contains('ready')) return;
    placeholder.textContent = 'Tap below to open the camera';
    status.textContent = 'The automatic camera request is taking too long.';
    retryButton.textContent = 'Open camera';
    retryButton.hidden = false;
  }, 3500);
  try {
    if (!window.isSecureContext || !navigator.mediaDevices?.getUserMedia) {
      throw new Error('Camera access requires HTTPS and a supported browser.');
    }
    const nextStream = await navigator.mediaDevices.getUserMedia({
      audio: false,
      video: { facingMode: { ideal: 'environment' } }
    });
    if (currentRequest !== requestId) {
      nextStream.getTracks().forEach(track => track.stop());
      return;
    }
    stream = nextStream;
    video.srcObject = stream;
    await video.play();
    clearTimeout(fallbackTimer);
    video.classList.add('ready');
    placeholder.classList.add('hidden');
    scanButton.disabled = false;
    liveLabel.textContent = 'LIVE';
    liveLabel.classList.add('on');
    status.textContent = 'Align one character per box, then scan.';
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
      NotAllowedError: 'Camera access was denied. Allow it in your browser settings, then retry.',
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
scanButton.addEventListener('click', scanLine);
retryButton.addEventListener('click', async () => {
  if (!stream) return startCamera();
  try {
    await video.play();
    video.classList.add('ready');
    placeholder.classList.add('hidden');
    retryButton.hidden = true;
    scanButton.disabled = false;
    liveLabel.textContent = 'LIVE';
    liveLabel.classList.add('on');
    status.textContent = 'Align one character per box, then scan.';
  } catch (error) {
    status.textContent = error.message || 'Could not play the camera feed.';
  }
});
window.addEventListener('pagehide', stopCamera);
window.addEventListener('pageshow', event => { if (event.persisted) startCamera(); });
updateSlots();
startCamera();
if ('ResizeObserver' in window) new ResizeObserver(positionSlots).observe(frame);
else window.addEventListener('resize', positionSlots);
