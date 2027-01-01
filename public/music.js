window.SONGS_LIBRARY = [
  { id: 'dhun_peace', title: 'Swaminarayan Dhun • Peaceful', artist: 'Devotional Chimes', tempo: 460, wave: 'sine', notes: [261.63, 293.66, 329.63, 392.0, 440.0, 392.0, 329.63, 293.66] },
  { id: 'flute_morning', title: 'Vrindavan Flute • Morning Raag', artist: 'Bansuri Instrumental', tempo: 420, wave: 'triangle', notes: [329.63, 392.0, 440.0, 523.25, 440.0, 392.0, 349.23, 329.63] },
  { id: 'aarti_bells', title: 'Mandir Aarti • Sacred Bells', artist: 'Temple Chimes', tempo: 380, wave: 'sine', notes: [523.25, 659.25, 783.99, 659.25, 587.33, 659.25, 523.25, 392.0] },
  { id: 'kirtan_joy', title: 'Joyful Kirtan • Rhythm', artist: 'Satsang Beats', tempo: 310, wave: 'triangle', notes: [392.0, 440.0, 523.25, 587.33, 523.25, 440.0, 392.0, 329.63] },
];

const SCALES = [
  [261.63, 293.66, 329.63, 392.0, 440.0, 523.25, 440.0, 392.0],
  [293.66, 329.63, 369.99, 440.0, 493.88, 587.33, 493.88, 440.0],
  [329.63, 392.0, 440.0, 493.88, 587.33, 523.25, 440.0, 392.0],
  [220.0, 261.63, 293.66, 329.63, 392.0, 440.0, 392.0, 329.63],
];

function hashKey(str) {
  let h = 0;
  for (let i = 0; i < str.length; i += 1) {
    h = (h * 31 + str.charCodeAt(i)) >>> 0;
  }
  return h;
}

class MusicPlayer {
  constructor() {
    this.ctx = null;
    this.timer = null;
    this.stateTimer = null;
    this.audio = null;
    this.loadTimer = null;
    this.currentSongId = null;
    this.step = 0;
    this.trimStart = 0;
    this.trimEnd = null;
    this.playing = false;
    this.isSynth = false;
    this.synthOffset = 0;
    this.synthStartedAt = 0;
    this.onStateChange = null;
  }

  normalizeTrim(options = {}) {
    let start = Number(options.start);
    if (!Number.isFinite(start) || start < 0) start = 0;
    let end = options.end === null || options.end === undefined ? null : Number(options.end);
    if (!Number.isFinite(end) || end <= start) end = null;
    return { start, end };
  }

  getDuration() {
    if (this.audio && Number.isFinite(this.audio.duration) && this.audio.duration > 0) {
      return this.audio.duration;
    }
    return null;
  }

  getCurrentTime() {
    if (this.audio) return this.audio.currentTime || 0;
    if (this.isSynth) {
      if (!this.playing) return this.synthOffset;
      return this.synthOffset + (performance.now() - this.synthStartedAt) / 1000;
    }
    return this.trimStart || 0;
  }

  getState() {
    return {
      songId: this.currentSongId,
      currentTime: this.getCurrentTime(),
      duration: this.getDuration(),
      playing: this.playing,
      paused: Boolean(this.currentSongId) && !this.playing,
      start: this.trimStart,
      end: this.trimEnd,
      isSynth: this.isSynth,
    };
  }

  emitState() {
    if (typeof this.onStateChange === 'function') {
      try {
        this.onStateChange(this.getState());
      } catch {
        // A UI callback must never break playback.
      }
    }
  }

  startStateTimer() {
    if (this.stateTimer) return;
    this.stateTimer = setInterval(() => {
      this.checkTrimEnd();
      this.emitState();
    }, 200);
  }

  checkTrimEnd() {
    if (!this.currentSongId || !this.playing) return;
    const end = this.trimEnd;
    if (end === null || end === undefined) return;
    if (this.getCurrentTime() >= end - 0.03) {
      this.seekTo(this.trimStart, { keepPlaying: true });
    }
  }

