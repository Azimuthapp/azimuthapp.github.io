/* A compact perspective renderer for the lights lesson. No external WebGL runtime
 * or textures are required. One model unit represents an illustrative distance.
 */
(() => {
  const D2R = Math.PI / 180;
  const body = "#28465b", hullRed = "#652d3a", rail = "#7e96ac", deck = "#657d89", cabin = "#a8bccb";
  const P = (x, y, z) => [x, y, z];

  function buildModel(model) {
    const faces = [], lines = [];
    const face = (points, color) => faces.push({ points, color });
    const line = (a, b, color = rail, width = 1) => lines.push({ points: [a, b], color, width });
    function box(x, y, z, w, height, length, color, roof = color) {
      const points = [
        P(x, y, z), P(x + w, y, z), P(x + w, y, z + length), P(x, y, z + length),
        P(x, y + height, z), P(x + w, y + height, z), P(x + w, y + height, z + length), P(x, y + height, z + length),
      ];
      [[0, 1, 5, 4], [1, 2, 6, 5], [2, 3, 7, 6], [3, 0, 4, 7], [4, 5, 6, 7]].forEach((indices, i) =>
        face(indices.map((j) => points[j]), i === 4 ? roof : color));
    }

    function hull(center, lengthScale, widthScale, topScale, color) {
      const z = [-5.05, -4.6, -3.75, 2.4, 4.28, 5.52, 6.08];
      const widths = [.72, 1.14, 1.27, 1.27, 1.04, .48, .02];
      const deckLevel = [1.14, 1.14, 1.11, 1.17, 1.25, 1.38, 1.49];
      const shape = (i, part, factor, y) => P(part * widths[i] * widthScale * factor, y * topScale, center + z[i] * lengthScale);
      for (const side of [-1, 1]) {
        for (let i = 0; i < z.length - 1; i++) {
          const next = i + 1;
          face([shape(i, side, .911, -.08), shape(next, side, .911, -.08),
            shape(next, side, .93, .16), shape(i, side, .93, .16)], hullRed);
          face([shape(i, side, .93, .16), shape(next, side, .93, .16),
            shape(next, side, 1, deckLevel[next]), shape(i, side, 1, deckLevel[i])], color);
          line(shape(i, side, 1, deckLevel[i]), shape(next, side, 1, deckLevel[next]), rail);
          if (i > 0 && i < 5 && topScale > .7) {
            line(shape(i, side, .99, deckLevel[i] + .19), shape(next, side, .99, deckLevel[next] + .19));
            line(shape(i, side, .99, deckLevel[i]), shape(i, side, .99, deckLevel[i] + .19));
          }
        }
      }
      for (let i = 0; i < z.length - 1; i++) {
        face([shape(i, -1, 1, deckLevel[i]), shape(i, 1, 1, deckLevel[i]),
          shape(i + 1, 1, 1, deckLevel[i + 1]), shape(i + 1, -1, 1, deckLevel[i + 1])], deck);
      }
      face([shape(0, -1, .93, .16), shape(0, 1, .93, .16),
        shape(0, 1, 1, deckLevel[0]), shape(0, -1, 1, deckLevel[0])], color);
    }

    const sailboat = model === "sail", rowboat = model === "row";
    if (model === "object") {
      box(-1.2, -.27, -5, 2.4, .46, 10, deck);
    } else {
      hull(0, 1, 1, rowboat ? .65 : 1, model === "tug" ? "#36505f" : body);
    }
    if (rowboat) {
      box(-.17, .6, -3, .35, .1, 5.2, "#8e7a62");
      line(P(-2.5, .45, .1), P(.3, .95, -.65), "#b2a081", 2);
      line(P(2.5, .45, .1), P(-.3, .95, -.65), "#b2a081", 2);
    } else if (sailboat) {
      box(-.56, 1.16, -2, 1.12, .44, 2.16, cabin, "#a3afae");
      const sailColor = "#899daa";
      face([P(0, 6.05, -.15), P(.23, 1.9, -3.65), P(0, 1.9, -.15)], sailColor);
      face([P(0, 5.48, -.11), P(-.1, 1.65, 3.73), P(-.37, 1.84, .54)], "#a6b8c1");
      line(P(0, 1.17, -.15), P(0, 6.78, -.15), cabin, 1.5);
      line(P(0, 6.02, -.15), P(0, 1.35, 4.02), rail);
      line(P(0, 2, -.15), P(.23, 1.9, -3.65), rail, 1.3);
    } else if (model !== "object") {
      box(-.99, 1.1, -4.44, 1.98, 1.42, 2.62, cabin, "#879aa8");
      box(-1.12, 2.52, -3.72, 2.24, .55, 1.92, "#536e83", "#bdced3");
      box(-.96, 2.62, -1.795, 1.92, .25, .025, "#142735");
      for (const side of [-1, 1]) {
        for (let i = 0; i < 5; i++) {
          const x = side * 1.124, z = -3.61 + i * .34;
          face([P(x, 2.65, z), P(x, 2.65, z + .23), P(x, 2.89, z + .23), P(x, 2.89, z)], "#172b38");
        }
        box(side * 1.02 - .115, 2.59, -2.4, .23, .31, .41, "#8da5b0");
      }
      box(-.57, 2.45, -4.47, .74, 1.05, .65, "#334e60");
      box(-.61, 3.47, -4.48, .82, .12, .69, "#1b2f40");
      if (["cargo", "fish", "dredge", "hover"].includes(model)) {
        for (let i = 0; i < 4; i++) {
          box(-.94, 1.14, -1.48 + i * 1.19, 1.88, model === "fish" ? .16 : .32, 1.03, "#3e596d", "#758995");
        }
      }
      if (model === "hover") box(-1.29, -.47, -4.65, 2.58, .58, 8.75, "#293743");
      if (model === "dredge") {
        box(-.36, 1.22, -.7, .72, 1.1, 1.3, "#987555");
        line(P(.1, 2.3, -.1), P(1.8, 4.05, 1.3), "#9f9077", 2);
        line(P(.1, 2.3, -.1), P(-1.8, 4.05, 1.3), "#9f9077", 2);
      }
      line(P(0, 1.25, 3.74), P(0, 4.78, 3.74), cabin, 2.1);
      line(P(-.38, 3.04, 3.74), P(.38, 3.04, 3.74), cabin, 1.45);
      line(P(0, 3.03, -2.97), P(0, 5.86, -2.97), cabin, 2.05);
      line(P(-.64, 4.45, -2.97), P(.64, 4.45, -2.97), cabin, 1.55);
      line(P(0, 1.25, -5.02), P(0, 2.85, -5.02), rail, 1.4);
    }
    if (model === "tow" || model === "push") {
      const z = model === "tow" ? -12.5 : 10;
      hull(z, .71, 1.16, .78, "#455c65");
      box(-.99, 1, z - 2.9, 1.98, .23, 5.91, "#566b72");
      if (model === "tow") line(P(0, 1.42, -4.99), P(0, .82, z + 4.18), "#8f7b62", 1.4);
    }
    return { faces, lines };
  }

  function shade(points, color) {
    const [a, b, c] = points;
    const u = b.map((x, i) => x - a[i]), v = c.map((x, i) => x - a[i]);
    const normal = [u[1] * v[2] - u[2] * v[1], u[2] * v[0] - u[0] * v[2], u[0] * v[1] - u[1] * v[0]];
    const length = Math.hypot(...normal) || 1;
    const factor = .6 + Math.abs((-normal[0] * .48 + normal[1] * .81 + normal[2] * .33) / length) * .44;
    return "rgb(" + [1, 3, 5].map((i) => Math.min(255, Math.round(parseInt(color.slice(i, i + 2), 16) * factor))).join(",") + ")";
  }

  const models = new Map();
  function render(ctx, w, h, preset, azimuth, time, { lampsOnly, outline, simplified, tilt }) {
    const horizon = h * .43;
    const sky = ctx.createLinearGradient(0, 0, 0, horizon);
    sky.addColorStop(0, "#071326");
    sky.addColorStop(1, "#253b59");
    ctx.fillStyle = sky;
    ctx.fillRect(0, 0, w, horizon + 1);
    const water = ctx.createLinearGradient(0, horizon, 0, h);
    water.addColorStop(0, "#223951");
    water.addColorStop(1, "#071728");
    ctx.fillStyle = water;
    ctx.fillRect(0, horizon, w, h - horizon);

    for (let i = 0; i < (simplified ? 7 : 33); i++) {
      const s = (i + 1) / 33;
      const base = horizon + s * s * (h - horizon);
      ctx.strokeStyle = "rgba(130,175,203," + (.02 + (i % 7) * .008) + ")";
      ctx.beginPath();
      for (let x = 0; x <= w + 17; x += 17) {
        const y = base + Math.sin(x * .037 + time * (1 + s) + i * 1.8) * s * 3;
        if (x === 0) ctx.moveTo(x, y); else ctx.lineTo(x, y);
      }
      ctx.stroke();
    }

    for (let i = 0; !simplified && i < 85; i++) {
      const depth = ((i * 137) % 83) / 83;
      const x = ((i * 37) % 101) * w / 101;
      const y = horizon + depth * depth * (h - horizon);
      const ripple = Math.sin(i * 37 + time) * (2 + depth * 2);
      ctx.strokeStyle = "rgba(154,196,224," + (.025 + (i % 8) * .011) + ")";
      ctx.beginPath();
      ctx.moveTo(x + ripple, y);
      ctx.quadraticCurveTo(x + 8 + depth * 12, y - .7 - depth * 2, x + 12 + depth * 23, y + depth * .5);
      ctx.stroke();
    }

    const angle = azimuth * D2R, elevation = (simplified ? 4 : tilt) * D2R;
    const sa = Math.sin(angle), ca = Math.cos(angle), se = Math.sin(elevation), ce = Math.cos(elevation);
    const twin = preset.model === "tow" || preset.model === "push";
    const scale = Math.min(w * (twin ? .041 : .067), h * (twin ? .079 : .112));
    const centerZ = preset.model === "tow" ? -5.2 : preset.model === "push" ? 4.2 : 0;
    const project = ([x, y, z]) => {
      const fore = z - centerZ;
      const horizontal = x * sa + fore * ca;
      const depth = horizontal * ce + y * se;
      const factor = simplified ? scale : scale * 30 / Math.max(13, 30 - depth);
      return [w / 2 + (-x * ca + fore * sa) * factor,
        h * .64 - (y * ce - horizontal * se) * factor, depth];
    };

    function polygon(points, fill) {
      ctx.beginPath();
      points.forEach(([x, y], i) => i ? ctx.lineTo(x, y) : ctx.moveTo(x, y));
      ctx.closePath();
      ctx.fillStyle = fill;
      ctx.fill();
    }
    if (preset.underway && !lampsOnly) {
      for (let i = 0; i < 15; i++) {
        const progress = (i / 15 + time * .3) % 1;
        for (const side of [-1, 1]) {
          const a = project(P(side * (.54 + progress * 1.9), -.21, -4.5 - progress * 4));
          const b = project(P(side * (.66 + progress * 2.05), -.23, -4.86 - progress * 4));
          ctx.strokeStyle = "rgba(186,225,245," + ((1 - progress) * .41) + ")";
          ctx.beginPath(); ctx.moveTo(a[0], a[1]); ctx.lineTo(b[0], b[1]); ctx.stroke();
        }
      }
    }
    if (!lampsOnly) {
      if (!models.has(preset.model)) models.set(preset.model, buildModel(preset.model));
      ctx.save();
      if (outline) ctx.globalAlpha = .43;
      const model = models.get(preset.model);
      const surfaces = simplified ? model.faces : model.faces.concat(model.lines);
      const shapes = surfaces.map((part) => {
        const points = part.points.map(project);
        const depth = points.reduce((n, p) => n + p[2], 0) / points.length;
        return { part, points, depth };
      }).sort((a, b) => a.depth - b.depth);
      for (const { part, points } of shapes) {
        if (points.length === 2) {
          ctx.strokeStyle = part.color; ctx.lineWidth = part.width;
          ctx.beginPath(); ctx.moveTo(points[0][0], points[0][1]); ctx.lineTo(points[1][0], points[1][1]); ctx.stroke();
        } else {
          // Rule 30(c): working lights illuminate the decks of anchored vessels of 100 m or more.
          const litDeck = preset.length >= 100 && ["anchor", "ram_anchor", "aground"].includes(preset.id)
            && [deck, "#758995"].includes(part.color);
          polygon(points, shade(part.points, litDeck ? "#b2b1a1" : part.color));
        }
      }
      ctx.restore();
    }
    const { types, visible } = window.AzimuthLightsData;
    const shown = (lamp) => visible(lamp, azimuth);
    preset.lamps.filter(shown).forEach((lamp) => {
      const type = types[lamp.type];
      if (type.period && time % type.period > type.period * .64) return;
      const [x, y] = project(P(lamp.x, lamp.y, lamp.z));
      const color = lamp.color || type.color;
      const glow = ctx.createRadialGradient(x, y, 0, x, y, 13);
      glow.addColorStop(0, color);
      glow.addColorStop(.25, color + "be");
      glow.addColorStop(1, color + "00");
      ctx.fillStyle = glow;
      ctx.fillRect(x - 13, y - 13, 26, 26);
      ctx.fillStyle = color;
      ctx.beginPath(); ctx.arc(x, y, 2.5, 0, Math.PI * 2); ctx.fill();
    });
    ctx.lineWidth = 1;
  }

  window.AzimuthShipLightView = { render };
})();
