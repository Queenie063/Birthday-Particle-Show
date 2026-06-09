import * as THREE from "three";
import { FilesetResolver, HandLandmarker } from "@mediapipe/tasks-vision";

const PARTICLE_COUNT = 9000;
const BIRTHDAY_TITLE = "Happy Birthday";
const BIRTHDAY_LINE = "汪汪";
const WISH_TITLE = "亲爱的汪汪";
const WISH_LINE = "愿你被温柔、热爱和星光环绕";
const sceneCanvas = document.querySelector("#scene");
const colorPicker = document.querySelector("#colorPicker");
const spreadSlider = document.querySelector("#spreadSlider");
const glowSlider = document.querySelector("#glowSlider");
const cameraButton = document.querySelector("#cameraButton");
const fullscreenButton = document.querySelector("#fullscreenButton");
const showButton = document.querySelector("#showButton");
const cameraPreview = document.querySelector("#cameraPreview");
const cameraStatus = document.querySelector("#cameraStatus");
const cameraDot = document.querySelector("#cameraDot");
const shapeGrid = document.querySelector("#shapeGrid");
const titleSection = document.querySelector(".title");
const centerPrompt = document.querySelector("#centerPrompt");
const centerPromptText = centerPrompt.querySelector("p");
const blessingText = document.querySelector("#blessingText");
const blessingTitle = document.querySelector("#blessingTitle");
const blessingLine = document.querySelector("#blessingLine");
const handCanvas = document.querySelector("#handCanvas");
const handCtx = handCanvas.getContext("2d");
const hintToast = document.querySelector(".hint-toast");
const hintGesture = document.querySelector("#hintGesture");
const hintText = document.querySelector("#hintText");

const birthdaySequence = ["scatter", "heart", "birthdayText", "flower", "wishText"];
const gestureShapes = {
  0: "birthdayText",
  1: "flower",
  2: "wishText",
  5: "heart",
};
const shapeLabels = {
  scatter: "等待魔法",
  flower: "花朵醒来",
  heart: "爱心成形",
  birthdayText: "生日亮起",
  wishText: "温柔展开",
};

const hintMessages = [
  { shape: "heart", gesture: "5", text: "张开手掌，让秘密靠近" },
  { shape: "birthdayText", gesture: "拳", text: "握拳，点亮生日星火" },
  { shape: "flower", gesture: "1", text: "伸出一根手指，让第一束光开花" },
  { shape: "wishText", gesture: "2", text: "伸出两根手指，打开一句温柔" },
];
const cameraIntroText = "现在，先打开摄像头吧~";
const handIntroText = "伸出手，让星光慢慢给你答案";

const state = {
  shape: "",
  spread: Number(spreadSlider.value) / 100,
  glow: Number(glowSlider.value) / 100,
  burst: 0,
  transition: 0,
  cameraActive: false,
  lastVideoTime: -1,
  handLandmarker: null,
  smoothedHands: 0,
  smoothedGesture: 0,
  lastGestureShape: "scatter",
  lastGestureAt: 0,
  candidateGestureShape: "",
  candidateGestureAt: 0,
  lastHandSeenAt: 0,
  hintIndex: 0,
  hintLoopTimer: null,
  introDone: false,
  showTimer: null,
};

const renderer = new THREE.WebGLRenderer({
  canvas: sceneCanvas,
  antialias: true,
  alpha: true,
});
renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));

const scene = new THREE.Scene();
scene.fog = new THREE.FogExp2(0x05070d, 0.035);

const camera = new THREE.PerspectiveCamera(48, window.innerWidth / window.innerHeight, 0.1, 100);
camera.position.set(0, 0, 15);

const positions = new Float32Array(PARTICLE_COUNT * 3);
const targets = new Float32Array(PARTICLE_COUNT * 3);
const seeds = new Float32Array(PARTICLE_COUNT * 3);
const colors = new Float32Array(PARTICLE_COUNT * 3);
for (let i = 0; i < PARTICLE_COUNT; i += 1) {
  const j = i * 3;
  seeds[j] = randomSigned();
  seeds[j + 1] = randomSigned();
  seeds[j + 2] = randomSigned();
  positions[j] = seeds[j] * 9;
  positions[j + 1] = seeds[j + 1] * 7;
  positions[j + 2] = seeds[j + 2] * 5;
}