  playSynth(songIdOrUrl, offset = this.trimStart) {
    const preset = window.SONGS_LIBRARY.find((s) => s.id === songIdOrUrl);
    const h = hashKey(String(songIdOrUrl));
    const notes = preset ? preset.notes : SCALES[h % SCALES.length];
    const tempo = preset ? preset.tempo : 360 + (h % 5) * 40;
    const wave = preset ? preset.wave : h % 2 === 0 ? 'sine' : 'triangle';

    const AudioCtx = window.AudioContext || window.webkitAudioContext;
    this.isSynth = true;
    this.synthOffset = offset;
    this.synthStartedAt = performance.now();
    this.playing = true;
    this.startStateTimer();
    this.emitState();
    if (!AudioCtx) return;

    if (!this.ctx) this.ctx = new AudioCtx();
    if (this.ctx.state === 'suspended') {
      this.ctx.resume().catch(() => {});
    }

    this.step = Math.floor((offset * 1000) / tempo);
    const triggerNote = () => {
      if (!this.ctx || this.currentSongId !== songIdOrUrl || !this.playing) return;
      if (this.ctx.state === 'suspended') {
        this.ctx.resume().catch(() => {});
      }
      const now = this.ctx.currentTime;
      const freq = notes[this.step % notes.length];
      this.step += 1;

      const osc = this.ctx.createOscillator();
      const osc2 = this.ctx.createOscillator();
      const gain = this.ctx.createGain();

      osc.type = wave;
      osc.frequency.setValueAtTime(freq, now);

      osc2.type = 'sine';
      osc2.frequency.setValueAtTime(freq * 2, now);

      gain.gain.setValueAtTime(0.001, now);
      gain.gain.exponentialRampToValueAtTime(0.16, now + 0.04);
      gain.gain.exponentialRampToValueAtTime(0.0001, now + tempo / 1000);

      const gain2 = this.ctx.createGain();
      gain2.gain.setValueAtTime(0.001, now);
      gain2.gain.exponentialRampToValueAtTime(0.04, now + 0.04);
      gain2.gain.exponentialRampToValueAtTime(0.0001, now + tempo / 1000);

      osc.connect(gain);
      osc2.connect(gain2);
      gain.connect(this.ctx.destination);
      gain2.connect(this.ctx.destination);

      osc.start(now);
      osc2.start(now);
      osc.stop(now + tempo / 1000 + 0.05);
      osc2.stop(now + tempo / 1000 + 0.05);
    };

    triggerNote();
    if (this.timer) clearInterval(this.timer);
    this.timer = setInterval(triggerNote, tempo);
  }

  play(songIdOrUrl, options = {}) {
    if (!songIdOrUrl) return;
    const trim = this.normalizeTrim(options);

    if (this.currentSongId === songIdOrUrl && (this.audio || this.isSynth)) {
      const trimChanged = trim.start !== this.trimStart || trim.end !== this.trimEnd;
      this.trimStart = trim.start;
      this.trimEnd = trim.end;
      if (trimChanged) this.seekTo(trim.start, { keepPlaying: true });
      if (!this.playing) this.resume();
      this.emitState();
      return;
    }

    this.stop();
    this.currentSongId = songIdOrUrl;
    this.trimStart = trim.start;
    this.trimEnd = trim.end;
    this.playing = true;
    this.startStateTimer();

    if (
      songIdOrUrl.startsWith('http://') ||
      songIdOrUrl.startsWith('https://') ||
      songIdOrUrl.startsWith('data:audio/')
    ) {
      const audio = new Audio(songIdOrUrl);
      audio.loop = false;
      audio.volume = 0.85;
      audio.preload = 'metadata';
      this.audio = audio;
      this.isSynth = false;

      let fellBack = false;
      let started = false;
      const fallbackToSynth = () => {
        if (fellBack || this.currentSongId !== songIdOrUrl) return;
        fellBack = true;
        if (this.loadTimer) {
          clearTimeout(this.loadTimer);
          this.loadTimer = null;
        }
        if (this.audio === audio) {
          audio.pause();
          this.audio = null;
        }
        this.playSynth(songIdOrUrl, this.trimStart);
      };

      const seekToTrimStart = () => {
        if (this.currentSongId !== songIdOrUrl || this.audio !== audio) return;
        try {
          if (Math.abs((audio.currentTime || 0) - this.trimStart) > 0.25) {
            audio.currentTime = this.trimStart;
          }
        } catch {
          // Metadata may not be ready yet; loadedmetadata will retry.
        }
        this.emitState();
      };

      audio.addEventListener('loadedmetadata', seekToTrimStart);
      audio.addEventListener('durationchange', () => this.emitState());
      audio.addEventListener('timeupdate', () => {
        this.checkTrimEnd();
        this.emitState();
      });
      audio.addEventListener('seeked', () => this.emitState());
      audio.addEventListener('canplay', () => {
        started = true;
        if (this.loadTimer) {
          clearTimeout(this.loadTimer);
          this.loadTimer = null;
        }
      });
      audio.addEventListener('playing', () => {
        started = true;
        this.playing = true;
        if (this.loadTimer) {
          clearTimeout(this.loadTimer);
          this.loadTimer = null;
        }
        this.emitState();
      });
      audio.addEventListener('pause', () => {
        if (this.currentSongId === songIdOrUrl && this.audio === audio) {
          // checkTrimEnd seeks without pausing; only reflect real pauses here
          // when pause() was called through this player.
          this.emitState();
        }
      });
      audio.addEventListener('ended', () => {
        if (this.currentSongId !== songIdOrUrl || this.audio !== audio) return;
        try {
          audio.currentTime = this.trimStart;
        } catch {
          // Ignore seek errors on ended media.
        }
        if (this.playing) audio.play().catch(() => {});
        this.emitState();
      });
      audio.addEventListener('error', fallbackToSynth);

      seekToTrimStart();
      // Allow up to 8s for full-length Archive.org redirects/buffering before falling back to synth.
      this.loadTimer = setTimeout(() => {
        if (!started && this.playing) fallbackToSynth();
      }, 8000);

      const p = audio.play();
      if (p && typeof p.catch === 'function') {
        p.catch(fallbackToSynth);
      }
      this.emitState();
      return;
    }

    this.playSynth(songIdOrUrl, this.trimStart);
  }

