
// ============================================================
//  FLIPPY BIRD — Full-featured game
// ============================================================

const canvas = document.getElementById('gameCanvas');
const ctx = canvas.getContext('2d');
const container = document.getElementById('gameContainer');

// ---- Resize ----
function resize() {
  canvas.width = container.clientWidth;
  canvas.height = container.clientHeight;
}
resize();
window.addEventListener('resize', () => { resize(); });

// ---- Constants ----
const GRAVITY = 0.42;
const FLAP = -8.5;
const PIPE_SPEED_BASE = 2.8;
const PIPE_GAP_BASE = 165;
const PIPE_WIDTH = 62;
const GROUND_H = 72;
const BIRD_SIZE = 32;
const MAX_LIVES = 3;

// ---- State ----
let state = 'start'; // start | playing | over
let score = 0, highScore = +localStorage.getItem('flippyHS') || 0;
let lives = MAX_LIVES;
let frame = 0;
let invincible = false, invincibleTimer = 0;
let combo = 0, lastComboScore = 0;

// ---- Bird ----
const bird = {
  x: 0, y: 0, vy: 0,
  angle: 0, flapped: false,
  wingFrame: 0, wingTimer: 0,
  trail: [],
  reset() {
    this.x = canvas.width * 0.25;
    this.y = canvas.height * 0.4;
    this.vy = 0; this.angle = 0;
    this.trail = [];
  }
};

// ---- Pipes ----
let pipes = [];
let pipeTimer = 0;
let pipeInterval = 110;
let pipeSpeed = PIPE_SPEED_BASE;
let pipeGap = PIPE_GAP_BASE;

// ---- Particles ----
let particles = [];

// ---- Clouds ----
let clouds = [];

// ---- Stars (canvas layer) ----
let stars = [];
function initStars() {
  stars = [];
  for (let i = 0; i < 80; i++) {
    stars.push({
      x: Math.random() * canvas.width,
      y: Math.random() * (canvas.height - GROUND_H),
      r: Math.random() * 1.5 + .3,
      alpha: Math.random(),
      speed: Math.random() * .3 + .05
    });
  }
}

// ---- DOM stars decoration ----
(function buildDomStars() {
  const bg = document.getElementById('starsBg');
  for (let i = 0; i < 60; i++) {
    const s = document.createElement('div');
    s.className = 'star';
    s.style.left = Math.random() * 100 + '%';
    s.style.top = Math.random() * 100 + '%';
    s.style.setProperty('--d', (2 + Math.random() * 4) + 's');
    s.style.setProperty('--delay', (Math.random() * 4) + 's');
    bg.appendChild(s);
  }
})();

// ---- Clouds ----
function initClouds() {
  clouds = [];
  for (let i = 0; i < 5; i++) {
    clouds.push({
      x: Math.random() * canvas.width,
      y: Math.random() * canvas.height * 0.5,
      w: 60 + Math.random() * 80,
      speed: .3 + Math.random() * .3,
      alpha: .08 + Math.random() * .12
    });
  }
}

// ============================================================
//  AUDIO ENGINE — Web Audio API procedural synth
// ============================================================
const AudioCtx = window.AudioContext || window.webkitAudioContext;
let audioCtx, masterGain, musicGain, sfxGain;
let musicPlaying = false, muted = false;
let musicNodes = [];

function initAudio() {
  if (audioCtx) return;
  audioCtx = new AudioCtx();
  masterGain = audioCtx.createGain(); masterGain.gain.value = .7;
  masterGain.connect(audioCtx.destination);
  musicGain = audioCtx.createGain(); musicGain.gain.value = .35;
  musicGain.connect(masterGain);
  sfxGain = audioCtx.createGain(); sfxGain.gain.value = .6;
  sfxGain.connect(masterGain);
}

