/* ==========================================================================
   SOLARIS TRANSCRIPTION CONSOLE — KINETIC & ACOUSTIC ENGINE
   Pure Vanilla ES Module • Zero Build • Web Audio API • 60 FPS Canvas Physics
   ========================================================================== */

// --- DOM Elements ---
const canvas = document.getElementById('vinylCanvas');
const ctx = canvas.getContext('2d');
const vinylDisc = document.getElementById('vinylDisc');
const strobeLamp = document.getElementById('strobeLamp');
const tonearm = document.getElementById('tonearmAssembly');
const cueLever = document.getElementById('cueLever');
const speedButtons = document.querySelectorAll('.speed-btn');
const pitchSlider = document.getElementById('pitchSlider');
const pitchReadout = document.getElementById('pitchReadout');
const trackTitle = document.getElementById('activeTrackTitle');
const baroReadout = document.getElementById('baroReadout');
const altReadout = document.getElementById('altReadout');
const statusLed = document.getElementById('needleStatusLed');
const statusTag = document.getElementById('needleStatusTag');
const statusSub = document.getElementById('needleStatusSub');

// --- State Machine ---
const state = {
  powerOn: true,
  targetRpm: 33.33,
  currentRpm: 0,
  pitchOffset: 0,
  rotationAngle: 0,
  armAngle: 0,          // 0 deg = rest, 16 deg = outer rim, 36 deg = locked groove
  isArmDragging: false,
  isCueDown: false,
  isStylusOnRecord: false,
  activeBandIndex: -1,
  strobePhase: 0,
  isScratching: false,
  lastPointerAngle: 0,
};

// --- Atmospheric Sound & Band Manifest ---
const BANDS = [
  {
    name: 'BAND I — TROPOSPHERIC JETSTREAM',
    minAngle: 15,
    maxAngle: 21,
    alt: '11,200 M',
    baro: '0.226 hPa',
    baseFreq: 82.4, // Low wind rumble (E2)
    toneType: 'sine',
    noiseFilterFreq: 320
  },
  {
    name: 'BAND II — OZONE VORTEX',
    minAngle: 21.1,
    maxAngle: 28,
    alt: '24,600 M',
    baro: '0.082 hPa',
    baseFreq: 146.8, // Resonant mid atmospheric hum (D3)
    toneType: 'triangle',
    noiseFilterFreq: 750
  },
  {
    name: 'BAND III — MESOSPHERIC IONIZATION',
    minAngle: 28.1,
    maxAngle: 34,
    alt: '52,400 M',
    baro: '0.011 hPa',
    baseFreq: 220.0, // High shimmer (A3)
    toneType: 'sawtooth',
    noiseFilterFreq: 1800
  },
  {
    name: 'LOCKED GROOVE — AURORAL LOOP',
    minAngle: 34.1,
    maxAngle: 38,
    alt: '85,000 M',
    baro: '0.001 hPa',
    baseFreq: 110.0,
    toneType: 'sine',
    noiseFilterFreq: 400
  }
];

// --- Web Audio Synthesizer (Procedural Analog Sound) ---
let audioCtx = null;
let masterGain = null;
let crackleNode = null;
let atmosphericOsc = null;
let atmosphericGain = null;
let noiseFilter = null;
let audioInitialized = false;