  pause() {
    if (!this.currentSongId) return;
    if (this.audio) {
      this.audio.pause();
    } else if (this.isSynth) {
      this.synthOffset = this.getCurrentTime();
      if (this.timer) {
        clearInterval(this.timer);
        this.timer = null;
      }
    }
    this.playing = false;
    this.emitState();
  }

  resume() {
    if (!this.currentSongId) return;
    if (this.audio) {
      this.playing = true;
      const p = this.audio.play();
      if (p && typeof p.catch === 'function') p.catch(() => {});
    } else if (this.isSynth) {
      this.playSynth(this.currentSongId, this.synthOffset);
      return;
    }
    this.emitState();
  }

  toggle() {
    if (!this.currentSongId) return false;
    if (this.playing) this.pause();
    else this.resume();
    return this.playing;
  }

  setTrim(start, end) {
    const trim = this.normalizeTrim({ start, end });
    this.trimStart = trim.start;
    this.trimEnd = trim.end;
    const now = this.getCurrentTime();
    if (now < trim.start || (trim.end !== null && now >= trim.end)) {
      this.seekTo(trim.start, { keepPlaying: true });
    }
    this.emitState();
  }

  seekTo(seconds, options = {}) {
    if (!this.currentSongId) return;
    let target = Number(seconds);
    if (!Number.isFinite(target)) return;
    const duration = this.getDuration();
    const max = this.trimEnd !== null ? this.trimEnd : duration;
    target = Math.max(this.trimStart || 0, target);
    if (max !== null && max !== undefined && Number.isFinite(max)) {
      // Keep a tiny margin before trim end so loop check does not bounce instantly.
      target = Math.min(target, Math.max(this.trimStart || 0, max - 0.05));
    }
    if (duration) target = Math.min(target, Math.max(0, duration - 0.05));

    if (this.audio) {
      try {
        this.audio.currentTime = target;
      } catch {
        // Seek can fail before metadata loads; loadedmetadata seeks to trim start.
      }
      if (options.keepPlaying && this.playing && this.audio.paused) {
        const p = this.audio.play();
        if (p && typeof p.catch === 'function') p.catch(() => {});
      }
    } else if (this.isSynth) {
      const wasPlaying = this.playing;
      this.synthOffset = target;
      this.synthStartedAt = performance.now();
      if (wasPlaying) {
        if (this.timer) {
          clearInterval(this.timer);
          this.timer = null;
        }
        this.playSynth(this.currentSongId, target);
        return;
      }
    }
    this.emitState();
  }

  seekBy(seconds) {
    const delta = Number(seconds);
    if (!Number.isFinite(delta)) return;
    this.seekTo(this.getCurrentTime() + delta, { keepPlaying: true });
  }

  stop() {
    if (this.loadTimer) {
      clearTimeout(this.loadTimer);
      this.loadTimer = null;
    }
    if (this.stateTimer) {
      clearInterval(this.stateTimer);
      this.stateTimer = null;
    }
    if (this.audio) {
      this.audio.pause();
      this.audio.src = '';
      this.audio = null;
    }
    if (this.timer) {
      clearInterval(this.timer);
      this.timer = null;
    }
    this.currentSongId = null;
    this.playing = false;
    this.isSynth = false;
    this.trimStart = 0;
    this.trimEnd = null;
    this.synthOffset = 0;
    this.emitState();
  }
}

window.musicPlayer = new MusicPlayer();
