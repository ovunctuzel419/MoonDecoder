import { prepareGlyphs, decodeLine, makeInkMask } from './ocr-core.mjs';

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
const scanButton = document.querySelector('#scan-line');
const uploadInput = document.querySelector('#upload-image');
const scanPreview = document.querySelector('#scan-preview');
const ocrOutput = document.querySelector('#ocr-output');
const ocrNote = document.querySelector('#ocr-note');
const settings = ['ink-mode', 'glyph-pitch', 'glyph-count', 'start-shift', 'height-shift'].map(id => document.getElementById(id));

let stream = null;
let facingMode = 'environment';
let requestId = 0;
let glyphsPromise = null;
let hasCapture = false;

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

async function decodeCapture() {
  if (!hasCapture) return;
  ocrOutput.textContent = 'Reading…';
  ocrNote.textContent = 'Comparing overlapping glyphs on this device.';
  await new Promise(resolve => requestAnimationFrame(resolve));
  try {
    const glyphs = await loadGlyphs();
    const image = scanPreview.getContext('2d', { willReadFrequently: true }).getImageData(0, 0, 851, 67);
    const ink = makeInkMask(image, settings[0].value);
    const result = decodeLine(image, glyphs, {
      mode: settings[0].value,
      pitch: Number(settings[1].value) || 23.25,
      count: Number(settings[2].value) || undefined,
      startX: ink.bounds ? ink.bounds.minX - 2 + (Number(settings[3].value) || 0) : undefined,
      baselineY: ink.bounds ? ink.bounds.maxY + 1 + (Number(settings[4].value) || 0) : undefined
    });
    ocrOutput.textContent = result.text || 'No glyphs found';
    ocrNote.textContent = result.text ? `${result.count} character positions · adjust spacing and shifts if the boxes drift.` : result.message;
  } catch (error) {
    ocrOutput.textContent = 'Could not scan this image';
    ocrNote.textContent = error.message || String(error);
  }
}

function captureCameraLine() {
  if (!video.videoWidth || !video.videoHeight) return;
  const rect = video.getBoundingClientRect();
  const scale = Math.max(rect.width / video.videoWidth, rect.height / video.videoHeight);
  const visibleWidth = rect.width / scale;
  const visibleLeft = (video.videoWidth - visibleWidth) / 2;
  const visibleTop = (video.videoHeight - rect.height / scale) / 2;
  const bandHeight = visibleWidth * 67 / 851;
  const guideY = visibleTop + rect.height * 0.62 / scale;
  const bandTop = Math.max(0, Math.min(video.videoHeight - bandHeight, guideY - bandHeight * 0.87));
  const context = scanPreview.getContext('2d', { willReadFrequently: true });
  context.drawImage(video, visibleLeft, bandTop, visibleWidth, bandHeight, 0, 0, 851, 67);
  hasCapture = true;
  decodeCapture();
}

function showStopped(message = 'Camera stopped.') {
  video.className = '';
  video.srcObject = null;
  placeholder.classList.remove('hidden');
  toggleButton.textContent = 'Start camera';
  toggleButton.disabled = false;
  flipButton.disabled = true;
  scanButton.disabled = true;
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
    scanButton.disabled = false;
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

scanButton.addEventListener('click', captureCameraLine);
uploadInput.addEventListener('change', async () => {
  const file = uploadInput.files?.[0];
  if (!file) return;
  try {
    const bitmap = await createImageBitmap(file);
    const context = scanPreview.getContext('2d', { willReadFrequently: true });
    context.drawImage(bitmap, 0, 0, bitmap.width, bitmap.height, 0, 0, 851, 67);
    bitmap.close();
    hasCapture = true;
    decodeCapture();
  } catch (error) {
    ocrOutput.textContent = 'Could not open image';
    ocrNote.textContent = error.message || String(error);
  }
});
settings.forEach(input => input.addEventListener('change', decodeCapture));