function initAudio() {
  if (audioInitialized) return;
  const AudioContext = window.AudioContext || window.webkitAudioContext;
  audioCtx = new AudioContext();

  // Master output
  masterGain = audioCtx.createGain();
  masterGain.gain.setValueAtTime(0.7, audioCtx.currentTime);
  masterGain.connect(audioCtx.destination);

  // 1. Procedural Vinyl Surface Noise & Dust Crackle
  const bufferSize = audioCtx.sampleRate * 2;
  const noiseBuffer = audioCtx.createBuffer(1, bufferSize, audioCtx.sampleRate);
  const output = noiseBuffer.getChannelData(0);

  for (let i = 0; i < bufferSize; i++) {
    const white = Math.random() * 2 - 1;
    // Sparse random high-amplitude pops (vinyl dust)
    const isPop = Math.random() > 0.9985;
    output[i] = (white * 0.05) + (isPop ? (Math.random() * 2 - 1) * 0.45 : 0);
  }

  crackleNode = audioCtx.createBufferSource();
  crackleNode.buffer = noiseBuffer;
  crackleNode.loop = true;

  noiseFilter = audioCtx.createBiquadFilter();
  noiseFilter.type = 'bandpass';
  noiseFilter.frequency.value = 800;
  noiseFilter.Q.value = 1.2;

  const crackleGain = audioCtx.createGain();
  crackleGain.gain.setValueAtTime(0, audioCtx.currentTime);

  crackleNode.connect(noiseFilter);
  noiseFilter.connect(crackleGain);
  crackleGain.connect(masterGain);
  crackleNode.start();

  // 2. Continuous Atmospheric Drone Oscillator
  atmosphericOsc = audioCtx.createOscillator();
  atmosphericOsc.type = 'sine';
  atmosphericOsc.frequency.setValueAtTime(110, audioCtx.currentTime);

  atmosphericGain = audioCtx.createGain();
  atmosphericGain.gain.setValueAtTime(0, audioCtx.currentTime);

  atmosphericOsc.connect(atmosphericGain);
  atmosphericGain.connect(masterGain);
  atmosphericOsc.start();

  audioCtx._crackleGain = crackleGain;
  audioInitialized = true;
}

// Gentle needle drop impact pop
function playNeedleDropSound() {
  if (!audioCtx) return;
  const osc = audioCtx.createOscillator();
  const popGain = audioCtx.createGain();
  osc.type = 'triangle';
  osc.frequency.setValueAtTime(90, audioCtx.currentTime);
  osc.frequency.exponentialRampToValueAtTime(25, audioCtx.currentTime + 0.09);

  popGain.gain.setValueAtTime(0.5, audioCtx.currentTime);
  popGain.gain.exponentialRampToValueAtTime(0.001, audioCtx.currentTime + 0.1);

  osc.connect(popGain);
  popGain.connect(masterGain);
  osc.start();
  osc.stop(audioCtx.currentTime + 0.1);
}

// --- High-DPI Canvas Setup for Vinyl Sheen ---
function resizeCanvas() {
  const rect = canvas.getBoundingClientRect();
  const dpr = Math.min(window.devicePixelRatio || 1, 2);
  canvas.width = rect.width * dpr;
  canvas.height = rect.height * dpr;
  ctx.scale(dpr, dpr);
}
window.addEventListener('resize', resizeCanvas);
resizeCanvas();

// --- 60 FPS Render Loop: Anisotropic Light Sheen & Physics ---
function renderFrame() {
  const w = canvas.getBoundingClientRect().width;
  const h = canvas.getBoundingClientRect().height;
  const cx = w / 2;
  const cy = h / 2;
  const radius = w / 2;

  // Clear canvas
  ctx.clearRect(0, 0, w, h);

  // Platter Rotational Physics (Target RPM with inertia)
  const effectiveTarget = state.powerOn ? state.targetRpm * (1 + state.pitchOffset / 100) : 0;
  state.currentRpm += (effectiveTarget - state.currentRpm) * 0.035;

  // Update rotation angle (60 FPS step)
  const angleDelta = (state.currentRpm * 360) / (60 * 60);
  state.rotationAngle = (state.rotationAngle + angleDelta) % 360;

  // Apply continuous rotation to physical vinyl disc & record label
  vinylDisc.style.transform = `rotate(${state.rotationAngle}deg)`;

  // Draw Dynamic Dual-Bowtie Light Reflection (Anisotropic Sheen)
  if (w > 0) {
    ctx.save();
    ctx.translate(cx, cy);

    // Light reflection shifts slightly with angular speed and rotation
    const sheenAngle = (state.rotationAngle * 0.15) * (Math.PI / 180);
    ctx.rotate(sheenAngle);

    // Dual conical reflection lobes
    const grad = ctx.createConicalGradient ? ctx.createConicalGradient(0, 0, 0) : null;
    
    // Fallback radial-wedge gradient
    const sheenIntensity = Math.min(0.22, 0.08 + (state.currentRpm / 78) * 0.12);

    for (let lobe = 0; lobe < 2; lobe++) {
      ctx.beginPath();
      ctx.moveTo(0, 0);
      const startA = lobe * Math.PI + Math.PI / 4;
      const endA = startA + Math.PI / 3.5;
      ctx.arc(0, 0, radius * 0.94, startA, endA);
      ctx.closePath();

      const radGrad = ctx.createRadialGradient(0, 0, radius * 0.35, 0, 0, radius);
      radGrad.addColorStop(0, `rgba(255, 255, 255, ${sheenIntensity * 1.5})`);
      radGrad.addColorStop(0.6, `rgba(210, 225, 255, ${sheenIntensity})`);
      radGrad.addColorStop(1, 'rgba(255, 255, 255, 0)');

      ctx.fillStyle = radGrad;
      ctx.fill();
    }
    ctx.restore();
  }

  // Strobe Lamp Stroboscopic Pulse
  if (state.currentRpm > 1) {
    state.strobePhase += state.currentRpm * 0.1;
    const pulse = 0.5 + Math.sin(state.strobePhase) * 0.5;
    strobeLamp.querySelector('.strobe-prism').style.opacity = (0.4 + pulse * 0.6).toFixed(2);
  } else {
    strobeLamp.querySelector('.strobe-prism').style.opacity = '0.15';
  }

  // Tonearm Auto-Advance if Stylus is Playing on Vinyl
  if (state.isStylusOnRecord && state.currentRpm > 5 && !state.isArmDragging) {
    // Advance needle inwards slowly
    state.armAngle += 0.0018 * (state.currentRpm / 33.33);

    // Stop at innermost locked groove limit
    if (state.armAngle > 37.5) {
      state.armAngle = 36.8 + Math.sin(Date.now() * 0.004) * 0.2; // loop rhythm
    }
    tonearm.style.transform = `rotate(${state.armAngle}deg)`;
    evaluateNeedlePosition();
  }

  requestAnimationFrame(renderFrame);
}

