/* Zündwinkel in 720°-Arbeitsspielen, Krümmerlaufzeiten in ms.
   Klangmodelle je Bauart; Drehzahlgrenzen liefert weiterhin die Fahrzeugphysik. */
const even = n => Array.from({ length: n }, (_, i) => i / n);
const banks = n => Array.from({ length: n }, (_, i) => i % 2);
const base = {
  rise: 0.014, open: 0.17, rough: 0.12, rasp: 0.35, ring: 0.38, pipe: 8,
  gain: 2.4, pops: 0.35, intake: 0.025, intakeHz: 280, valve: 0.012,
  turbo: 0, whistle: 0, flutter: 0.25, vent: 0.4, lope: 0.5, miss: 0.01,
  idle: 950, max: 8000, spool: 1, ir: [0.6, 0.7, 0.2], drive: 1.5,
  bass: 5, mid: [1000, 3], top: 4200, level: 0.8,
};
export const MOTORS = {
  // 120°-V6: gleichmäßige Zündung, kurze, etwas ungleiche Krümmer.
  v6turbo: { ...base, order: even(6), bank: banks(6), gains: [1, .94, .98, .93, 1, .96], header: [1, 1.5, 1.2, 1.7, 1.1, 1.4], rise: .011, pipe: 6.7, rasp: .5, turbo: 1, mid: [1600, 4], ir: [.8, .3, .5] },
  // V10 mit 72° Zündabstand: volle Mitten und offene Ansaugung.
  v10: { ...base, order: even(10), bank: banks(10), gains: [1, .96, .98, .95, .97], header: [1.1, 1.3, 1.2, 1.45, 1.15], rise: .008, open: .11, pipe: 6.2, intake: .045, intakeHz: 370, max: 8500, mid: [1900, 4], ir: [.8, .4, .45] },
  // Boxer: getrennte Bänke und ungleiche Laufzeiten sorgen für metallische Rauheit.
  flat6: { ...base, order: even(6), bank: banks(6), gains: [1, .9, .97, .92, 1, .94], header: [1.2, 2.6, 1.5, 2.3, 1.1, 2.8], rise: .01, pipe: 7.1, ring: .52, rasp: .58, intake: .04, intakeHz: 320, max: 9000, mid: [1350, 5], ir: [.9, .2, .65] },
  // Reihensechser: zwei Dreiergruppen zum Lader, längeres, dumpferes Rohr.
  i6turbo: { ...base, order: even(6), bank: [0, 1, 0, 1, 0, 1], gains: [1, .98, .96], header: [1.8, 2, 2.2, 2.1, 1.9, 2.3], rise: .021, open: .2, pipe: 10.4, ring: .3, turbo: 1, rasp: .24, intakeHz: 210, max: 7600, bass: 7, mid: [680, 3], top: 3500, ir: [.3, 1, .15] },
  // Crossplane-V8: ungleiche Bankabstände trotz gleichmäßigem Gesamtzündabstand.
  v8turbo: { ...base, order: even(8), bank: [0, 1, 0, 0, 1, 0, 1, 1], gains: [1, .9, .97, .92], header: [.95, 1.4, 1.1, 1.65, 1.2, 1.5, 1.05, 1.35], rise: .017, open: .15, pipe: 11.2, ring: .48, turbo: 1, rasp: .42, bass: 7, mid: [850, 3], top: 3700, max: 7400, ir: [.4, .9, .3] },
  // V12: zwölf dicht aufeinanderfolgende Verbrennungen, kurze Sammler.
  v12: { ...base, order: even(12), bank: banks(12), gains: [1, .98, .96, .99, .97, .95], header: [.9, 1.1, 1, 1.25, .95, 1.15], rise: .006, open: .09, pipe: 5.8, ring: .42, rough: .06, rasp: .25, intakeHz: 410, intake: .035, idle: 1050, max: 8600, mid: [2200, 3], ir: [.8, .4, .5] },
};
export function motorSpec(spec = {}) {
  return { ...(MOTORS[spec.type] || MOTORS.v6turbo) };
}