function playTone(freq, type, duration, vol = .5, delay = 0, gainEnv) {
  if (!audioCtx || muted) return;
  const o = audioCtx.createOscillator();
  const g = audioCtx.createGain();
  o.connect(g); g.connect(sfxGain);
  o.type = type; o.frequency.value = freq;
  const t = audioCtx.currentTime + delay;
  g.gain.setValueAtTime(0, t);
  g.gain.linearRampToValueAtTime(vol, t + .01);
  if (gainEnv) gainEnv(g.gain, t, duration);
  else g.gain.exponentialRampToValueAtTime(.001, t + duration);
  o.start(t); o.stop(t + duration + .05);
}

function sfxFlap() {
  playTone(280, 'sine', .1, .4);
  playTone(420, 'triangle', .08, .2, .02);
}
function sfxScore() {
  const notes = [523, 659, 784, 1047];
  notes.forEach((n, i) => playTone(n, 'sine', .12, .35, i * .07));
}
function sfxDie() {
  playTone(200, 'sawtooth', .4, .6);
  playTone(100, 'square', .6, .4, .1);
  playTone(60, 'sawtooth', .8, .5, .25);
}
function sfxCombo(level) {
  const freqs = [523, 659, 784, 880, 1047, 1319, 1568];
  const f = freqs[Math.min(level - 2, freqs.length - 1)];
  playTone(f, 'sine', .18, .5);
  playTone(f * 1.25, 'triangle', .12, .3, .06);
}
function sfxHit() {
  playTone(150, 'sawtooth', .15, .5);
}

// ---- Procedural background music ----
const MELODY = [
  [392,200],[440,200],[494,200],[523,400],
  [494,200],[440,200],[392,400],
  [349,200],[392,200],[440,200],[494,400],
  [440,200],[392,200],[349,400],
  [330,200],[349,200],[392,200],[440,400],
  [392,200],[349,200],[330,400],
  [294,200],[330,200],[349,200],[392,800]
];

function startMusic() {
  if (musicPlaying || muted || !audioCtx) return;
  musicPlaying = true;
  playMelodyLoop();
}
function stopMusic() {
  musicPlaying = false;
  musicNodes.forEach(n => { try { n.stop(); } catch(e){} });
  musicNodes = [];
}

function playMelodyLoop() {
  if (!musicPlaying || muted || !audioCtx) return;
  let t = audioCtx.currentTime + .05;
  let totalTime = 0;

  MELODY.forEach(([freq, ms]) => {
    const dur = ms / 1000;
    const o = audioCtx.createOscillator();
    const g = audioCtx.createGain();
    const filter = audioCtx.createBiquadFilter();
    filter.type = 'lowpass'; filter.frequency.value = 1200;
    o.connect(filter); filter.connect(g); g.connect(musicGain);
    o.type = 'square'; o.frequency.value = freq;
    g.gain.setValueAtTime(0, t);
    g.gain.linearRampToValueAtTime(.3, t + .02);
    g.gain.exponentialRampToValueAtTime(.001, t + dur * .85);
    o.start(t); o.stop(t + dur);
    musicNodes.push(o);

    // bass note
    const b = audioCtx.createOscillator();
    const bg2 = audioCtx.createGain();
    b.connect(bg2); bg2.connect(musicGain);
    b.type = 'sine'; b.frequency.value = freq / 2;
    bg2.gain.setValueAtTime(0, t);
    bg2.gain.linearRampToValueAtTime(.15, t + .03);
    bg2.gain.exponentialRampToValueAtTime(.001, t + dur * .7);
    b.start(t); b.stop(t + dur);
    musicNodes.push(b);

    t += dur;
    totalTime += dur;
  });

  setTimeout(() => { if (musicPlaying) { musicNodes = []; playMelodyLoop(); } }, totalTime * 1000 + 100);
}

// ---- Mute toggle ----
const muteBtn = document.getElementById('muteBtn');
muteBtn.addEventListener('click', e => {
  e.stopPropagation();
  muted = !muted;
  muteBtn.textContent = muted ? '🔇' : '🔊';
  if (muted) { masterGain && (masterGain.gain.value = 0); stopMusic(); }
  else { masterGain && (masterGain.gain.value = .7); if (state === 'playing') startMusic(); }
});

