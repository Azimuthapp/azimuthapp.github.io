/* COLREG Part C, rules 21 and 23–31. International provisions only.
 * https://navcen.uscg.gov/sites/default/files/pdf/navRules/Handbook/NOAANavigationRulesStandardSize.pdf
 * Coordinates are x to starboard, y above water and z forward. Models are illustrative.
 */
(() => {
  const light = (type, x, y, z, name = type, color = null) => ({ type, x, y, z, name, color });
  const types = {
    mast: { color: "#fff4dc", start: -112.5, end: 112.5 },
    starboard: { color: "#36ff9a", start: 0, end: 112.5 },
    port: { color: "#ff4759", start: -112.5, end: 0 },
    stern: { color: "#fff4dc", start: 112.5, end: 247.5 },
    tow: { color: "#ffc64a", start: 112.5, end: 247.5 },
    white: { color: "#fff4dc", start: 0, end: 360 },
    red: { color: "#ff4759", start: 0, end: 360 },
    green: { color: "#36ff9a", start: 0, end: 360 },
    flashYellow: { color: "#ffc64a", start: 0, end: 360, period: .42 },
    flashRed: { color: "#ff4759", start: 0, end: 360, period: .42 },
  };
  const sides = [light("port", -1.23, 2.95, -2.15), light("starboard", 1.23, 2.95, -2.15)];
  const stern = light("stern", 0, 1.45, -5.04);
  const running = [...sides, stern];
  const fwd = light("mast", 0, 3.5, 3.74, "mast_front");
  const aft = light("mast", 0, 5.02, -2.97, "mast_aft");
  const power = [fwd, aft, ...running];
  const anchor = [light("white", 0, 3.48, 3.74, "anchor_front"), light("white", 0, 2.75, -5.02, "anchor_aft")];
  const redPair = (name) => [light("red", 0, 5.15, -2.8, name), light("red", 0, 4.57, -2.8, name)];
  const stack = (a, b, c, name) => [light(a, 0, 5.6, -2.8, name), light(b, 0, 5, -2.8, name), light(c, 0, 4.4, -2.8, name)];
  const ram = stack("red", "white", "red", "ram_signal");
  const fishing = (trawl) => [light(trawl ? "green" : "red", 0, 5.05, -2.8, "fish_signal"), light("white", 0, 4.4, -2.8, "fish_signal")];
  const pilot = [light("white", 0, 5.18, -2.8, "pilot_signal"), light("red", 0, 4.55, -2.8, "pilot_signal")];
  const sailRunning = [light("port", -1.12, 1.3, 2.62), light("starboard", 1.12, 1.3, 2.62), stern];
  const shortBoat = [light("port", -.96, 1.7, 2.65), light("starboard", .96, 1.7, 2.65), stern];
  const towStern = light("tow", 0, 2.05, -5.04, "tow");
  const towMasts = [light("mast", 0, 4.04, 3.74, "tow_masts"), light("mast", 0, 3.42, 3.74, "tow_masts")];
  const towTarget = [light("port", -1.2, 1.35, -11, "towed_port"), light("starboard", 1.2, 1.35, -11, "towed_starboard"), light("stern", 0, 1.35, -16.03, "towed_stern")];
  const config = (id, rule, model, length, underway, lamps, demo = false, quizAzimuth = null) =>
    ({ id, rule, model, length, underway, lamps, demo, quizAzimuth });
  const presets = [
    config("power", 23, "cargo", 120, true, power, true, 72),
    config("sail", 25, "sail", 14, true, sailRunning, true, 35),
    config("anchor", 30, "cargo", 120, false, anchor, true, 78),
    config("power_short", 23, "tug", 35, true, [aft, ...running]),
    config("power_small", 23, "tug", 9, true, [light("white", 0, 4, -2.8), ...shortBoat.slice(0, 2)]),
    config("power_slow", 23, "tug", 6, true, [light("white", 0, 4, -2.8)]),
    config("hover", 23, "hover", 43, true, [fwd, ...running, light("flashYellow", 0, 5, -2.8, "air_signal")], false, 58),
    config("wig", 23, "hover", 32, true, [fwd, ...running, light("flashRed", 0, 5, -2.8, "wig_signal")]),
    config("tow_short", 24, "tow", 31, true, [...towMasts, ...running, towStern, ...towTarget], false, 77),
    config("tow_long", 24, "tow", 31, true, [...towMasts, light("mast", 0, 4.66, 3.74, "tow_masts"),
      ...running, towStern, ...towTarget], false, 74),
    config("tow_object", 24, "object", null, false, [light("white", 0, 1.02, 4.6, "object_end"),
      light("white", 0, 1.02, -4.6, "object_end")]),
    config("push", 24, "push", 31, true, [...towMasts, ...running,
      light("port", -1.12, 1.5, 14, "pushed_port"), light("starboard", 1.12, 1.5, 14, "pushed_starboard")]),
    config("composite", 24, "push", 76, true, power),
    config("sail_round", 25, "sail", 22, true, [...sailRunning,
      light("red", 0, 6.55, -.15, "sail_stack"), light("green", 0, 5.98, -.15, "sail_stack")], false, 71),
    config("sail_combined", 25, "sail", 14, true, [light("port", 0, 6.16, -.15),
      light("starboard", 0, 6.16, -.15), light("stern", 0, 6.16, -.15)], false, 77),
    config("rowing", 25, "row", 5, true, [light("white", 0, 1.95, -.1, "torch")]),
    config("trawl", 26, "fish", 32, true, [...fishing(true), ...running], false, 65),
    config("trawl_still", 26, "fish", 58, false, [...fishing(true), light("mast", 0, 5.82, -3.3, "trawl_mast")]),
    config("fish", 26, "fish", 24, true, [...fishing(false), ...running], false, 71),
    config("fish_gear", 26, "fish", 24, false, [...fishing(false), light("white", 2.7, 2.1, 0, "gear")]),
    config("nuc", 27, "cargo", 120, false, redPair("nuc_signal"), false, 70),
    config("nuc_making", 27, "cargo", 120, true, [...redPair("nuc_signal"), ...running]),
    config("ram", 27, "cargo", 120, true, [...ram, ...power], false, 68),
    config("ram_anchor", 27, "cargo", 120, false, [...ram, ...anchor]),
    config("dredge", 27, "dredge", 60, false, [...ram,
      light("red", -1.8, 3.9, 1.3, "blocked"), light("red", -1.8, 3.28, 1.3, "blocked"),
      light("green", 1.8, 3.9, 1.3, "clear"), light("green", 1.8, 3.28, 1.3, "clear")]),
    config("diving", 27, "tug", 15, false, ram),
    config("mine", 27, "cargo", 62, true, [...power,
      light("green", 0, 4.13, 3.74, "mine_signal"), light("green", -1.15, 3.56, 3.74, "mine_signal"),
      light("green", 1.15, 3.56, 3.74, "mine_signal")], false, 64),
    config("cbd", 28, "cargo", 120, true, [...power, ...stack("red", "red", "red", "cbd_signal")], false, 77),
    config("pilot", 29, "tug", 19, true, [...pilot, ...running], false, 72),
    config("pilot_anchor", 29, "tug", 19, false, [...pilot, light("white", 0, 2.9, 3.6, "anchor_front")]),
    config("anchor_short", 30, "tug", 31, false, [light("white", 0, 3.65, 3.72, "anchor_front")]),
    config("aground", 30, "cargo", 120, false, [...anchor, ...redPair("nuc_signal")], false, 70),
  ];
  const wrap = (a) => (a % 360 + 360) % 360;
  function visible(lamp, azimuth) {
    const { start, end } = types[lamp.type];
    return end - start >= 360 || wrap(azimuth - start) <= end - start + 1e-6;
  }
  window.AzimuthLightsData = { types, presets, visible, wrap };
})();
