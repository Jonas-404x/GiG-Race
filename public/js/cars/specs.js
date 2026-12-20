/*
 * GiG-Race – Fahrzeugdaten
 * Physikwerte orientieren sich an realen GT3-/Sportwagen-Kennzahlen.
 * id = Dateiname in public/models. Radstand, Spur und Radgröße stammen aus den Modelldaten (<id>.json).
 */

import { MODELS } from './models.js';

const GT3_TIRE = { mu: 1.62, loadSens: 0.11, refLoad: 3800, maxLoad: 12000, peakSlip: 0.095, peakAngle: 0.105 };
const ROAD_TIRE = { mu: 1.38, loadSens: 0.09, refLoad: 4200, maxLoad: 12000, peakSlip: 0.12, peakAngle: 0.13 };

function gt3Susp(springF, springR, arbF, arbR) {
  return {
    front: { spring: springF, bump: 5200, rebound: 8200, arb: arbF, droop: 0.07, bumpTravel: 0.05 },
    rear: { spring: springR, bump: 5000, rebound: 7800, arb: arbR, droop: 0.07, bumpTravel: 0.055 }
  };
}

/** Straßensportwagen auf Rennstreckenfahrwerk und Semislicks */
function trackSusp(springF, springR, arbF, arbR) {
  return {
    front: { spring: springF, bump: 4600, rebound: 7200, arb: arbF, droop: 0.08, bumpTravel: 0.06 },
    rear: { spring: springR, bump: 4600, rebound: 7200, arb: arbR, droop: 0.08, bumpTravel: 0.06 }
  };
}

const SPORT = [
  {
    id: 'lp770',
    name: 'Lamborghini Centenario LP 770-4',
    short: 'Centenario',
    category: 'Sportwagen',
    desc: 'V12-Mittelmotor mit Allrad und 770 PS. Kreischt bis 8.500 U/min und beißt sich aus jeder Kurve.',
    sound: { cyl: 12, type: 'v12', pitch: 1.0 },
    defaultColor: '#2a2e33', defaultAccent: '#e0a800',
    phys: {
      mass: 1520, length: 4.92, width: 2.06, height: 1.14, cgHeight: 0.42, weightFront: 0.43,
      maxSteer: 0.43, drive: 'AWD', awdFront: 0.3, drivetrainEff: 0.88,
      engine: { idle: 1000, launch: 4600, shiftUp: 8250, limiter: 8600, brakeTorque: 105,
        curve: [[1000, 420], [3000, 590], [5500, 690], [7000, 670], [8000, 640], [8600, 560]] },
      gears: [3.1, 2.3, 1.82, 1.5, 1.26, 1.06, 0.9], reverse: 3.0, finalDrive: 3.2, shiftTime: 0.07,
      lsd: { power: 0.45, coast: 0.3, preload: 60 },
      brake: { torque: 6900, bias: 0.6 },
      aero: { cdA: 0.92, clA: 1.9, balance: 0.43 },
      tire: ROAD_TIRE,
      susp: trackSusp(120000, 125000, 45000, 32000),
      rearGrip: 1.09, peakPower: 566000, topSpeed: 93
    }
  },
  {
    id: 'm3',
    name: 'BMW M3 E46',
    short: 'M3 E46',
    category: 'Sportwagen',
    desc: 'Reihensechser-Sauger, Hinterradantrieb, perfekt ausbalanciert. Als Rennumbau mit viel Leistung gutmütig am Limit.',
    sound: { cyl: 6, type: 'i6turbo', pitch: 1.08 },
    defaultColor: '#8c1216', defaultAccent: '#20242a',
    phys: {
      mass: 1250, length: 4.49, width: 1.8, height: 1.35, cgHeight: 0.45, weightFront: 0.5,
      maxSteer: 0.43, drive: 'RWD', drivetrainEff: 0.88,
      engine: { idle: 1000, launch: 4200, shiftUp: 7900, limiter: 8200, brakeTorque: 90,
        curve: [[1000, 330], [2500, 500], [4000, 590], [6000, 600], [7300, 560], [8200, 470]] },
      gears: [3.1, 2.25, 1.75, 1.42, 1.18, 1.0], reverse: 3.0, finalDrive: 3.35, shiftTime: 0.07,
      lsd: { power: 0.45, coast: 0.3, preload: 60 },
      brake: { torque: 5900, bias: 0.6 },
      aero: { cdA: 0.9, clA: 1.8, balance: 0.44 },
      tire: ROAD_TIRE,
      susp: trackSusp(115000, 100000, 42000, 26000),
      rearGrip: 1.1, peakPower: 430000, topSpeed: 82
    }
  },
  {
    id: 'r34',
    name: 'Nissan Skyline GT-R R34',
    short: 'GT-R R34',
    category: 'Sportwagen',
    desc: 'Biturbo-Reihensechser mit Allrad. Wenig Show, brutal schnell aus engen Kurven.',
    sound: { cyl: 6, type: 'i6turbo', pitch: 0.95 },
    defaultColor: '#0b1f4a', defaultAccent: '#d4af37',
    phys: {
      mass: 1400, length: 4.56, width: 1.8, height: 1.33, cgHeight: 0.46, weightFront: 0.53,
      maxSteer: 0.43, drive: 'AWD', awdFront: 0.35, drivetrainEff: 0.88,
      engine: { idle: 950, launch: 4400, shiftUp: 7700, limiter: 8000, brakeTorque: 95,
        curve: [[1000, 300], [2800, 560], [4200, 680], [6000, 670], [7200, 600], [8000, 500]] },
      gears: [3.2, 2.3, 1.78, 1.45, 1.2, 1.0], reverse: 3.0, finalDrive: 3.3, shiftTime: 0.07,
      lsd: { power: 0.45, coast: 0.3, preload: 60 },
      brake: { torque: 6300, bias: 0.6 },
      aero: { cdA: 0.95, clA: 1.8, balance: 0.45 },
      tire: ROAD_TIRE,
      susp: trackSusp(125000, 110000, 36000, 34000),
      rearGrip: 1.06, peakPower: 470000, topSpeed: 83
    }
  }
];