// ============================================================
//  SPAWN / RESET
// ============================================================
function spawnPipe() {
  const minY = 80, maxY = canvas.height - GROUND_H - pipeGap - 80;
  const topH = minY + Math.random() * (maxY - minY);
  const isGolden = score > 0 && score % 10 === 0 && pipes.length === 0;
  pipes.push({
    x: canvas.width + 10,
    topH,
    gap: pipeGap,
    passed: false,
    golden: isGolden,
    wobble: 0
  });
}

function resetGame() {
  score = 0; frame = 0; lives = MAX_LIVES;
  pipes = []; pipeTimer = 0; pipeSpeed = PIPE_SPEED_BASE;
  pipeGap = PIPE_GAP_BASE; particles = [];
  combo = 0; lastComboScore = 0;
  invincible = false; invincibleTimer = 0;
  bird.reset();
  updateHUD();
  updateLives();
}

// ============================================================
//  PARTICLES
// ============================================================
function spawnParticles(x, y, count, colors, speed = 4) {
  for (let i = 0; i < count; i++) {
    const angle = Math.random() * Math.PI * 2;
    const s = (Math.random() + .5) * speed;
    particles.push({
      x, y,
      vx: Math.cos(angle) * s,
      vy: Math.sin(angle) * s - 1,
      life: 1,
      decay: .025 + Math.random() * .03,
      r: 2 + Math.random() * 4,
      color: colors[Math.floor(Math.random() * colors.length)]
    });
  }
}

// ============================================================
//  DRAWING HELPERS
// ============================================================

// Sky gradient
function drawSky() {
  const grad = ctx.createLinearGradient(0, 0, 0, canvas.height);
  grad.addColorStop(0, '#050518');
  grad.addColorStop(.5, '#0d1535');
  grad.addColorStop(.85, '#1a2a50');
  grad.addColorStop(1, '#0a0a1a');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, canvas.width, canvas.height);
}

// Stars
function drawStars() {
  stars.forEach(s => {
    s.alpha += s.speed * .05;
    if (s.alpha > 1) { s.alpha = 0; s.x = Math.random() * canvas.width; }
    ctx.beginPath();
    ctx.arc(s.x, s.y, s.r, 0, Math.PI * 2);
    ctx.fillStyle = `rgba(255,255,255,${Math.abs(Math.sin(s.alpha * Math.PI))})`;
    ctx.fill();
  });
}

// Moon
function drawMoon() {
  const mx = canvas.width * .82, my = 60;
  ctx.save();
  const moonGrad = ctx.createRadialGradient(mx, my, 2, mx, my, 28);
  moonGrad.addColorStop(0, '#fffde0');
  moonGrad.addColorStop(.6, '#f5e8a0');
  moonGrad.addColorStop(1, 'rgba(245,232,160,0)');
  ctx.fillStyle = moonGrad;
  ctx.beginPath(); ctx.arc(mx, my, 28, 0, Math.PI * 2); ctx.fill();
  // glow
  ctx.shadowBlur = 30; ctx.shadowColor = '#f5e8a066';
  ctx.fillStyle = 'rgba(255,253,224,.7)';
  ctx.beginPath(); ctx.arc(mx, my, 20, 0, Math.PI * 2); ctx.fill();
  ctx.restore();
}

// Clouds
function drawClouds() {
  clouds.forEach(c => {
    if (state === 'playing') c.x -= c.speed;
    if (c.x + c.w < 0) { c.x = canvas.width + c.w; c.y = Math.random() * canvas.height * .5; }
    ctx.save();
    ctx.globalAlpha = c.alpha;
    ctx.fillStyle = '#fff';
    const drawBlob = (ox, oy, r) => {
      ctx.beginPath(); ctx.arc(c.x + ox, c.y + oy, r, 0, Math.PI * 2); ctx.fill();
    };
    drawBlob(0, 0, c.w * .25);
    drawBlob(c.w * .2, -c.w * .08, c.w * .2);
    drawBlob(c.w * .4, 0, c.w * .22);
    drawBlob(c.w * .6, -c.w * .05, c.w * .18);
    drawBlob(c.w * .8, 0, c.w * .15);
    ctx.restore();
  });
}