const geometry = new THREE.BufferGeometry();
geometry.setAttribute("position", new THREE.BufferAttribute(positions, 3));
geometry.setAttribute("color", new THREE.BufferAttribute(colors, 3));

const particleTexture = makeParticleTexture();
const material = new THREE.PointsMaterial({
  size: 0.07,
  map: particleTexture,
  transparent: true,
  opacity: 0.92,
  vertexColors: true,
  blending: THREE.AdditiveBlending,
  depthWrite: false,
  sizeAttenuation: true,
});

const particles = new THREE.Points(geometry, material);
scene.add(particles);

const haloGeometry = new THREE.BufferGeometry();
const haloPositions = new Float32Array(900 * 3);
for (let i = 0; i < 900; i += 1) {
  const j = i * 3;
  const r = 6 + Math.random() * 7;
  const a = Math.random() * Math.PI * 2;
  haloPositions[j] = Math.cos(a) * r;
  haloPositions[j + 1] = Math.sin(a) * r * 0.62;
  haloPositions[j + 2] = randomSigned() * 2.6;
}
haloGeometry.setAttribute("position", new THREE.BufferAttribute(haloPositions, 3));
const halo = new THREE.Points(
  haloGeometry,
  new THREE.PointsMaterial({
    color: 0x8bd3ff,
    size: 0.018,
    transparent: true,
    opacity: 0.36,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
  }),
);
scene.add(halo);

const shapeFactories = {
  scatter: makeScatterTargets,
  heart: makeHeartTargets,
  birthdayText: makeBirthdayTextTargets,
  wishText: makeWishTextTargets,
  flower: makeFlowerTargets,
};

setShape(getInitialShape());
positions.set(targets);
updatePalette();
startIntro();
resize();
requestAnimationFrame(animate);

shapeGrid.addEventListener("click", (event) => {
  const button = event.target.closest("[data-shape]");
  if (!button) return;
  setShape(button.dataset.shape);
});

colorPicker.addEventListener("input", updatePalette);
spreadSlider.addEventListener("input", () => {
  state.spread = Number(spreadSlider.value) / 100;
});
glowSlider.addEventListener("input", () => {
  state.glow = Number(glowSlider.value) / 100;
});
showButton.addEventListener("click", toggleAutoShow);
fullscreenButton.addEventListener("click", () => {
  if (document.fullscreenElement) {
    document.exitFullscreen();
    return;
  }
  document.querySelector("#stage").requestFullscreen();
});
cameraButton.addEventListener("click", startCamera);
window.addEventListener("resize", resize);

async function startCamera() {
  if (state.cameraActive) return;
  setCameraStatus("正在启动摄像头", false);
  try {
    const stream = await navigator.mediaDevices.getUserMedia({
      video: { width: 640, height: 480, facingMode: "user" },
      audio: false,
    });
    cameraPreview.srcObject = stream;
    await cameraPreview.play();
    cameraPreview.classList.add("visible");

    if (!state.handLandmarker) {
      const resolver = await FilesetResolver.forVisionTasks(
        "https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@0.10.14/wasm",
      );
      state.handLandmarker = await createHandLandmarker(resolver, "GPU").catch(() =>
        createHandLandmarker(resolver, "CPU"),
      );
    }

    state.cameraActive = true;
    setCameraStatus("手势模式", true);
    showHandIntro();
  } catch (error) {
    console.warn(error);
    setCameraStatus("摄像头不可用", false);
  }
}

function createHandLandmarker(resolver, delegate) {
  return HandLandmarker.createFromOptions(resolver, {
    baseOptions: {
      modelAssetPath:
        "https://storage.googleapis.com/mediapipe-models/hand_landmarker/hand_landmarker/float16/1/hand_landmarker.task",
      delegate,
    },
    runningMode: "VIDEO",
    numHands: 2,
    minHandDetectionConfidence: 0.55,
    minHandPresenceConfidence: 0.5,
    minTrackingConfidence: 0.55,
  });
}

