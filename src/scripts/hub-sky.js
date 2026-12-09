// 24시간 하늘 팔레트와 순수 시간 계산 (단위 테스트 대상).

export const SKY_PALETTE_24H = [
  { hour: 0,  isDay: false, top: [3, 6, 18],     mid: [8, 16, 38],    bot: [16, 29, 62],   light: [186, 212, 255] },
  { hour: 1,  isDay: false, top: [2, 5, 15],     mid: [7, 13, 33],    bot: [14, 24, 54],   light: [176, 204, 255] },
  { hour: 2,  isDay: false, top: [3, 6, 19],     mid: [9, 16, 40],    bot: [18, 29, 64],   light: [180, 206, 255] },
  { hour: 3,  isDay: false, top: [5, 9, 26],     mid: [14, 22, 51],   bot: [27, 38, 79],   light: [190, 210, 255] },
  { hour: 4,  isDay: false, top: [10, 18, 43],   mid: [26, 35, 74],   bot: [52, 58, 107],  light: [206, 214, 255] },
  { hour: 5,  isDay: false, top: [21, 31, 66],   mid: [66, 58, 105],  bot: [150, 92, 120], light: [245, 206, 224] },
  { hour: 6,  isDay: true,  top: [36, 56, 110],  mid: [145, 92, 120], bot: [242, 165, 109], light: [255, 210, 156] },
  { hour: 7,  isDay: true,  top: [63, 115, 173], mid: [138, 184, 219], bot: [247, 225, 189], light: [255, 236, 184] },
  { hour: 8,  isDay: true,  top: [51, 127, 209], mid: [125, 188, 232], bot: [220, 238, 250], light: [255, 245, 206] },
  { hour: 9,  isDay: true,  top: [41, 121, 207], mid: [107, 180, 232], bot: [203, 231, 250], light: [255, 248, 216] },
  { hour: 10, isDay: true,  top: [33, 114, 204], mid: [94, 174, 232],  bot: [189, 225, 250], light: [255, 250, 224] },
  { hour: 11, isDay: true,  top: [27, 107, 199], mid: [82, 167, 230],  bot: [178, 220, 248], light: [255, 252, 232] },
  { hour: 12, isDay: true,  top: [24, 102, 194], mid: [76, 162, 230],  bot: [168, 216, 247], light: [255, 253, 236] },
  { hour: 13, isDay: true,  top: [31, 108, 199], mid: [88, 170, 230],  bot: [181, 220, 245], light: [255, 250, 226] },
  { hour: 14, isDay: true,  top: [40, 116, 201], mid: [107, 177, 230], bot: [199, 227, 245], light: [255, 244, 212] },
  { hour: 15, isDay: true,  top: [51, 119, 194], mid: [127, 181, 224], bot: [220, 232, 242], light: [255, 238, 198] },
  { hour: 16, isDay: true,  top: [60, 109, 176], mid: [143, 170, 206], bot: [240, 220, 190], light: [255, 224, 174] },
  { hour: 17, isDay: true,  top: [50, 81, 143],  mid: [168, 120, 145], bot: [240, 166, 117], light: [255, 198, 144] },
  { hour: 18, isDay: true,  top: [32, 49, 99],   mid: [148, 77, 105],  bot: [227, 120, 84],  light: [255, 178, 138] },
  { hour: 19, isDay: false, top: [19, 29, 66],   mid: [74, 49, 92],    bot: [153, 75, 90],   light: [226, 186, 232] },
  { hour: 20, isDay: false, top: [12, 20, 48],   mid: [29, 36, 76],    bot: [59, 48, 92],    light: [198, 206, 255] },
  { hour: 21, isDay: false, top: [8, 14, 38],    mid: [19, 27, 61],    bot: [36, 45, 87],    light: [188, 212, 255] },
  { hour: 22, isDay: false, top: [5, 10, 30],    mid: [14, 22, 54],    bot: [26, 37, 77],    light: [184, 212, 255] },
  { hour: 23, isDay: false, top: [4, 7, 23],     mid: [10, 18, 46],    bot: [20, 32, 69],    light: [184, 212, 255] }
];

export function lerp(a, b, f) {
  return a + (b - a) * f;
}

export function lerpRgb(c1, c2, f) {
  return [
    Math.round(lerp(c1[0], c2[0], f)),
    Math.round(lerp(c1[1], c2[1], f)),
    Math.round(lerp(c1[2], c2[2], f))
  ];
}

export function getInterpolatedSky(hourFloat) {
  const wrapped = ((hourFloat % 24) + 24) % 24;
  const h0 = Math.floor(wrapped);
  const h1 = (h0 + 1) % 24;
  const frac = wrapped - h0;
  const p0 = SKY_PALETTE_24H[h0];
  const p1 = SKY_PALETTE_24H[h1];
  const top = lerpRgb(p0.top, p1.top, frac);
  const mid = lerpRgb(p0.mid, p1.mid, frac);
  const bot = lerpRgb(p0.bot, p1.bot, frac);
  const light = lerpRgb(p0.light, p1.light, frac);
  const isDay = wrapped >= 6 && wrapped < 19;
  return {
    isDay,
    topCss: `rgb(${top[0]}, ${top[1]}, ${top[2]})`,
    midCss: `rgb(${mid[0]}, ${mid[1]}, ${mid[2]})`,
    botCss: `rgb(${bot[0]}, ${bot[1]}, ${bot[2]})`,
    lightRgb: `${light[0]}, ${light[1]}, ${light[2]}`
  };
}

export function getStaticBodyProgress(hour, minute) {
  const tVal = hour + minute / 60;
  if (tVal >= 6 && tVal <= 18) return (tVal - 6) / 12;
  const nightT = tVal >= 19 ? tVal - 19 : tVal + 5;
  return Math.min(1, Math.max(0, nightT / 11));
}

export function formatClock(hour, minute) {
  return `${String(hour).padStart(2, '0')}:${String(minute).padStart(2, '0')}`;
}