// --- Evaluate Needle Status & Audio Frequency Mapping ---
function evaluateNeedlePosition() {
  const onDisc = state.armAngle >= 14 && state.armAngle <= 38;
  const isDown = state.isCueDown;

  if (onDisc && isDown) {
    if (!state.isStylusOnRecord) {
      state.isStylusOnRecord = true;
      playNeedleDropSound();
    }

    // Identify which band the needle is currently resting on
    let matchedBandIndex = -1;
    for (let i = 0; i < BANDS.length; i++) {
      if (state.armAngle >= BANDS[i].minAngle && state.armAngle <= BANDS[i].maxAngle) {
        matchedBandIndex = i;
        break;
      }
    }

    if (matchedBandIndex !== -1) {
      const band = BANDS[matchedBandIndex];
      state.activeBandIndex = matchedBandIndex;

      trackTitle.textContent = band.name;
      baroReadout.textContent = band.baro;
      altReadout.textContent = band.alt;
      statusLed.classList.add('active');
      statusTag.textContent = `TRACKING: ${band.name.split('—')[1] || band.name}`;
      statusSub.textContent = `Altitude: ${band.alt} | Pressure: ${band.baro}`;

      // Live Audio Modulation
      if (audioCtx) {
        const pitchMultiplier = 1 + (state.pitchOffset / 100);
        const speedRatio = state.currentRpm / 33.33;

        audioCtx._crackleGain.gain.setTargetAtTime(0.22 * speedRatio, audioCtx.currentTime, 0.05);
        noiseFilter.frequency.setTargetAtTime(band.noiseFilterFreq * pitchMultiplier, audioCtx.currentTime, 0.05);

        atmosphericOsc.type = band.toneType;
        atmosphericOsc.frequency.setTargetAtTime(band.baseFreq * pitchMultiplier * speedRatio, audioCtx.currentTime, 0.05);
        atmosphericGain.gain.setTargetAtTime(0.25 * Math.min(speedRatio, 1.2), audioCtx.currentTime, 0.1);
      }
    }
  } else {
    // Needle lifted or off disc
    state.isStylusOnRecord = false;
    statusLed.classList.remove('active');

    if (state.armAngle < 5) {
      statusTag.textContent = 'STYLUS RESTED';
      statusSub.textContent = 'Drag tonearm onto vinyl grooves to listen';
    } else if (!state.isCueDown) {
      statusTag.textContent = 'CUE LEVER UP (STYLUS ELEVATED)';
      statusSub.textContent = 'Flip CUE switch to lower needle into groove';
    }

    if (audioCtx) {
      audioCtx._crackleGain.gain.setTargetAtTime(0, audioCtx.currentTime, 0.1);
      atmosphericGain.gain.setTargetAtTime(0, audioCtx.currentTime, 0.1);
    }
  }
}