function setCameraStatus(text, live) {
  cameraStatus.textContent = text;
  cameraDot.classList.toggle("live", live);
}

function setShape(shape) {
  if (state.shape === shape) {
    updateGestureHud(shape, shapeToFingerCount(shape));
    return;
  }
  state.shape = shape;
  shapeFactories[shape](targets);
  completeHintStep(shape);
  if (shape !== "scatter") hideCenterPrompt();
  state.transition = shape === "scatter" ? 0.18 : 1;
  document.querySelectorAll(".shape-button").forEach((button) => {
    button.classList.toggle("active", button.dataset.shape === shape);
  });
  updatePalette();
  updateBlessingOverlay(shape);
  updateGestureHud(shape, shapeToFingerCount(shape));
}

function getInitialShape() {
  const shapeFromHash = window.location.hash.replace("#", "");
  return shapeFactories[shapeFromHash] ? shapeFromHash : "scatter";
}

function toggleAutoShow() {
  if (state.showTimer) {
    stopAutoShow();
    return;
  }
  let index = 0;
  showButton.textContent = "停止演出";
  setShape(birthdaySequence[index]);
  state.showTimer = window.setInterval(() => {
    index = (index + 1) % birthdaySequence.length;
    setShape(birthdaySequence[index]);
  }, 4200);
}

function stopAutoShow() {
  if (!state.showTimer) return;
  window.clearInterval(state.showTimer);
  state.showTimer = null;
  showButton.textContent = "自动演出";
}

function animate(time) {
  const t = time * 0.001;
  updateHands();

  state.burst *= 0.972;
  state.transition *= 0.94;
  const gesture = state.spread + state.smoothedGesture;
  const spread = THREE.MathUtils.clamp(gesture * 0.9 + state.burst * 0.72 + state.transition * 1.25, 0, 2.35);
  const breathe = 1 + Math.sin(t * 1.8) * 0.025;
  const targetEase = 0.09 + Math.min(spread, 1.2) * 0.016;

  for (let i = 0; i < PARTICLE_COUNT; i += 1) {
    const j = i * 3;
    const swirl = Math.sin(t * 0.9 + seeds[j] * 6 + seeds[j + 1] * 2) * 0.16;
    const driftX = seeds[j] * spread * (1.55 + state.burst * 1.8) + swirl;
    const driftY = seeds[j + 1] * spread * (1.28 + state.burst * 1.65);
    const driftZ = seeds[j + 2] * spread * (1.45 + state.burst * 1.9);
    const tx = targets[j] * breathe + driftX;
    const ty = targets[j + 1] * breathe + driftY;
    const tz = targets[j + 2] * breathe + driftZ;

    positions[j] += (tx - positions[j]) * targetEase;
    positions[j + 1] += (ty - positions[j + 1]) * targetEase;
    positions[j + 2] += (tz - positions[j + 2]) * targetEase;
  }

  geometry.attributes.position.needsUpdate = true;
  particles.rotation.set(0, 0, 0);
  material.size = 0.052 + state.glow * 0.046 + spread * 0.008;
  material.opacity = 0.72 + state.glow * 0.25;
  halo.rotation.set(0, 0, 0);

  renderer.render(scene, camera);
  requestAnimationFrame(animate);
}

function updateHands() {
  if (!state.cameraActive || !state.handLandmarker || cameraPreview.readyState < 2) return;
  if (cameraPreview.currentTime === state.lastVideoTime) return;

  state.lastVideoTime = cameraPreview.currentTime;
  const result = state.handLandmarker.detectForVideo(cameraPreview, performance.now());
  const hands = result.landmarks || [];
  state.smoothedHands += (hands.length - state.smoothedHands) * 0.2;
  drawDetectedHand(hands[0]);

  let gesture = 0;
  const now = performance.now();
  if (hands.length >= 2) {
    state.lastHandSeenAt = now;
    const a = handCenter(hands[0]);
    const b = handCenter(hands[1]);
    const distance = Math.hypot(a.x - b.x, a.y - b.y);
    gesture = THREE.MathUtils.clamp((distance - 0.28) / 0.54, 0, 1);
  } else if (hands.length === 1) {
    state.lastHandSeenAt = now;
    const count = countRaisedFingers(hands[0]);
    const shape = count >= 4 ? "heart" : gestureShapes[count];
    if (shape) maybeSetGestureShape(shape, shape === "heart" ? 5 : count);
    gesture = 0;
  } else {
    resetToScatterWhenSearching();
  }

  state.smoothedGesture += (gesture - state.smoothedGesture) * 0.16;
  setCameraStatus(hands.length ? `${hands.length}只手已识别` : "寻找手势", hands.length > 0);
}

