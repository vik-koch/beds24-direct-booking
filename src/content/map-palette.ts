import { groups } from './map-kinds.ts';

// The three channels of a colour in the form normal() gives: #rrggbb, or rgba() with an alpha.
export const channels = (color: string) =>
  color.startsWith('#')
    ? [1, 3, 5].map((i) => parseInt(color.slice(i, i + 2), 16))
    : color
        .match(/[\d.]+/g)!
        .slice(0, 3)
        .map(Number);
// Mixes two colours: 0 is a, 1 is b.
const mix = (a: string, b: string, t: number) => {
  const [x, y] = [channels(a), channels(b)];
  return `rgb(${x.map((n, i) => Math.round(n * (1 - t) + y[i]! * t)).join(', ')})`;
};
// A colour's OKLCH lightness, chroma and hue, and a colour from them: unlike a mix, a tint keeps
// its lightness when its hue changes.
const oklch = (color: string) => {
  const [r, g, b] = channels(color).map((v) =>
    (v /= 255) <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4,
  ) as [number, number, number];
  const [l, m, s] = [
    0.4122214708 * r + 0.5363325363 * g + 0.0514459929 * b,
    0.2119034982 * r + 0.6806995451 * g + 0.1073969566 * b,
    0.0883024619 * r + 0.2817188376 * g + 0.6299787005 * b,
  ].map(Math.cbrt) as [number, number, number];
  const [a, z] = [
    1.9779984951 * l - 2.428592205 * m + 0.4505937099 * s,
    0.0259040371 * l + 0.7827717662 * m - 0.808675766 * s,
  ];
  return {
    lightness: 0.2104542553 * l + 0.793617785 * m - 0.0040720468 * s,
    chroma: Math.hypot(a, z),
    hue: Math.atan2(z, a),
  };
};
const tint = (lightness: number, chroma: number, hue: number) => {
  const [a, b] = [chroma * Math.cos(hue), chroma * Math.sin(hue)];
  const [l, m, s] = [
    lightness + 0.3963377774 * a + 0.2158037573 * b,
    lightness - 0.1055613458 * a - 0.0638541728 * b,
    lightness - 0.0894841775 * a - 1.291485548 * b,
  ].map((v) => v ** 3) as [number, number, number];
  return `rgb(${[
    4.0767416621 * l - 3.3077115913 * m + 0.2309699292 * s,
    -1.2684380046 * l + 2.6097574011 * m - 0.3413193965 * s,
    -0.0041960863 * l - 0.7034186147 * m + 1.707614701 * s,
  ]
    .map((v) =>
      Math.round(
        255 * Math.min(1, Math.max(0, v <= 0.0031308 ? 12.92 * v : 1.055 * v ** (1 / 2.4) - 0.055)),
      ),
    )
    .join(', ')})`;
};

// Every colour the map draws, from the theme's. The land, its woods and their trees take the
// accent's hue a little below the ground's lightness, so the map stays as light as the page and the
// season shows in its tint alone. Outlines, lines and dots keep 3:1 against the land, a wood and
// the ground, names 4.5:1 against their halo: the content build measures them.
export function palette(c: (name: string) => string) {
  const [ground, accent, water] = [c('ground'), c('accent'), c('water')];
  const { lightness, chroma } = oklch(ground);
  const accentHue = oklch(accent).hue;
  const land = tint(lightness, chroma * 0.5, accentHue);
  const wood = tint(lightness - 0.03, chroma * 1.5, accentHue);
  return {
    ground,
    land,
    wood,
    tree: tint(lightness - 0.13, 0.035, accentHue),
    pitch: c('pitch'),
    building: mix(c('oak'), c('edge'), 0.15),
    pedestrian: mix(ground, c('oak'), 0.5),
    road: c('surface'),
    casing: mix(land, c('ink-soft'), 0.85),
    water,
    bank: mix(water, c('poi-transport'), 0.75),
    waterName: mix(water, c('ink'), 0.8),
    trail: c('trail'),
    footway: c('ink-soft'),
    cycleway: c('poi-transport'),
    ink: c('ink'),
    inkSoft: c('ink-soft'),
    route: accent,
    // Beside a chosen place's route the others fade, no further than 3:1 against the ground.
    faded: mix(accent, c('surface'), 0.25),
    routeCasing: c('surface'),
    poi: Object.fromEntries(Object.keys(groups).map((group) => [group, c(`poi-${group}`)])),
  };
}
