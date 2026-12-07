/**
 * Génère les sons d'alerte livrés avec Veritas (public/sounds/alerts/*.wav).
 *
 * Tous les sons sont synthétisés ici (sinus, harmoniques, enveloppes) : ce sont des
 * créations originales, sans échantillon tiers, distribuées avec le projet.
 * Relancer après une modification : node scripts/generate-alert-sounds.mjs
 */
import { mkdirSync, writeFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const RATE = 22050;
const OUT_DIR = path.join(
  path.dirname(fileURLToPath(import.meta.url)),
  "..",
  "public",
  "sounds",
  "alerts",
);

const TAU = Math.PI * 2;
const NOTE = (n) => 440 * 2 ** ((n - 69) / 12); // numéro MIDI → Hz

/** Une note : fréquence, départ, durée, harmoniques, attaque, décroissance exponentielle. */
function tone(
  buf,
  { freq, start, dur, gain = 0.5, harmonics = [1], attack = 0.005, decay = 6, glide = 0 },
) {
  const from = Math.floor(start * RATE);
  const len = Math.floor(dur * RATE);
  let phase = 0;
  for (let i = 0; i < len && from + i < buf.length; i++) {
    const t = i / RATE;
    const f = freq * (1 + glide * (t / dur));
    phase += (TAU * f) / RATE;
    const env = Math.min(1, t / attack) * Math.exp(-decay * t) * Math.min(1, (dur - t) / 0.01);
    let v = 0;
    harmonics.forEach((amp, k) => {
      v += amp * Math.sin(phase * (k + 1));
    });
    buf[from + i] += gain * env * v;
  }
}

/** Bourdonnement vibrant : onde riche modulée en amplitude (effet « vibreur »). */
function buzz(buf, { freq, start, dur, gain = 0.4, wobble = 28 }) {
  const from = Math.floor(start * RATE);
  const len = Math.floor(dur * RATE);
  for (let i = 0; i < len && from + i < buf.length; i++) {
    const t = i / RATE;
    const ph = TAU * freq * t;
    // dents de scie adoucie (somme d'harmoniques décroissantes)
    let v = 0;
    for (let k = 1; k <= 8; k++) v += Math.sin(ph * k) / k;
    const am = 0.55 + 0.45 * Math.sin(TAU * wobble * t);
    const env = Math.min(1, t / 0.01) * Math.min(1, (dur - t) / 0.03);
    buf[from + i] += gain * 0.6 * am * env * v;
  }
}

function render(seconds, draw) {
  const buf = new Float32Array(Math.ceil(seconds * RATE));
  draw(buf);
  let peak = 0;
  for (const v of buf) peak = Math.max(peak, Math.abs(v));
  const scale = peak > 0 ? 0.85 / peak : 1;
  return buf.map((v) => v * scale);
}

function toWav(samples) {
  const data = Buffer.alloc(samples.length * 2);
  samples.forEach((v, i) =>
    data.writeInt16LE(Math.round(Math.max(-1, Math.min(1, v)) * 32767), i * 2),
  );
  const header = Buffer.alloc(44);
  header.write("RIFF", 0);
  header.writeUInt32LE(36 + data.length, 4);
  header.write("WAVE", 8);
  header.write("fmt ", 12);
  header.writeUInt32LE(16, 16);
  header.writeUInt16LE(1, 20); // PCM
  header.writeUInt16LE(1, 22); // mono
  header.writeUInt32LE(RATE, 24);
  header.writeUInt32LE(RATE * 2, 28);
  header.writeUInt16LE(2, 32);
  header.writeUInt16LE(16, 34);
  header.write("data", 36);
  header.writeUInt32LE(data.length, 40);
  return Buffer.concat([header, data]);
}

const BELL = [1, 0.5, 0.25, 0.12];
const SOFT = [1, 0.2];

const SOUNDS = {
  // Carillon « ding-dong » de porte d'entrée.
  carillon: render(1.6, (b) => {
    tone(b, { freq: NOTE(76), start: 0, dur: 0.9, harmonics: BELL, decay: 3.5 });
    tone(b, { freq: NOTE(72), start: 0.42, dur: 1.15, harmonics: BELL, decay: 3 });
  }),
  // Cloche douce, une seule frappe qui résonne.
  cloche: render(1.8, (b) => {
    tone(b, { freq: NOTE(79), start: 0, dur: 1.8, harmonics: [1, 0.6, 0.3, 0.2, 0.1], decay: 2.6 });
    tone(b, { freq: NOTE(79) * 2.76, start: 0, dur: 0.6, gain: 0.12, decay: 8 });
  }),
  // Double bip court, discret.
  "double-bip": render(0.45, (b) => {
    tone(b, { freq: 1320, start: 0, dur: 0.1, harmonics: SOFT, decay: 4 });
    tone(b, { freq: 1320, start: 0.17, dur: 0.1, harmonics: SOFT, decay: 4 });
  }),
  // Trois notes montantes (arpège majeur).
  arpege: render(0.9, (b) => {
    [72, 76, 79].forEach((n, i) =>
      tone(b, { freq: NOTE(n), start: i * 0.12, dur: 0.55, harmonics: BELL, decay: 6 }),
    );
  }),
  // Alarme douce : deux tons alternés, trois fois.
  alarme: render(1.3, (b) => {
    for (let i = 0; i < 3; i++) {
      tone(b, { freq: NOTE(81), start: i * 0.4, dur: 0.18, harmonics: SOFT, decay: 3 });
      tone(b, { freq: NOTE(76), start: i * 0.4 + 0.2, dur: 0.18, harmonics: SOFT, decay: 3 });
    }
  }),
  // Bourdonnement vibrant en deux salves : clin d'œil au « wizz » des messageries.
  vibreur: render(1.0, (b) => {
    buzz(b, { freq: 92, start: 0, dur: 0.38, wobble: 30 });
    buzz(b, { freq: 98, start: 0.5, dur: 0.42, wobble: 34 });
    tone(b, { freq: 196, start: 0, dur: 0.9, gain: 0.08, harmonics: [1], decay: 2 });
  }),
  // Goutte d'eau : note qui chute rapidement.
  goutte: render(0.5, (b) => {
    tone(b, { freq: 1500, start: 0, dur: 0.22, harmonics: [1], decay: 9, glide: -0.6 });
    tone(b, {
      freq: 900,
      start: 0.12,
      dur: 0.25,
      gain: 0.25,
      harmonics: [1],
      decay: 10,
      glide: -0.4,
    });
  }),
  // Xylophone : trois lames, attaque sèche.
  xylophone: render(1.0, (b) => {
    [84, 79, 88].forEach((n, i) =>
      tone(b, {
        freq: NOTE(n),
        start: i * 0.15,
        dur: 0.45,
        harmonics: [1, 0, 0.35, 0, 0.1],
        decay: 12,
      }),
    );
  }),
  // Sonar : un ping qui revient en écho.
  sonar: render(1.8, (b) => {
    [0, 0.45, 0.9].forEach((s, i) =>
      tone(b, { freq: 1046, start: s, dur: 0.8, gain: 0.5 / (i + 1), harmonics: [1], decay: 5 }),
    );
  }),
  // Retour à la normale : deux notes descendantes, apaisées.
  apaise: render(1.2, (b) => {
    tone(b, { freq: NOTE(79), start: 0, dur: 0.7, harmonics: SOFT, decay: 4, attack: 0.02 });
    tone(b, { freq: NOTE(72), start: 0.28, dur: 0.9, harmonics: SOFT, decay: 3.5, attack: 0.02 });
  }),
};

mkdirSync(OUT_DIR, { recursive: true });
for (const [key, samples] of Object.entries(SOUNDS)) {
  const file = path.join(OUT_DIR, `${key}.wav`);
  writeFileSync(file, toWav(samples));
  console.log(`${key}.wav  ${(samples.length / RATE).toFixed(2)} s`);
}