function resetToScatterWhenSearching() {
  state.candidateGestureShape = "";
  state.candidateGestureAt = 0;
  state.smoothedGesture += (0 - state.smoothedGesture) * 0.22;
  if (state.shape !== "scatter") {
    stopAutoShow();
    state.lastGestureShape = "scatter";
    state.lastGestureAt = performance.now();
    setShape("scatter");
  } else {
    updateGestureHud("scatter", -1);
  }
}

function maybeSetGestureShape(shape, count) {
  stopAutoShow();
  const now = performance.now();
  updateGestureHud(shape, count);
  if (shape !== state.candidateGestureShape) {
    state.candidateGestureShape = shape;
    state.candidateGestureAt = now;
    return;
  }
  if (now - state.candidateGestureAt < 360) return;
  if (shape === state.lastGestureShape && now - state.lastGestureAt < 900) return;
  state.lastGestureShape = shape;
  state.lastGestureAt = now;
  setShape(shape);
}

function handCenter(points) {
  let x = 0;
  let y = 0;
  for (const point of points) {
    x += point.x;
    y += point.y;
  }
  return { x: x / points.length, y: y / points.length };
}

function palmOpenness(points) {
  const wrist = points[0];
  const tips = [4, 8, 12, 16, 20];
  const distances = tips.map((index) => Math.hypot(points[index].x - wrist.x, points[index].y - wrist.y));
  const average = distances.reduce((sum, value) => sum + value, 0) / tips.length;
  return THREE.MathUtils.clamp((average - 0.18) / 0.28, 0, 1);
}

function countRaisedFingers(points) {
  const foldedThreshold = 0.025;
  let count = 0;
  const fingers = [
    [8, 6],
    [12, 10],
    [16, 14],
    [20, 18],
  ];
  for (const [tip, pip] of fingers) {
    if (points[tip].y < points[pip].y - foldedThreshold) count += 1;
  }
  const thumbOpen = Math.abs(points[4].x - points[9].x) > Math.abs(points[3].x - points[9].x) + 0.035;
  if (thumbOpen) count += 1;
  return THREE.MathUtils.clamp(count, 0, 5);
}

function shapeToFingerCount(shape) {
  if (shape === "scatter") return -1;
  if (shape === "heart") return 5;
  const entry = Object.entries(gestureShapes).find(([, value]) => value === shape);
  return entry ? Number(entry[0]) : 1;
}

function updateGestureHud(shape, count = 4) {
  if (!state.cameraActive) drawFallbackHand(count);
}

function showHint(message) {
  hintToast.classList.add("visible");
  hintGesture.textContent = message.gesture;
  hintText.textContent = message.text;
  hintToast.classList.remove("pulse");
  window.requestAnimationFrame(() => hintToast.classList.add("pulse"));
}

function completeHintStep(shape) {
  const current = hintMessages[state.hintIndex];
  if (!current || current.shape !== shape) return;
  if (state.hintIndex >= hintMessages.length - 1) {
    startHintLoop();
    return;
  }
  state.hintIndex += 1;
  const next = hintMessages[state.hintIndex];
  window.setTimeout(() => showHint(next), 760);
}

function startIntro() {
  window.setTimeout(() => {
    titleSection.classList.remove("title-intro");
    titleSection.classList.add("title-corner");
    centerPromptText.textContent = state.cameraActive ? handIntroText : cameraIntroText;
    centerPrompt.classList.add("visible");
    state.introDone = true;
    if (state.cameraActive) showHint(hintMessages[state.hintIndex]);
  }, 5000);
}

