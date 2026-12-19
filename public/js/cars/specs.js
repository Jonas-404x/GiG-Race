/*
 * GiG-Race – Fahrzeugdaten
 * Physikwerte orientieren sich an realen GT3-/Sportwagen-Kennzahlen.
 * Design ist an bekannten Fahrzeugtypen angelehnt, ohne echte Namen oder Logos.
 */

const GT3_TIRE = { mu: 1.62, loadSens: 0.11, refLoad: 3800, maxLoad: 12000, peakSlip: 0.095, peakAngle: 0.105 };
const ROAD_TIRE = { mu: 1.22, loadSens: 0.09, refLoad: 4200, maxLoad: 12000, peakSlip: 0.12, peakAngle: 0.13 };
const VINTAGE_TIRE = { mu: 1.02, loadSens: 0.08, refLoad: 3500, maxLoad: 10000, peakSlip: 0.14, peakAngle: 0.16 };

function gt3Susp(springF, springR, arbF, arbR) {
  return {
    front: { spring: springF, bump: 5200, rebound: 8200, arb: arbF, droop: 0.07, bumpTravel: 0.05 },
    rear: { spring: springR, bump: 5000, rebound: 7800, arb: arbR, droop: 0.07, bumpTravel: 0.055 }
  };
}

export const CARS = [
  {
    id: 'corsa',
    name: 'Rosso Corsa 296',
    short: 'CORSA R6',
    category: 'GT3',
    desc: 'Italienischer Mittelmotor-GT3 mit V6-Biturbo. Geschmeidige Linien, sehr ausgewogen, verzeiht viel.',
    sound: { cyl: 6, type: 'v6turbo', pitch: 1.0 },
    style: 'corsa',
    defaultColor: '#c8102e', defaultAccent: '#f5d000',
    phys: {
      mass: 1290, length: 4.65, width: 2.05, height: 1.17, cgHeight: 0.42, weightFront: 0.45,
      wheelbase: 2.66, trackF: 1.70, trackR: 1.66, wheelRadiusF: 0.345, wheelRadiusR: 0.355, wheelInertia: 1.3,
      maxSteer: 0.42, drive: 'RWD', drivetrainEff: 0.88,
      engine: { idle: 1100, launch: 4200, shiftUp: 7750, limiter: 8000, brakeTorque: 90,
        curve: [[1000, 330], [2500, 560], [3500, 640], [6000, 650], [7200, 600], [8000, 520]] },
      gears: [3.08, 2.31, 1.84, 1.52, 1.29, 1.11], reverse: 3.0, finalDrive: 3.25, shiftTime: 0.06,
      lsd: { power: 0.45, coast: 0.3, preload: 60 },
      brake: { torque: 6200, bias: 0.57 },
      aero: { cdA: 1.10, clA: 3.3, balance: 0.42 },
      tire: GT3_TIRE,
      susp: gt3Susp(165000, 150000, 52000, 36000),
      rearGrip: 1.08, peakPower: 455000, topSpeed: 82
    }
  },
  {
    id: 'furia',
    name: 'Toro Furia V10',
    short: 'FURIA EVO',
    category: 'GT3',
    desc: 'Kantiger Keil mit Saugmotor-V10 und schreiendem Sound. Viel Traktion, aggressiv auf der Bremse.',
    sound: { cyl: 10, type: 'v10', pitch: 1.0 },
    style: 'furia',
    defaultColor: '#7ac70c', defaultAccent: '#111111',
    phys: {
      mass: 1300, length: 4.55, width: 2.08, height: 1.16, cgHeight: 0.41, weightFront: 0.42,
      wheelbase: 2.65, trackF: 1.72, trackR: 1.68, wheelRadiusF: 0.345, wheelRadiusR: 0.355, wheelInertia: 1.3,
      maxSteer: 0.42, drive: 'RWD', drivetrainEff: 0.88,
      engine: { idle: 1200, launch: 4800, shiftUp: 8350, limiter: 8600, brakeTorque: 100,
        curve: [[1000, 300], [3000, 470], [5000, 530], [6500, 560], [7800, 530], [8600, 470]] },
      gears: [3.15, 2.38, 1.90, 1.57, 1.33, 1.14], reverse: 3.0, finalDrive: 3.12, shiftTime: 0.06,
      lsd: { power: 0.5, coast: 0.32, preload: 70 },
      brake: { torque: 6300, bias: 0.58 },
      aero: { cdA: 1.14, clA: 3.4, balance: 0.41 },
      tire: GT3_TIRE,
      susp: gt3Susp(170000, 155000, 55000, 34000),
      rearGrip: 1.07, peakPower: 450000, topSpeed: 81
    }
  },
  {
    id: 'speer',
    name: 'Speer 911 R',
    short: 'SPEER 9R',
    category: 'GT3',
    desc: 'Heckmotor-Boxer mit 9.400 U/min. Brutale Traktion beim Herausbeschleunigen, Heck will tanzen.',
    sound: { cyl: 6, type: 'flat6', pitch: 1.12 },
    style: 'speer',
    defaultColor: '#e8e8e4', defaultAccent: '#d01c1f',
    phys: {
      mass: 1280, length: 4.62, width: 2.04, height: 1.22, cgHeight: 0.43, weightFront: 0.39,
      wheelbase: 2.46, trackF: 1.66, trackR: 1.64, wheelRadiusF: 0.34, wheelRadiusR: 0.36, wheelInertia: 1.3,
      maxSteer: 0.43, drive: 'RWD', drivetrainEff: 0.89,
      engine: { idle: 1200, launch: 5000, shiftUp: 9150, limiter: 9400, brakeTorque: 95,
        curve: [[1000, 280], [3000, 420], [5000, 470], [6500, 500], [8500, 480], [9400, 430]] },
      gears: [3.3, 2.45, 1.95, 1.62, 1.38, 1.19], reverse: 3.0, finalDrive: 3.05, shiftTime: 0.055,
      lsd: { power: 0.55, coast: 0.35, preload: 80 },
      brake: { torque: 6100, bias: 0.6 },
      aero: { cdA: 1.12, clA: 3.2, balance: 0.4 },
      tire: GT3_TIRE,
      susp: gt3Susp(160000, 165000, 60000, 30000),
      rearGrip: 1.12, peakPower: 440000, topSpeed: 81
    }
  },
  {
    id: 'bavaria',
    name: 'Bavaria M-GT3',
    short: 'BAVARIA M',
    category: 'GT3',
    desc: 'Frontmotor-Coupé mit Reihensechser-Turbo. Lang, stabil, gewaltiges Drehmoment aus dem Keller.',
    sound: { cyl: 6, type: 'i6turbo', pitch: 0.9 },
    style: 'bavaria',
    defaultColor: '#1c69d4', defaultAccent: '#ffffff',
    phys: {
      mass: 1330, length: 4.95, width: 2.05, height: 1.24, cgHeight: 0.44, weightFront: 0.5,
      wheelbase: 2.92, trackF: 1.68, trackR: 1.66, wheelRadiusF: 0.345, wheelRadiusR: 0.355, wheelInertia: 1.3,
      maxSteer: 0.42, drive: 'RWD', drivetrainEff: 0.88,
      engine: { idle: 1000, launch: 4000, shiftUp: 7050, limiter: 7300, brakeTorque: 110,
        curve: [[1000, 380], [2200, 620], [3000, 680], [5500, 680], [6600, 610], [7300, 540]] },
      gears: [2.95, 2.20, 1.76, 1.46, 1.24, 1.07], reverse: 3.0, finalDrive: 3.2, shiftTime: 0.065,
      lsd: { power: 0.45, coast: 0.3, preload: 60 },
      brake: { torque: 6400, bias: 0.59 },
      aero: { cdA: 1.18, clA: 3.3, balance: 0.43 },
      tire: GT3_TIRE,
      susp: gt3Susp(170000, 150000, 50000, 38000),
      rearGrip: 1.04, peakPower: 450000, topSpeed: 80
    }
  },
  {
    id: 'hyper',
    name: 'Stradale Hyper',
    short: 'HYPER SF',
    category: 'Hypercar',
    desc: 'Straßen-Hypercar mit Hybrid-Allrad und über 1.000 PS. Rakete auf der Geraden, schwer in engen Kurven.',
    sound: { cyl: 8, type: 'v8turbo', pitch: 1.0 },
    style: 'hyper',
    defaultColor: '#f2c200', defaultAccent: '#111111',
    phys: {
      mass: 1620, length: 4.72, width: 2.02, height: 1.18, cgHeight: 0.45, weightFront: 0.44,
      wheelbase: 2.65, trackF: 1.68, trackR: 1.65, wheelRadiusF: 0.35, wheelRadiusR: 0.36, wheelInertia: 1.4,
      maxSteer: 0.45, drive: 'AWD', awdFront: 0.32, drivetrainEff: 0.86,
      engine: { idle: 950, launch: 3800, shiftUp: 7800, limiter: 8100, brakeTorque: 110,
        curve: [[1000, 600], [2000, 880], [3000, 960], [6500, 960], [7400, 880], [8100, 780]] },
      gears: [3.4, 2.5, 1.95, 1.58, 1.3, 1.08, 0.9, 0.78], reverse: 3.0, finalDrive: 3.25, shiftTime: 0.05,
      lsd: { power: 0.4, coast: 0.25, preload: 50 },
      brake: { torque: 7200, bias: 0.65 },
      aero: { cdA: 0.78, clA: 1.2, balance: 0.45 },
      tire: ROAD_TIRE,
      susp: {
        front: { spring: 85000, bump: 4200, rebound: 6600, arb: 38000, droop: 0.09, bumpTravel: 0.07 },
        rear: { spring: 90000, bump: 4400, rebound: 6800, arb: 30000, droop: 0.09, bumpTravel: 0.07 }
      },
      rearGrip: 1.1, peakPower: 740000, topSpeed: 94
    }
  },
  {
    id: 'classico',
    name: 'Classico 62',
    short: 'CLASSICO',
    category: 'Klassiker',
    desc: 'Legendärer Frontmotor-GT der 60er mit V12. Schmale Reifen, kein Abtrieb – pure Fahrkunst.',
    sound: { cyl: 12, type: 'v12', pitch: 0.95 },
    style: 'classico',
    defaultColor: '#a8001c', defaultAccent: '#f0f0f0',
    phys: {
      mass: 1060, length: 4.4, width: 1.72, height: 1.22, cgHeight: 0.5, weightFront: 0.52,
      wheelbase: 2.4, trackF: 1.38, trackR: 1.38, wheelRadiusF: 0.33, wheelRadiusR: 0.33, wheelInertia: 1.0,
      maxSteer: 0.5, drive: 'RWD', drivetrainEff: 0.86,
      engine: { idle: 900, launch: 3500, shiftUp: 7300, limiter: 7600, brakeTorque: 70,
        curve: [[1000, 180], [3000, 270], [5000, 310], [6200, 305], [7000, 285], [7600, 255]] },
      gears: [2.8, 1.95, 1.48, 1.18, 1.0], reverse: 3.0, finalDrive: 4.0, shiftTime: 0.12,
      lsd: { power: 0.3, coast: 0.15, preload: 30 },
      brake: { torque: 3600, bias: 0.64 },
      aero: { cdA: 0.72, clA: 0.0, balance: 0.5 },
      tire: VINTAGE_TIRE,
      susp: {
        front: { spring: 55000, bump: 3200, rebound: 4800, arb: 20000, droop: 0.1, bumpTravel: 0.08 },
        rear: { spring: 50000, bump: 3000, rebound: 4600, arb: 9000, droop: 0.1, bumpTravel: 0.08 }
      },
      rearGrip: 1.07, peakPower: 225000, topSpeed: 72
    }
  }
];

export const CAR_BY_ID = Object.fromEntries(CARS.map(c => [c.id, c]));
export function getCar(id) { return CAR_BY_ID[id] || CARS[0]; }

export const PAINT_PRESETS = [
  '#c8102e', '#e10600', '#ff5a00', '#f2c200', '#7ac70c', '#00843d', '#00a19c', '#1c69d4',
  '#0b1f4a', '#6a1b9a', '#e8e8e4', '#9aa0a6', '#3a3d42', '#111111', '#d4af37', '#ff3fa4'
];