// Ground
function drawGround() {
  const gy = canvas.height - GROUND_H;
  // dirt
  const dg = ctx.createLinearGradient(0, gy, 0, canvas.height);
  dg.addColorStop(0, '#6b4c1e');
  dg.addColorStop(.3, '#4a320e');
  dg.addColorStop(1, '#2a1c06');
  ctx.fillStyle = dg;
  ctx.fillRect(0, gy, canvas.width, GROUND_H);
  // grass strip
  ctx.fillStyle = '#2d8c1e';
  ctx.fillRect(0, gy, canvas.width, 12);
  ctx.fillStyle = '#3ab020';
  ctx.fillRect(0, gy, canvas.width, 5);
  // neon line
  ctx.strokeStyle = '#39ff14';
  ctx.lineWidth = 1.5;
  ctx.shadowBlur = 8; ctx.shadowColor = '#39ff14';
  ctx.beginPath(); ctx.moveTo(0, gy + 12); ctx.lineTo(canvas.width, gy + 12);
  ctx.stroke();
  ctx.shadowBlur = 0;
  // scrolling detail tiles
  const tileW = 40;
  const offset = (frame * pipeSpeed * .6) % tileW;
  ctx.fillStyle = 'rgba(0,0,0,.15)';
  for (let tx = -offset; tx < canvas.width; tx += tileW) {
    ctx.fillRect(tx, gy + 14, 2, GROUND_H - 14);
  }
}

// Pipe
function drawPipe(p) {
  const neonColor = p.golden ? '#ffd700' : '#1aff6e';
  const darkColor = p.golden ? '#8a6500' : '#0d8a3a';
  const glowColor = p.golden ? '#ffd70066' : '#1aff6e44';

  ctx.save();
  ctx.shadowBlur = 12;
  ctx.shadowColor = glowColor;

  // TOP pipe
  const topY = p.topH;
  // shaft
  const tg = ctx.createLinearGradient(p.x, 0, p.x + PIPE_WIDTH, 0);
  tg.addColorStop(0, darkColor); tg.addColorStop(.3, neonColor); tg.addColorStop(1, darkColor);
  ctx.fillStyle = tg;
  ctx.fillRect(p.x, 0, PIPE_WIDTH, topY - 18);
  // cap
  ctx.fillStyle = neonColor;
  ctx.beginPath();
  ctx.roundRect(p.x - 6, topY - 20, PIPE_WIDTH + 12, 22, [0, 0, 4, 4]);
  ctx.fill();
  // inner shadow
  ctx.fillStyle = darkColor;
  ctx.fillRect(p.x + PIPE_WIDTH * .6, 0, PIPE_WIDTH * .15, topY - 18);

  // BOTTOM pipe
  const botY = p.topH + p.gap;
  const bh = canvas.height - GROUND_H - botY;
  const bg2 = ctx.createLinearGradient(p.x, 0, p.x + PIPE_WIDTH, 0);
  bg2.addColorStop(0, darkColor); bg2.addColorStop(.3, neonColor); bg2.addColorStop(1, darkColor);
  ctx.fillStyle = bg2;
  ctx.fillRect(p.x, botY + 20, PIPE_WIDTH, bh);
  // cap
  ctx.fillStyle = neonColor;
  ctx.beginPath();
  ctx.roundRect(p.x - 6, botY, PIPE_WIDTH + 12, 22, [4, 4, 0, 0]);
  ctx.fill();
  ctx.fillStyle = darkColor;
  ctx.fillRect(p.x + PIPE_WIDTH * .6, botY + 20, PIPE_WIDTH * .15, bh);

  // Highlight stripes
  ctx.fillStyle = 'rgba(255,255,255,.12)';
  ctx.fillRect(p.x + 8, 0, 6, topY - 18);
  ctx.fillRect(p.x + 8, botY + 20, 6, bh);

  ctx.restore();
}

