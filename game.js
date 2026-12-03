(() => {
  'use strict';

  const byId = id => document.getElementById(id);
  const arena = byId('arena');
  const flight = byId('flight');
  const marker = byId('timingMarker');
  const primary = byId('primary');
  const actionLabel = byId('actionLabel');
  const timeHint = byId('timeHint');
  const stageNote = byId('stageNote');
  const sound = byId('sound');
  const pause = byId('pause');
  const rules = byId('rules');
  const lives = byId('lives');
  const reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)');
  const catchWindow = 0.72;
  const target = 6;
  const bestKey = 'heart-rally.best.v1';

  let state = 'idle';
  let phase = 'flight';
  let caught = 0;
  let remaining = 3;
  let toRight = true;
  let best = 0;
  let muted = false;
  let audio;
  let frame = 0;
  let phaseStart = 0;
  let elapsedAtPause = 0;
  let manualPause = false;
  let dialogPause = false;
  let paused = false;
  let note = stageNote.textContent;

  try {
    const saved = Number(localStorage.getItem(bestKey));
    if (Number.isInteger(saved) && saved >= 0 && saved <= target) best = saved;
  } catch {
    // The current session still keeps its best rally when storage is unavailable.
  }

  function updateStats() {
    byId('rally').textContent = String(caught).padStart(2, '0');
    byId('best').textContent = String(best).padStart(2, '0');
    lives.setAttribute('aria-label', remaining + (remaining === 1 ? ' life left' : ' lives left'));
    lives.querySelectorAll('.life').forEach((life, i) => life.classList.toggle('lost', i >= remaining));
  }

  function unlockAudio() {
    if (muted) return;
    const Context = window.AudioContext || window.webkitAudioContext;
    if (!Context) return;
    try {
      audio ??= new Context();
      if (audio.state === 'suspended') audio.resume().catch(() => {});
    } catch {
      // Audio is optional on devices that prevent Web Audio playback.
    }
  }

  function chime(notes) {
    if (muted || !audio || audio.state !== 'running') return;
    notes.forEach((hz, i) => {
      const osc = audio.createOscillator();
      const volume = audio.createGain();
      const start = audio.currentTime + i * 0.09;
      osc.type = 'triangle';
      osc.frequency.value = hz;
      volume.gain.setValueAtTime(0.0001, start);
      volume.gain.exponentialRampToValueAtTime(0.065, start + 0.008);
      volume.gain.exponentialRampToValueAtTime(0.0001, start + 0.13);
      osc.connect(volume);
      volume.connect(audio.destination);
      osc.start(start);
      osc.stop(start + 0.14);
    });
  }

  function say(message) {
    note = message;
    stageNote.textContent = message;
  }

  function setState(next) {
    state = next;
    arena.dataset.state = next;
    if (pause) pause.disabled = next !== 'playing';
    if (next !== 'playing') arena.dataset.catchable = 'false';
  }

  function hint(text) {
    if (timeHint.textContent !== text) timeHint.textContent = text;
  }

  function duration() {
    return 2200 - caught * 100;
  }

  function renderFlight(progress) {
    const leftX = Number(arena.dataset.leftX ?? 31);
    const rightX = Number(arena.dataset.rightX ?? 69);
    const leftY = Number(arena.dataset.leftY ?? 63);
    const rightY = Number(arena.dataset.rightY ?? 63);
    const arc = Math.min(progress / 0.94, 1);
    const horizontal = toRight ? arc : 1 - arc;
    const lift = reducedMotion.matches ? 0 : 24 * Math.sin(Math.PI * arc);
    flight.style.left = (leftX + (rightX - leftX) * horizontal) + '%';
    flight.style.top = (leftY + (rightY - leftY) * horizontal - lift) + '%';
    marker.style.left = Math.min(100, progress * 100) + '%';
    const catchable = progress >= catchWindow;
    arena.dataset.catchable = String(catchable);
    hint(catchable ? 'Catch now!' : 'Watch the marker');
  }

  function nextFrame() {
    cancelAnimationFrame(frame);
    frame = requestAnimationFrame(tick);
  }

  function launch(now) {
    phase = 'flight';
    phaseStart = now;
    arena.dataset.receiver = toRight ? 'right' : 'left';
    actionLabel.textContent = 'Catch';
    say('Catch the heart when the marker reaches the mint zone.');
    renderFlight(0);
    nextFrame();
  }

  function tick(now) {
    if (state !== 'playing' || paused) return;
    const elapsed = now - phaseStart;
    if (phase === 'return') {
      if (elapsed >= 550) {
        toRight = !toRight;
        launch(now);
        return;
      }
    } else {
      const progress = elapsed / duration();
      if (progress > 1) {
        miss(false);
        return;
      }
      renderFlight(progress);
    }
    nextFrame();
  }

  function miss(early) {
    cancelAnimationFrame(frame);
    remaining--;
    updateStats();
    chime([330, 220]);
    if (!early) renderFlight(1);
    setState(remaining > 0 ? 'missed' : 'over');
    hint(early ? 'Too early' : 'Too late');
    if (remaining > 0) {
      actionLabel.textContent = 'Serve again';
      say(early ? 'A little early! Wait for the mint zone.' : 'Just missed! Try catching a little sooner.');
    } else {
      actionLabel.textContent = 'Play again';
      say('Out of lives. You caught ' + caught + ' of ' + target + ' hearts.');
    }
  }

  function catchHeart(now) {
    if (phase !== 'flight') return;
    const progress = (now - phaseStart) / duration();
    if (progress < catchWindow || progress > 1) {
      miss(progress < catchWindow);
      return;
    }

    caught++;
    if (caught > best) {
      best = caught;
      try {
        localStorage.setItem(bestKey, String(best));
      } catch {
        // The best score remains available until the page closes.
      }
    }
    updateStats();
    renderFlight(1);
    arena.dataset.catchable = 'false';
    if (caught === target) {
      cancelAnimationFrame(frame);
      setState('won');
      chime([523, 659, 784, 1047]);
      hint('Rally complete');
      actionLabel.textContent = 'Play again';
      say('Six catches! The two sweethearts share a victory kiss.');
      return;
    }

    phase = 'return';
    phaseStart = now;
    hint('Caught!');
    actionLabel.textContent = 'Caught!';
    say(caught + ' of ' + target + ' caught. Back it goes!');
    chime([587, 784]);
    nextFrame();
  }

  function applyPause() {
    const next = state === 'playing' && (manualPause || dialogPause);
    if (next === paused) return;
    paused = next;
    arena.dataset.paused = String(paused);
    if (pause) {
      pause.setAttribute('aria-pressed', String(paused));
      pause.setAttribute('aria-label', paused ? 'Resume game' : 'Pause game');
      if (byId('pauseLabel')) byId('pauseLabel').textContent = paused ? 'Resume' : 'Pause';
    }
    if (paused) {
      elapsedAtPause = performance.now() - phaseStart;
      cancelAnimationFrame(frame);
      actionLabel.textContent = 'Resume';
      stageNote.textContent = 'Game paused.';
    } else {
      phaseStart = performance.now() - elapsedAtPause;
      actionLabel.textContent = phase === 'return' ? 'Caught!' : 'Catch';
      stageNote.textContent = note;
      nextFrame();
    }
  }

  function action() {
    if (rules.open) return;
    unlockAudio();
    if (paused) {
      manualPause = false;
      applyPause();
      return;
    }
    if (state === 'playing') {
      catchHeart(performance.now());
      return;
    }
    if (state !== 'missed') {
      caught = 0;
      remaining = 3;
      toRight = true;
      updateStats();
    }
    setState('playing');
    chime([523]);
    launch(performance.now());
  }

  primary.addEventListener('click', action);
  arena.addEventListener('click', event => {
    if (state === 'playing' && !event.target.closest('button, a, dialog')) action();
  });
  document.addEventListener('keydown', event => {
    if (event.code !== 'Space' || rules.open || event.altKey || event.ctrlKey || event.metaKey) return;
    const interactive = event.target.closest('button, input, select, textarea, a, [contenteditable="true"]');
    if (interactive && interactive !== primary) return;
    event.preventDefault();
    if (!event.repeat) action();
  });

  pause?.addEventListener('click', () => {
    manualPause = !manualPause;
    applyPause();
    if (!paused) primary.focus({ preventScroll: true });
  });
  document.addEventListener('visibilitychange', () => {
    if (document.hidden && state === 'playing') {
      manualPause = true;
      applyPause();
    }
  });

  byId('help').addEventListener('click', () => {
    dialogPause = true;
    applyPause();
    rules.showModal();
  });
  byId('closeRules').addEventListener('click', () => rules.close());
  rules.addEventListener('click', event => {
    if (event.target !== rules) return;
    const box = rules.getBoundingClientRect();
    if (event.clientX < box.left || event.clientX > box.right || event.clientY < box.top || event.clientY > box.bottom) rules.close();
  });
  rules.addEventListener('close', () => {
    dialogPause = false;
    applyPause();
    if (state === 'playing') primary.focus({ preventScroll: true });
  });

  function updateSound() {
    sound.setAttribute('aria-pressed', String(!muted));
    byId('soundLabel').textContent = muted ? 'Sound off' : 'Sound on';
  }
  sound.addEventListener('click', () => {
    muted = !muted;
    if (!muted) {
      unlockAudio();
      chime([659]);
    }
    updateSound();
    if (state === 'playing') primary.focus({ preventScroll: true });
  });

  updateStats();
  updateSound();
  setState('idle');
  arena.dataset.paused = 'false';
})();
