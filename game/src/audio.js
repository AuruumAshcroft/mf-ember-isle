// Sound, synthesized live with WebAudio: no audio files, no network.
// Every effect is a short envelope over an oscillator or a burst of filtered
// noise. The context is created lazily on the first user gesture; in a
// screenshot run there is no gesture, so every call guards for a missing
// context and stays silent instead of throwing.

export function createSound() {
  let ctx = null;
  let muted = false;
  let rainNodes = null;

  function ensure() {
    if (ctx) return ctx;
    try {
      const AC = window.AudioContext || window.webkitAudioContext;
      if (!AC) return null;
      ctx = new AC();
    } catch {
      ctx = null;
    }
    return ctx;
  }

  function tone(freq, dur, type, gain, slideTo) {
    const ac = ensure();
    if (!ac || muted) return;
    try {
      const osc = ac.createOscillator();
      const g = ac.createGain();
      osc.type = type;
      osc.frequency.setValueAtTime(freq, ac.currentTime);
      if (slideTo) osc.frequency.exponentialRampToValueAtTime(Math.max(20, slideTo), ac.currentTime + dur);
      g.gain.setValueAtTime(gain, ac.currentTime);
      g.gain.exponentialRampToValueAtTime(0.0001, ac.currentTime + dur);
      osc.connect(g);
      g.connect(ac.destination);
      osc.start();
      osc.stop(ac.currentTime + dur + 0.02);
    } catch {
      // Audio is decoration; a failure here must never break the game.
    }
  }

  // Play a tone after a short delay, for two- and three-note chimes.
  // The guard lives in tone(), so a delayed note is silent, never an error,
  // when there is still no audio context.
  function scheduleTone(delayMs, freq, dur, type, gain, slideTo) {
    setTimeout(() => tone(freq, dur, type, gain, slideTo), delayMs);
  }

  function noise(dur, filterFreq, gain, type) {
    const ac = ensure();
    if (!ac || muted) return;
    try {
      const len = Math.max(1, Math.floor(ac.sampleRate * dur));
      const buf = ac.createBuffer(1, len, ac.sampleRate);
      const data = buf.getChannelData(0);
      for (let i = 0; i < len; i += 1) data[i] = (Math.random() * 2 - 1) * (1 - i / len);
      const src = ac.createBufferSource();
      src.buffer = buf;
      const filter = ac.createBiquadFilter();
      filter.type = type || 'bandpass';
      filter.frequency.value = filterFreq;
      const g = ac.createGain();
      g.gain.setValueAtTime(gain, ac.currentTime);
      g.gain.exponentialRampToValueAtTime(0.0001, ac.currentTime + dur);
      src.connect(filter);
      filter.connect(g);
      g.connect(ac.destination);
      src.start();
    } catch {
      // See tone(): never let sound break play.
    }
  }

  // A reusable looped-noise bed (rain, wind): one buffer, looped, lowpassed.
  function startLoop(filterFreq, gain) {
    const ac = ensure();
    if (!ac || muted) return null;
    try {
      const len = ac.sampleRate * 2;
      const buf = ac.createBuffer(1, len, ac.sampleRate);
      const data = buf.getChannelData(0);
      for (let i = 0; i < len; i += 1) data[i] = Math.random() * 2 - 1;
      const src = ac.createBufferSource();
      src.buffer = buf;
      src.loop = true;
      const filter = ac.createBiquadFilter();
      filter.type = 'lowpass';
      filter.frequency.value = filterFreq;
      const g = ac.createGain();
      g.gain.value = gain;
      src.connect(filter);
      filter.connect(g);
      g.connect(ac.destination);
      src.start();
      return { src, g };
    } catch {
      return null;
    }
  }

  function stopLoop(nodes) {
    if (!nodes) return;
    try {
      nodes.g.gain.setValueAtTime(0.0001, ctx ? ctx.currentTime : 0);
      nodes.src.stop((ctx ? ctx.currentTime : 0) + 0.3);
    } catch {
      // Already stopped.
    }
  }

  return {
    unlock() {
      const ac = ensure();
      if (ac && ac.state === 'suspended') ac.resume().catch(() => {});
    },
    toggleMute() {
      muted = !muted;
      if (muted) this.stopRain();
      return muted;
    },
    get isMuted() {
      return muted;
    },
    chop() {
      noise(0.09, 900, 0.25);
      tone(140, 0.08, 'triangle', 0.18, 70);
    },
    mine() {
      noise(0.07, 2400, 0.2, 'highpass');
      tone(320, 0.06, 'square', 0.08, 180);
    },
    pick() {
      tone(660, 0.09, 'sine', 0.16, 990);
    },
    herbPick() {
      // Brighter and lighter than a berry pick: a little two-note pluck.
      tone(880, 0.08, 'sine', 0.14, 1170);
      scheduleTone(70, 1174, 0.12, 'sine', 0.12);
    },
    craft() {
      tone(523, 0.12, 'sine', 0.16);
      scheduleTone(90, 784, 0.16, 'sine', 0.16);
    },
    craftFail() {
      // A dull thud: you cannot afford that yet.
      tone(160, 0.14, 'triangle', 0.14, 110);
    },
    eat() {
      tone(440, 0.07, 'sine', 0.14, 620);
      scheduleTone(70, 587, 0.09, 'sine', 0.12);
    },
    heal() {
      // Warm rising chime for the sunpetal's heal.
      tone(523, 0.12, 'sine', 0.12);
      scheduleTone(90, 659, 0.14, 'sine', 0.12);
      scheduleTone(180, 784, 0.2, 'sine', 0.1);
    },
    swing() {
      noise(0.12, 1400, 0.14, 'bandpass');
    },
    hitFlesh() {
      noise(0.08, 500, 0.22, 'lowpass');
      tone(180, 0.1, 'sawtooth', 0.1, 90);
    },
    hurt() {
      tone(220, 0.22, 'sawtooth', 0.16, 110);
    },
    wispDie() {
      tone(520, 0.35, 'sine', 0.14, 60);
    },
    growl() {
      tone(82, 0.6, 'sawtooth', 0.1, 58);
      tone(123, 0.5, 'square', 0.05, 70);
    },
    thunder() {
      // A low rumble that arrives with a stormy nightfall.
      noise(0.9, 220, 0.2, 'lowpass');
      tone(55, 0.8, 'sine', 0.12, 38);
    },
    torchLit() {
      // A soft whoosh up: the resin catches.
      noise(0.18, 700, 0.16, 'bandpass');
      tone(300, 0.2, 'sine', 0.08, 520);
    },
    torchOut() {
      tone(320, 0.25, 'sine', 0.08, 140);
    },
    trapSnap() {
      // The snare springs shut: a sharp click and a twang.
      noise(0.05, 3200, 0.22, 'highpass');
      tone(190, 0.1, 'square', 0.1, 90);
    },
    trapCatch() {
      // Dawn good news: a caught critter, two bright notes.
      tone(740, 0.1, 'sine', 0.14);
      scheduleTone(100, 988, 0.16, 'sine', 0.12);
    },
    fireOut() {
      tone(240, 0.4, 'sine', 0.1, 90);
      noise(0.3, 500, 0.08, 'lowpass');
    },
    daybreak() {
      tone(392, 0.18, 'sine', 0.14);
      scheduleTone(140, 523, 0.2, 'sine', 0.14);
      scheduleTone(280, 659, 0.28, 'sine', 0.12);
    },
    nightfall() {
      tone(330, 0.3, 'sine', 0.12, 196);
      scheduleTone(200, 247, 0.4, 'sine', 0.1);
    },
    startRain() {
      if (rainNodes) return;
      rainNodes = startLoop(1100, 0.045);
    },
    stopRain() {
      stopLoop(rainNodes);
      rainNodes = null;
    },
  };
}