// Bird
function drawBird(bx, by, angle) {
  ctx.save();
  ctx.translate(bx, by);
  ctx.rotate(angle);

  // Trail
  bird.trail.forEach((t, i) => {
    const a = (i / bird.trail.length) * .25;
    ctx.globalAlpha = a;
    ctx.fillStyle = '#f5e642';
    ctx.beginPath();
    ctx.arc(t.x - bx, t.y - by, BIRD_SIZE * .3 * (i / bird.trail.length), 0, Math.PI * 2);
    ctx.fill();
  });
  ctx.globalAlpha = 1;

  // Glow
  ctx.shadowBlur = 18; ctx.shadowColor = '#f5e642aa';

  // Body
  ctx.fillStyle = '#f5d800';
  ctx.beginPath();
  ctx.ellipse(0, 0, BIRD_SIZE * .55, BIRD_SIZE * .45, 0, 0, Math.PI * 2);
  ctx.fill();

  // Wing
  const wingOffset = Math.sin(bird.wingFrame * .3) * 6;
  ctx.fillStyle = '#e0b800';
  ctx.beginPath();
  ctx.ellipse(-4, wingOffset, BIRD_SIZE * .3, BIRD_SIZE * .18, -.3, 0, Math.PI * 2);
  ctx.fill();

  // Eye white
  ctx.fillStyle = '#fff';
  ctx.beginPath(); ctx.arc(10, -6, 9, 0, Math.PI * 2); ctx.fill();
  // Pupil
  ctx.fillStyle = '#111';
  ctx.beginPath(); ctx.arc(12, -5, 5, 0, Math.PI * 2); ctx.fill();
  // Shine
  ctx.fillStyle = '#fff';
  ctx.beginPath(); ctx.arc(14, -7, 2, 0, Math.PI * 2); ctx.fill();

  // Beak
  ctx.fillStyle = '#ff8c00';
  ctx.beginPath();
  ctx.moveTo(16, -1); ctx.lineTo(28, 2); ctx.lineTo(16, 5);
  ctx.closePath(); ctx.fill();

  // Cheek blush
  ctx.fillStyle = 'rgba(255,100,100,.35)';
  ctx.beginPath(); ctx.ellipse(6, 4, 7, 4, .3, 0, Math.PI * 2); ctx.fill();

  // Invincible shield
  if (invincible) {
    ctx.strokeStyle = `rgba(100,200,255,${.5 + .5 * Math.sin(frame * .2)})`;
    ctx.lineWidth = 3;
    ctx.shadowBlur = 20; ctx.shadowColor = '#00cfff';
    ctx.beginPath(); ctx.arc(0, 0, BIRD_SIZE * .7, 0, Math.PI * 2); ctx.stroke();
  }

  ctx.restore();
}

// Particles
function drawParticles() {
  particles.forEach(p => {
    ctx.save();
    ctx.globalAlpha = p.life;
    ctx.fillStyle = p.color;
    ctx.shadowBlur = 8; ctx.shadowColor = p.color;
    ctx.beginPath(); ctx.arc(p.x, p.y, p.r, 0, Math.PI * 2); ctx.fill();
    ctx.restore();
  });
}

// ============================================================
//  HUD
// ============================================================
function updateHUD() {
  const el = document.getElementById('scoreDisplay');
  el.textContent = score;
  el.style.animation = 'none';
  requestAnimationFrame(() => { el.style.animation = 'scorePop .15s ease-out'; });
}

function updateLives() {
  const el = document.getElementById('livesDisplay');
  el.innerHTML = '';
  for (let i = 0; i < MAX_LIVES; i++) {
    el.innerHTML += i < lives ? '❤️' : '🖤';
  }
}