function showHandIntro() {
  if (!state.introDone) return;
  centerPromptText.textContent = handIntroText;
  centerPrompt.classList.remove("dismissed");
  centerPrompt.classList.add("visible");
  showHint(hintMessages[state.hintIndex]);
}

function startHintLoop() {
  if (state.hintLoopTimer) return;
  state.hintLoopTimer = "pending";
  let index = 0;
  window.setTimeout(() => {
    showHint(hintMessages[index]);
    index = (index + 1) % hintMessages.length;
    state.hintLoopTimer = window.setInterval(() => {
      showHint(hintMessages[index]);
      index = (index + 1) % hintMessages.length;
    }, 6200);
  }, 4800);
}

function hideCenterPrompt() {
  centerPrompt.classList.remove("visible");
  centerPrompt.classList.add("dismissed");
}

function updateBlessingOverlay(shape) {
  const isBirthday = shape === "birthdayText";
  const isWish = shape === "wishText";
  titleSection.classList.toggle("quiet", isBirthday || isWish);
  titleSection.style.opacity = isBirthday || isWish ? "0" : "";
  titleSection.style.visibility = isBirthday || isWish ? "hidden" : "";
  titleSection.style.display = isBirthday || isWish ? "none" : "";
  blessingText.classList.toggle("visible", isBirthday || isWish);
  if (isBirthday) {
    blessingText.classList.remove("wish-mode");
    blessingTitle.textContent = BIRTHDAY_TITLE;
    blessingLine.textContent = BIRTHDAY_LINE;
  } else if (isWish) {
    blessingText.classList.add("wish-mode");
    blessingTitle.textContent = WISH_TITLE;
    blessingLine.textContent = WISH_LINE;
  }
}

function drawDetectedHand(points) {
  if (!points) {
    drawFallbackHand(shapeToFingerCount(state.shape));
    return;
  }
  const mirrored = points.map((point) => ({ x: 1 - point.x, y: point.y }));
  drawHandSkeleton(mirrored);
}

function drawFallbackHand(count) {
  if (count < 0) {
    drawIdleGesture();
    return;
  }
  const active = Math.max(0, count);
  const thumbOpen = active >= 5;
  const indexOpen = active >= 1;
  const middleOpen = active >= 2;
  const ringOpen = active >= 3;
  const pinkyOpen = active >= 4;
  const points = [
    [0.5, 0.9],
    [0.42, 0.75],
    [0.31, thumbOpen ? 0.64 : 0.78],
    [0.2, thumbOpen ? 0.56 : 0.82],
    [0.1, thumbOpen ? 0.5 : 0.86],
    [0.46, 0.67],
    [0.43, indexOpen ? 0.45 : 0.73],
    [0.4, indexOpen ? 0.25 : 0.76],
    [0.37, indexOpen ? 0.08 : 0.78],
    [0.54, 0.66],
    [0.55, middleOpen ? 0.41 : 0.72],
    [0.56, middleOpen ? 0.2 : 0.75],
    [0.57, middleOpen ? 0.04 : 0.78],
    [0.62, 0.7],
    [0.68, ringOpen ? 0.48 : 0.77],
    [0.73, ringOpen ? 0.3 : 0.8],
    [0.78, ringOpen ? 0.16 : 0.82],
    [0.66, 0.77],
    [0.76, pinkyOpen ? 0.62 : 0.84],
    [0.86, pinkyOpen ? 0.5 : 0.87],
    [0.96, pinkyOpen ? 0.4 : 0.9],
  ].map(([x, y]) => ({ x, y }));
  drawHandSkeleton(points, false);
}