// --- Tonearm Drag Kinematics ---
function getAngleFromPointer(clientX, clientY) {
  const armRect = tonearm.getBoundingClientRect();
  const pivotX = armRect.left + 6; // Pivot coordinates
  const pivotY = armRect.top;
  const dx = clientX - pivotX;
  const dy = clientY - pivotY;

  // Calculate angle in degrees relative to vertical down
  let angle = Math.atan2(dx, dy) * (180 / Math.PI);
  return Math.max(0, Math.min(42, angle));
}

function onArmPointerDown(e) {
  initAudio();
  state.isArmDragging = true;
  document.body.style.cursor = 'grabbing';
  window.addEventListener('pointermove', onArmPointerMove);
  window.addEventListener('pointerup', onArmPointerUp);
}

function onArmPointerMove(e) {
  if (!state.isArmDragging) return;
  state.armAngle = getAngleFromPointer(e.clientX, e.clientY);
  tonearm.style.transform = `rotate(${state.armAngle}deg)`;
  evaluateNeedlePosition();
}

function onArmPointerUp() {
  state.isArmDragging = false;
  document.body.style.cursor = '';
  window.removeEventListener('pointermove', onArmPointerMove);
  window.removeEventListener('pointerup', onArmPointerUp);
  evaluateNeedlePosition();
}

tonearm.addEventListener('pointerdown', onArmPointerDown);

// --- Cue Lever (Up/Down Needle Lifter) ---
cueLever.addEventListener('click', () => {
  initAudio();
  state.isCueDown = !state.isCueDown;
  cueLever.setAttribute('data-state', state.isCueDown ? 'down' : 'up');

  // Slight optical headshell drop animation
  const headshell = document.getElementById('headshell');
  headshell.style.transform = state.isCueDown ? 'scale(0.96) translateY(2px)' : 'none';

  evaluateNeedlePosition();
});

// --- Speed Selector Buttons (OFF / 33 / 45 / 78 RPM) ---
speedButtons.forEach(btn => {
  btn.addEventListener('click', () => {
    initAudio();
    const speed = parseFloat(btn.dataset.speed);
    speedButtons.forEach(b => b.classList.remove('active'));
    btn.classList.add('active');

    if (speed === 0) {
      state.powerOn = false;
    } else {
      state.powerOn = true;
      state.targetRpm = speed === 33 ? 33.33 : speed;
    }
  });
});

// --- Pitch Calibration Slider (-8% to +8%) ---
pitchSlider.addEventListener('input', (e) => {
  initAudio();
  const val = parseFloat(e.target.value);
  state.pitchOffset = val;
  pitchReadout.textContent = `${val >= 0 ? '+' : ''}${val.toFixed(1)}%`;
  evaluateNeedlePosition();
});

// --- Click on Vinyl Groove Bands to Jump Needle Directly ---
document.querySelectorAll('.groove-band').forEach(bandEl => {
  bandEl.addEventListener('click', (e) => {
    initAudio();
    const bandNum = parseInt(bandEl.dataset.band, 10);
    const targetBand = BANDS[bandNum - 1];

    if (targetBand) {
      state.armAngle = (targetBand.minAngle + targetBand.maxAngle) / 2;
      tonearm.style.transform = `rotate(${state.armAngle}deg)`;
      
      // Auto-lower cue lever if elevated
      if (!state.isCueDown) {
        state.isCueDown = true;
        cueLever.setAttribute('data-state', 'down');
      }
      evaluateNeedlePosition();
    }
  });
});

// --- Tab Visibility Management (Pause Audio/Loops when Tab is Hidden) ---
document.addEventListener('visibilitychange', () => {
  if (document.hidden && audioCtx && audioCtx.state === 'running') {
    audioCtx.suspend();
  } else if (!document.hidden && audioCtx && audioCtx.state === 'suspended') {
    audioCtx.resume();
  }
});

// --- Start Render Loop ---
requestAnimationFrame(renderFrame);