// ============================================================
//  COMBO
// ============================================================
function showComboPopup(text) {
  const el = document.createElement('div');
  el.className = 'combo-popup';
  el.textContent = text;
  container.appendChild(el);
  setTimeout(() => el.remove(), 900);
}

// ============================================================
//  COLLISION
// ============================================================
function circleRect(cx, cy, cr, rx, ry, rw, rh) {
  const nx = Math.max(rx, Math.min(cx, rx + rw));
  const ny = Math.max(ry, Math.min(cy, ry + rh));
  return (cx - nx) ** 2 + (cy - ny) ** 2 < cr ** 2;
}

function checkCollisions() {
  const r = BIRD_SIZE * .38;
  // Ground/ceiling
  if (bird.y + r >= canvas.height - GROUND_H || bird.y - r <= 0) return true;
  // Pipes
  for (const p of pipes) {
    if (circleRect(bird.x, bird.y, r, p.x, 0, PIPE_WIDTH, p.topH - 18)) return true;
    if (circleRect(bird.x, bird.y, r, p.x, p.topH + p.gap + 20, PIPE_WIDTH, canvas.height)) return true;
  }
  return false;
}

// ============================================================
//  DIFFICULTY SCALING
// ============================================================
function updateDifficulty() {
  pipeSpeed = PIPE_SPEED_BASE + score * .06;
  pipeGap = Math.max(110, PIPE_GAP_BASE - score * 1.2);
  pipeInterval = Math.max(75, 110 - score * .8);
}

// ============================================================
//  MAIN GAME LOOP
// ============================================================
let lastTime = 0;
function gameLoop(ts) {
  requestAnimationFrame(gameLoop);
  const dt = Math.min((ts - lastTime) / 16.67, 3);
  lastTime = ts;

  // Draw background
  drawSky();
  drawMoon();
  drawStars();
  drawClouds();

  if (state === 'playing' || state === 'over') {
    // Update bird
    if (state === 'playing') {
      bird.vy += GRAVITY * dt;
      bird.vy = Math.min(bird.vy, 14);
      bird.y += bird.vy * dt;
      bird.angle = Math.max(-0.5, Math.min(Math.PI / 3, bird.vy * 0.055));
      bird.wingTimer += dt;
      bird.wingFrame += dt;

      // Trail
      bird.trail.push({ x: bird.x, y: bird.y });
      if (bird.trail.length > 8) bird.trail.shift();

      // Invincible timer
      if (invincible) {
        invincibleTimer -= dt;
        if (invincibleTimer <= 0) { invincible = false; }
      }

      // Pipes
      pipeTimer += dt;
      if (pipeTimer >= pipeInterval) { spawnPipe(); pipeTimer = 0; }

      pipes.forEach(p => {
        p.x -= pipeSpeed * dt;
        // Score
        if (!p.passed && p.x + PIPE_WIDTH < bird.x) {
          p.passed = true;
          score += p.golden ? 5 : 1;
          combo++;
          if (p.golden) {
            spawnParticles(bird.x, bird.y, 24, ['#ffd700','#fff','#ffaa00'], 6);
            sfxScore(); sfxScore();
            showComboPopup('⭐ GOLDEN +5!');
          } else {
            sfxScore();
            if (combo >= 2) {
              sfxCombo(combo);
              showComboPopup(`🔥 x${combo} COMBO!`);
              spawnParticles(bird.x, bird.y, 12, ['#f5e642','#ff9900','#fff']);
            } else {
              spawnParticles(bird.x, bird.y, 6, ['#f5e642','#fff','#00cfff']);
            }
          }
          updateDifficulty();
          updateHUD();
        }
      });

      pipes = pipes.filter(p => p.x + PIPE_WIDTH > -20);

      // Collision
      if (!invincible && checkCollisions()) {
        lives--;
        sfxHit();
        container.classList.add('shake');
        setTimeout(() => container.classList.remove('shake'), 400);
        spawnParticles(bird.x, bird.y, 20, ['#ff2d78','#ff6600','#ffcc00'], 5);
        combo = 0;
        if (lives <= 0) {
          sfxDie();
          state = 'over';
          if (score > highScore) {
            highScore = score;
            localStorage.setItem('flippyHS', highScore);
          }
          showGameOver();
        } else {
          // Brief invincibility
          invincible = true; invincibleTimer = 120;
          updateLives();
          // Reset bird position
          bird.y = canvas.height * 0.4; bird.vy = 0;
        }
      }

      frame += dt;
    }

    // Draw pipes
    pipes.forEach(drawPipe);

    // Draw bird
    drawBird(bird.x, bird.y, bird.angle);

    // Draw particles
    particles.forEach(p => {
      p.x += p.vx; p.y += p.vy; p.vy += .12; p.life -= p.decay;
    });
    particles = particles.filter(p => p.life > 0);
    drawParticles();
  }

  drawGround();

  // Idle bird on screens
  if (state === 'start') {
    // animated bird on canvas behind overlay
  }
}