function drawIdleGesture() {
  const width = handCanvas.width;
  const height = handCanvas.height;
  handCtx.clearRect(0, 0, width, height);
  handCtx.fillStyle = "rgba(8, 16, 28, 0.2)";
  handCtx.fillRect(0, 0, width, height);
  handCtx.shadowBlur = 12;
  handCtx.shadowColor = "rgba(139, 211, 255, 0.82)";
  for (let i = 0; i < 36; i += 1) {
    const a = (i / 36) * Math.PI * 2;
    const r = 22 + (i % 6) * 9;
    const x = width / 2 + Math.cos(a) * r;
    const y = height / 2 + Math.sin(a) * r * 0.55;
    handCtx.fillStyle = i % 3 === 0 ? "rgba(255, 209, 102, 0.9)" : "rgba(139, 211, 255, 0.82)";
    handCtx.beginPath();
    handCtx.arc(x, y, 2.6, 0, Math.PI * 2);
    handCtx.fill();
  }
  handCtx.shadowBlur = 0;
}

function drawHandSkeleton(points, normalize = true) {
  const width = handCanvas.width;
  const height = handCanvas.height;
  handCtx.clearRect(0, 0, width, height);
  handCtx.fillStyle = "rgba(8, 16, 28, 0.2)";
  handCtx.fillRect(0, 0, width, height);

  const projected = normalize ? fitHandPoints(points, width, height) : points.map((point) => ({
    x: point.x * width,
    y: point.y * height,
  }));

  const connections = [
    [0, 1], [1, 2], [2, 3], [3, 4],
    [0, 5], [5, 6], [6, 7], [7, 8],
    [0, 9], [9, 10], [10, 11], [11, 12],
    [0, 13], [13, 14], [14, 15], [15, 16],
    [0, 17], [17, 18], [18, 19], [19, 20],
    [5, 9], [9, 13], [13, 17],
  ];

  handCtx.lineWidth = 5;
  handCtx.lineCap = "round";
  handCtx.lineJoin = "round";
  handCtx.shadowBlur = 14;
  handCtx.shadowColor = "rgba(139, 211, 255, 0.85)";
  handCtx.strokeStyle = "rgba(139, 231, 255, 0.96)";
  for (const [from, to] of connections) {
    const a = projected[from];
    const b = projected[to];
    handCtx.beginPath();
    handCtx.moveTo(a.x, a.y);
    handCtx.lineTo(b.x, b.y);
    handCtx.stroke();
  }

  handCtx.shadowBlur = 8;
  handCtx.fillStyle = "#8bd3ff";
  for (const point of projected) {
    handCtx.beginPath();
    handCtx.arc(point.x, point.y, 3.2, 0, Math.PI * 2);
    handCtx.fill();
  }
  handCtx.shadowBlur = 0;
}

function fitHandPoints(points, width, height) {
  const xs = points.map((point) => point.x);
  const ys = points.map((point) => point.y);
  const minX = Math.min(...xs);
  const maxX = Math.max(...xs);
  const minY = Math.min(...ys);
  const maxY = Math.max(...ys);
  const boxWidth = Math.max(maxX - minX, 0.05);
  const boxHeight = Math.max(maxY - minY, 0.05);
  const padding = 22;
  const scale = Math.min((width - padding * 2) / boxWidth, (height - padding * 2) / boxHeight);
  const offsetX = (width - boxWidth * scale) / 2;
  const offsetY = (height - boxHeight * scale) / 2;
  return points.map((point) => ({
    x: offsetX + (point.x - minX) * scale,
    y: offsetY + (point.y - minY) * scale,
  }));
}

function updatePalette() {
  const palette = getScenePalette(state.shape);

  for (let i = 0; i < PARTICLE_COUNT; i += 1) {
    const j = i * 3;
    const mix = Math.random();
    const c = palette.base.clone();
    if (mix > 0.78) c.lerp(palette.spark, 0.72);
    else if (mix > 0.46) c.lerp(palette.soft, 0.56);
    else c.lerp(palette.white, 0.08 + Math.random() * 0.16);
    const hsl = {};
    c.getHSL(hsl);
    c.setHSL((hsl.h + (i % 19) * 0.006 + Math.random() * 0.025) % 1, Math.min(1, hsl.s * 1.2 + 0.08), Math.min(0.86, hsl.l * 1.08));

    colors[j] = c.r;
    colors[j + 1] = c.g;
    colors[j + 2] = c.b;
  }
  geometry.attributes.color.needsUpdate = true;
}