/* ------------------------------------------------------------------ GT3
 * Erscheinen im Spiel, sobald ihr Modell mit tools/import-cars.mjs aufbereitet wurde. */
function gt3(id, name, short, desc, sound, color, accent, p) {
  return {
    id, name, short, category: 'GT3', desc, sound, defaultColor: color, defaultAccent: accent,
    phys: {
      cgHeight: 0.42, maxSteer: 0.42, drive: 'RWD', drivetrainEff: 0.88, reverse: 3.0, shiftTime: 0.06,
      lsd: { power: 0.47, coast: 0.31, preload: 65 }, brake: { torque: 6250, bias: 0.585 },
      aero: { cdA: 1.13, clA: 3.3, balance: 0.42 }, tire: GT3_TIRE, susp: gt3Susp(168000, 152000, 53000, 36000),
      rearGrip: 1.07, peakPower: 450000, topSpeed: 81, ...p
    }
  };
}
const V8 = { idle: 1000, launch: 4200, shiftUp: 7250, limiter: 7500, brakeTorque: 105, curve: [[1000, 380], [2500, 590], [3500, 650], [5500, 655], [6800, 600], [7500, 530]] };
const GT3 = [
  gt3('ferrari296', 'Ferrari 296 GT3', '296 GT3', 'Mittelmotor mit V6-Biturbo. Sehr ausgewogen, verzeiht viel.', { cyl: 6, type: 'v6turbo', pitch: 1 }, '#d3d2d0', '#c4141a',
    { mass: 1290, length: 4.65, width: 2.05, height: 1.17, weightFront: 0.45,
      engine: { idle: 1100, launch: 4200, shiftUp: 7750, limiter: 8000, brakeTorque: 90, curve: [[1000, 330], [2500, 560], [3500, 640], [6000, 650], [7200, 600], [8000, 520]] },
      gears: [3.08, 2.31, 1.84, 1.52, 1.29, 1.11], finalDrive: 3.25, rearGrip: 1.08, topSpeed: 82 }),
  gt3('huracan', 'Lamborghini Huracán GT3 EVO', 'Huracán GT3', 'V10-Saugmotor mit schreiendem Sound. Viel Traktion, aggressiv auf der Bremse.', { cyl: 10, type: 'v10', pitch: 1 }, '#3f7d20', '#111111',
    { mass: 1300, length: 4.55, width: 2.08, height: 1.16, weightFront: 0.42,
      engine: { idle: 1200, launch: 4800, shiftUp: 8350, limiter: 8600, brakeTorque: 100, curve: [[1000, 300], [3000, 470], [5000, 530], [6500, 560], [7800, 530], [8600, 470]] },
      gears: [3.15, 2.38, 1.90, 1.57, 1.33, 1.14], finalDrive: 3.12, susp: gt3Susp(170000, 155000, 55000, 34000) }),
  gt3('porsche992', 'Porsche 911 GT3 R (992)', '911 GT3 R', 'Heckmotor-Boxer mit hoher Drehzahl. Brutale Traktion, das Heck will tanzen.', { cyl: 6, type: 'flat6', pitch: 1.12 }, '#d9a514', '#111111',
    { mass: 1280, length: 4.62, width: 2.04, height: 1.22, cgHeight: 0.43, weightFront: 0.4,
      engine: { idle: 1200, launch: 5000, shiftUp: 9150, limiter: 9400, brakeTorque: 95, curve: [[1000, 280], [3000, 420], [5000, 470], [6500, 500], [8500, 480], [9400, 430]] },
      gears: [3.3, 2.45, 1.95, 1.62, 1.38, 1.19], finalDrive: 3.05, susp: gt3Susp(160000, 165000, 60000, 30000), rearGrip: 1.12 }),
  gt3('m4gt3', 'BMW M4 GT3', 'M4 GT3', 'Frontmotor mit Biturbo-Reihensechser. Lang, stabil, viel Drehmoment von unten.', { cyl: 6, type: 'i6turbo', pitch: 0.9 }, '#1a4fb0', '#ffffff',
    { mass: 1330, length: 5.02, width: 2.04, height: 1.30, cgHeight: 0.44, weightFront: 0.5,
      engine: { idle: 1000, launch: 4000, shiftUp: 7050, limiter: 7300, brakeTorque: 110, curve: [[1000, 380], [2200, 620], [3000, 680], [5500, 680], [6600, 610], [7300, 540]] },
      gears: [2.95, 2.20, 1.76, 1.46, 1.24, 1.07], finalDrive: 3.2, rearGrip: 1.04, topSpeed: 80 }),
  gt3('amg', 'Mercedes-AMG GT3 Evo', 'AMG GT3', 'Großer V8 vorn, Fahrer fast auf der Hinterachse. Donnert und liegt satt.', { cyl: 8, type: 'v8turbo', pitch: 0.95 }, '#e0701c', '#111111',
    { mass: 1320, length: 4.75, width: 2.05, height: 1.24, cgHeight: 0.43, weightFront: 0.48, engine: V8, gears: [3.0, 2.25, 1.8, 1.49, 1.26, 1.09], finalDrive: 3.2 }),
  gt3('r8', 'Audi R8 LMS GT3', 'R8 LMS', 'V10-Mittelmotor, präzise und berechenbar. Guter Allrounder für jede Strecke.', { cyl: 10, type: 'v10', pitch: 0.96 }, '#d9dadc', '#c4141a',
    { mass: 1295, length: 4.60, width: 2.00, height: 1.17, weightFront: 0.43,
      engine: { idle: 1200, launch: 4800, shiftUp: 8300, limiter: 8550, brakeTorque: 100, curve: [[1000, 300], [3000, 475], [5000, 535], [6500, 560], [7800, 530], [8550, 470]] },
      gears: [3.12, 2.36, 1.89, 1.56, 1.32, 1.13], finalDrive: 3.14 }),
  gt3('mclaren720', 'McLaren 720S GT3', '720S GT3', 'Leichter Biturbo-V8 mit Karbon-Chassis. Pfeilschnell in schnellen Kurven.', { cyl: 8, type: 'v8turbo', pitch: 1.1 }, '#ee7a12', '#1a4fb0',
    { mass: 1285, length: 4.66, width: 2.04, height: 1.20, cgHeight: 0.41, weightFront: 0.43, engine: V8, gears: [3.02, 2.28, 1.82, 1.5, 1.27, 1.1], finalDrive: 3.2, aero: { cdA: 1.1, clA: 3.35, balance: 0.42 } }),
  gt3('vantage', 'Aston Martin Vantage GT3', 'Vantage GT3', 'Frontmotor-V8 mit gutmütigem Heck. Stark beim Herausbeschleunigen.', { cyl: 8, type: 'v8turbo', pitch: 0.88 }, '#1f9e8c', '#d9d02a',
    { mass: 1310, length: 4.65, width: 2.03, height: 1.24, cgHeight: 0.43, weightFront: 0.49, engine: V8, gears: [3.0, 2.24, 1.79, 1.48, 1.25, 1.08], finalDrive: 3.22 })
];

/* Radstand, Spur und Radgröße kommen aus den Modelldaten, damit Physik und Bild zusammenpassen */
export const CARS = [...GT3, ...SPORT].filter(c => MODELS[c.id]).map(c => {
  const { f, r } = MODELS[c.id];
  Object.assign(c.phys, { wheelbase: f.z - r.z, trackF: 2 * f.x, trackR: 2 * r.x, wheelRadiusF: f.r, wheelRadiusR: r.r, wheelInertia: 1.3 });
  return c;
});

export const CAR_BY_ID = Object.fromEntries(CARS.map(c => [c.id, c]));
export function getCar(id) { return CAR_BY_ID[id] || CARS[0]; }

export const PAINT_PRESETS = [
  '#f2f2ee', '#a9adb1', '#5c6167', '#2a2e33', '#0b0c0e', '#8c1216', '#c4141a', '#5a0d1c',
  '#c9460c', '#e0a800', '#d9d02a', '#3f7d20', '#0f4a2c', '#13806f', '#1a4fb0', '#0c2350',
  '#3b7fc4', '#8fb7d6', '#4a1f78', '#b02a63', '#7a5a36', '#c8b890', '#3d4a3a', '#6b2d1a'
];