requestAnimationFrame(gameLoop);

// ============================================================
//  SCREEN MANAGEMENT
// ============================================================
function showStart() {
  state = 'start';
  document.getElementById('startScreen').classList.add('active');
  document.getElementById('startScreen').classList.remove('hidden');
  document.getElementById('gameOverScreen').classList.remove('active');
  document.getElementById('gameOverScreen').classList.add('hidden');
  document.getElementById('hud').style.opacity = '0';
  document.getElementById('startHighScore').textContent = `BEST: ${highScore}`;
  initStars();
  initClouds();
}

function startGame() {
  document.getElementById('startScreen').classList.remove('active');
  document.getElementById('startScreen').classList.add('hidden');
  document.getElementById('hud').style.opacity = '1';
  resetGame();
  state = 'playing';
  initAudio();
  if (audioCtx && audioCtx.state === 'suspended') audioCtx.resume();
  startMusic();
}

function showGameOver() {
  stopMusic();
  document.getElementById('gameOverScreen').classList.add('active');
  document.getElementById('gameOverScreen').classList.remove('hidden');
  document.getElementById('finalScore').textContent = score;
  document.getElementById('finalBest').textContent = `BEST: ${highScore}`;
  const medal = score >= 40 ? '🥇' : score >= 20 ? '🥈' : score >= 10 ? '🥉' : '💀';
  document.getElementById('medal').textContent = medal;
}

// ============================================================
//  INPUT
// ============================================================
function flap() {
  if (state === 'start') { startGame(); return; }
  if (state === 'playing') {
    bird.vy = FLAP;
    bird.flapped = true;
    sfxFlap();
    spawnParticles(bird.x - 10, bird.y + 8, 5, ['#f5e64288','#fff8'], 2);
  }
}

// Touch
let touchStartY = 0;
document.addEventListener('touchstart', e => {
  if (e.target === muteBtn || e.target.closest('#gameOverScreen button')) return;
  touchStartY = e.touches[0].clientY;
  flap();
}, { passive: true });

// Keyboard
document.addEventListener('keydown', e => {
  if (['Space', 'ArrowUp', 'KeyW'].includes(e.code)) { e.preventDefault(); flap(); }
});

// Buttons
document.getElementById('restartBtn').addEventListener('click', e => {
  e.stopPropagation();
  document.getElementById('gameOverScreen').classList.remove('active');
  document.getElementById('gameOverScreen').classList.add('hidden');
  startGame();
});

e.stopPropagation();
const text = `I scored ${score} on Flippy Bird Neon Edition! 🐦⚡ Beat me!`;
if (navigator.share) {
  navigator.share({ title: 'Flippy Bird', text }).catch(() => {});
} else {
  navigator.clipboard.writeText(text).then(() => {
    document.getElementById('shareBtn').textContent = '✓ COPIED!';
    setTimeout(() => document.getElementById('shareBtn').textContent = '⇪ SHARE', 2000);
  });
 }

// ============================================================
//  INIT
// ============================================================
showStart();
initStars();
initClouds();