function getScenePalette(shape) {
  const custom = new THREE.Color(colorPicker.value);
  const palettes = {
    scatter: ["#ff5fa2", "#8bd3ff", "#ffd166"],
    flower: ["#ff74a8", "#9effc6", "#ffd166"],
    birthdayText: ["#ffd166", "#ff8bbd", "#8bd3ff"],
    heart: ["#ff4f9a", "#ffd1e5", "#b69cff"],
    wishText: ["#d8c7ff", "#ffb3cf", "#ffd166"],
  };
  const [base, soft, spark] = palettes[shape] || [custom.getStyle(), "#8bd3ff", "#ffd166"];
  return {
    base: shape === "scatter" ? custom : new THREE.Color(base),
    soft: new THREE.Color(soft),
    spark: new THREE.Color(spark),
    white: new THREE.Color("#ffffff"),
  };
}

function makeHeartTargets(out) {
  for (let i = 0; i < PARTICLE_COUNT; i += 1) {
    const heart = heartPoint();
    const layer = randomSigned() * 0.22;
    const scale = 0.19 + Math.random() * 0.035;
    writePoint(out, i, heart.x * scale, heart.y * scale - 0.25, layer);
  }
}

function heartPoint() {
  const t = Math.random() * Math.PI * 2;
  return {
    x: 16 * Math.pow(Math.sin(t), 3),
    y: 13 * Math.cos(t) - 5 * Math.cos(2 * t) - 2 * Math.cos(3 * t) - Math.cos(4 * t),
  };
}

function makeBirthdayTextTargets(out) {
  const points = sampleTextPoints(BIRTHDAY_TITLE, BIRTHDAY_LINE, "with all my love");
  fillFromPointCloud(out, points, 0.012, 0.012, 0.3);
}

function makeWishTextTargets(out) {
  const points = sampleWishTextPoints();
  fillFromPointCloud(out, points, 0.013, 0.013, 0.26);
}

function makeScatterTargets(out) {
  for (let i = 0; i < PARTICLE_COUNT; i += 1) {
    const p = dreamyScatterPoint();
    writePoint(out, i, p.x, p.y, p.z);
  }
}

function dreamyScatterPoint() {
  const band = Math.random();
  if (band < 0.58) {
    return {
      x: randomSigned() * 6.8,
      y: randomSigned() * 3.15 + Math.sin(Math.random() * Math.PI * 2) * 0.45,
      z: randomSigned() * 1.4,
    };
  }
  const a = Math.random() * Math.PI * 2;
  const r = 1.4 + Math.random() * 5.8;
  return {
    x: Math.cos(a) * r + randomSigned() * 0.65,
    y: Math.sin(a) * r * 0.42 + randomSigned() * 0.45,
    z: randomSigned() * 2.1,
  };
}

function makeCakeTargets(out) {
  for (let i = 0; i < PARTICLE_COUNT; i += 1) {
    const section = Math.random();
    let x;
    let y;
    let z;
    if (section < 0.48) {
      x = randomSigned() * 3.6;
      y = -2.45 + Math.random() * 1.1;
      z = randomSigned() * 0.75;
    } else if (section < 0.78) {
      x = randomSigned() * 2.55;
      y = -1.25 + Math.random() * 0.9;
      z = randomSigned() * 0.62;
    } else if (section < 0.9) {
      x = randomSigned() * 0.09;
      y = -0.18 + Math.random() * 1.55;
      z = randomSigned() * 0.08;
    } else {
      const a = Math.random() * Math.PI * 2;
      const r = Math.random() * 0.45;
      x = Math.sin(a) * r;
      y = 1.53 + Math.cos(a) * r * 1.34;
      z = randomSigned() * 0.14;
    }
    writePoint(out, i, x, y, z);
  }
}

function makeFlowerTargets(out) {
  for (let i = 0; i < PARTICLE_COUNT; i += 1) {
    const a = Math.random() * Math.PI * 2;
    const petal = 2.1 + 1.05 * Math.sin(6 * a);
    const r = petal * Math.sqrt(Math.random());
    const z = Math.sin(6 * a + Math.random()) * 0.32 + randomSigned() * 0.18;
    writePoint(out, i, Math.cos(a) * r, Math.sin(a) * r, z);
  }
}

