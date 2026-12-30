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
    this.audio = null;
    this.loadTimer = null;
    this.currentSongId = null;
    this.step = 0;
  }

  playSynth(songIdOrUrl) {
    const preset = window.SONGS_LIBRARY.find((s) => s.id === songIdOrUrl);
    const h = hashKey(String(songIdOrUrl));
    const notes = preset ? preset.notes : SCALES[h % SCALES.length];
    const tempo = preset ? preset.tempo : 360 + (h % 5) * 40;
    const wave = preset ? preset.wave : h % 2 === 0 ? 'sine' : 'triangle';

    const AudioCtx = window.AudioContext || window.webkitAudioContext;
    if (!AudioCtx) return;

    if (!this.ctx) this.ctx = new AudioCtx();
    if (this.ctx.state === 'suspended') {
      this.ctx.resume().catch(() => {});
    }

    this.step = 0;
    const triggerNote = () => {
      if (!this.ctx || this.currentSongId !== songIdOrUrl) return;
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
    this.timer = setInterval(triggerNote, tempo);
  }

  play(songIdOrUrl) {
    if (!songIdOrUrl) return;
    if (this.currentSongId === songIdOrUrl && (this.timer || (this.audio && !this.audio.paused))) {
      return;
    }

    this.stop();
    this.currentSongId = songIdOrUrl;

    if (songIdOrUrl.startsWith('http://') || songIdOrUrl.startsWith('https://')) {
      const audio = new Audio(songIdOrUrl);
      audio.loop = true;
      audio.volume = 0.85;
      this.audio = audio;

      let fellBack = false;
      let started = false;
      const fallbackToSynth = () => {
        if (fellBack || this.currentSongId !== songIdOrUrl) return;
        fellBack = true;
        if (this.loadTimer) {
          clearTimeout(this.loadTimer);
          this.loadTimer = null;
        }
        if (this.audio) {
          this.audio.pause();
          this.audio = null;
        }
        this.playSynth(songIdOrUrl);
      };

      audio.addEventListener('playing', () => {
        started = true;
        if (this.loadTimer) {
          clearTimeout(this.loadTimer);
          this.loadTimer = null;
        }
      });

      audio.addEventListener('error', fallbackToSynth);

      // If external audio doesn't start playing within 1.8s (codec/network), fall back to synth
      this.loadTimer = setTimeout(() => {
        if (!started) fallbackToSynth();
      }, 1800);

      const p = audio.play();
      if (p && typeof p.catch === 'function') {
        p.catch(fallbackToSynth);
      }
      return;
    }

    this.playSynth(songIdOrUrl);
  }

  stop() {
    if (this.loadTimer) {
      clearTimeout(this.loadTimer);
      this.loadTimer = null;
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
  }
}

window.musicPlayer = new MusicPlayer();