function fillFromPointCloud(out, points, sx, sy, depth) {
  if (!points.length) {
    makeHeartTargets(out);
    return;
  }
  for (let i = 0; i < PARTICLE_COUNT; i += 1) {
    const p = points[Math.floor(Math.random() * points.length)];
    writePoint(
      out,
      i,
      (p.x - p.width / 2) * sx,
      -(p.y - p.height / 2) * sy,
      randomSigned() * depth,
    );
  }
}

function sampleTextPoints(main, sub, footer) {
  const canvas = document.createElement("canvas");
  const width = 1420;
  const height = 620;
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext("2d", { willReadFrequently: true });
  ctx.clearRect(0, 0, width, height);
  ctx.fillStyle = "#fff";
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  ctx.save();
  ctx.translate(width / 2, 252);
  ctx.rotate(-0.035);
  ctx.font = "italic 700 122px Georgia, Times New Roman, serif";
  ctx.fillText(main, 0, 0);
  ctx.restore();

  ctx.font = "italic 700 108px Georgia, Times New Roman, STXingkai, 华文行楷, serif";
  ctx.fillText(sub, width / 2, 410);

  if (footer) {
    ctx.globalAlpha = 0.72;
    ctx.font = "600 44px Segoe UI, Microsoft YaHei, sans-serif";
    ctx.fillText(footer, width / 2, 510);
    ctx.globalAlpha = 1;
  }

  const data = ctx.getImageData(0, 0, width, height).data;
  const points = [];
  for (let y = 0; y < height; y += 4) {
    for (let x = 0; x < width; x += 4) {
      const alpha = data[(y * width + x) * 4 + 3];
      if (alpha > 95 && Math.random() > 0.18) points.push({ x, y, width, height });
    }
  }
  return points;
}

function sampleWishTextPoints() {
  const canvas = document.createElement("canvas");
  const width = 1200;
  const height = 620;
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext("2d", { willReadFrequently: true });
  ctx.clearRect(0, 0, width, height);
  ctx.fillStyle = "#fff";
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";

  ctx.font = "600 110px STXingkai, 华文行楷, STKaiti, KaiTi, 楷体, Microsoft YaHei, serif";
  ctx.fillText(WISH_TITLE, width / 2, 192);
  ctx.font = "600 82px STXingkai, 华文行楷, STKaiti, KaiTi, 楷体, Microsoft YaHei, serif";
  ctx.fillText(WISH_LINE, width / 2, 356);

  const data = ctx.getImageData(0, 0, width, height).data;
  const points = [];
  for (let y = 0; y < height; y += 4) {
    for (let x = 0; x < width; x += 4) {
      const alpha = data[(y * width + x) * 4 + 3];
      if (alpha > 85 && Math.random() > 0.2) points.push({ x, y, width, height });
    }
  }
  return points;
}

function writePoint(out, i, x, y, z) {
  const j = i * 3;
  out[j] = x;
  out[j + 1] = y;
  out[j + 2] = z;
}

function makeParticleTexture() {
  const canvas = document.createElement("canvas");
  canvas.width = 64;
  canvas.height = 64;
  const ctx = canvas.getContext("2d");
  const gradient = ctx.createRadialGradient(32, 32, 0, 32, 32, 31);
  gradient.addColorStop(0, "rgba(255,255,255,1)");
  gradient.addColorStop(0.32, "rgba(255,255,255,0.82)");
  gradient.addColorStop(0.68, "rgba(255,255,255,0.2)");
  gradient.addColorStop(1, "rgba(255,255,255,0)");
  ctx.fillStyle = gradient;
  ctx.fillRect(0, 0, 64, 64);
  const texture = new THREE.CanvasTexture(canvas);
  texture.needsUpdate = true;
  return texture;
}

function randomSigned() {
  return Math.random() * 2 - 1;
}

function resize() {
  const width = window.innerWidth;
  const height = window.innerHeight;
  renderer.setSize(width, height, false);
  camera.aspect = width / height;
  camera.position.z = width < 760 ? 18 : 15;
  camera.updateProjectionMatrix();
}
