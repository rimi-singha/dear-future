// Original illustrations, used when a card has no photo. Matched by keyword.
const P = (d, fill) => `<path d='${d}' fill='${fill}'/>`;
const C = (x, y, r, fill) => `<circle cx='${x}' cy='${y}' r='${r}' fill='${fill}'/>`;
const R = (x, y, w, h, fill, rx = 8) => `<rect x='${x}' y='${y}' width='${w}' height='${h}' rx='${rx}' fill='${fill}'/>`;
const SCENES = {
  travel: [/travel|mountain|trip|trek|explor|beach|abroad/, '#e9c9a8', C(430,200,70,'#fbeecb') + P('M0 560L200 260 330 450 420 340 600 560V750H0Z','#7d8b6f') + P('M200 260l55 80-35-12-28 22-30-10Z','#fff8ec') + P('M0 620Q200 520 360 610T600 590V750H0Z','#3f4d38')],
  code: [/cod|dsa|program|developer|tech|software|app/, '#3f463d', R(90,230,420,280,'#1f231e') + [0,1,2,3,4,5].map(i => R(125 + (i%3)*35, 270 + i*35, 130 + (i*47)%160, 12, ['#a9bf93','#e3b98a','#d8d4c4'][i%3], 6)).join('') + P('M50 510H550L520 545H80Z','#c9c4b5') + R(0,545,600,205,'#8a6a4f',0)],
  work: [/intern|job|career|business|work|promot/, '#d9d2c0', R(150,330,300,210,'#7a5238',20) + R(235,285,130,70,'#5a3b29',18) + R(255,305,90,40,'#d9d2c0') + R(150,420,300,14,'#5a3b29',0) + R(278,405,44,45,'#e8c47e') + R(0,540,600,210,'#b9a78a',0)],
  money: [/money|financ|saving|invest|wealth|income/, '#dfe3d3', [0,1,2].map(i => [...Array(2+i*2)].map((_, j) => R(100+i*150, 600-j*34, 110, 28, j%2 ? '#c99b45' : '#e2bb66', 14)).join('')).join('') + P('M455 400Q450 300 530 270Q540 370 455 400M455 390Q450 320 385 310Q385 385 455 390','#6f8a5c')],
  friends: [/friend|family|relationship|love|people|communit/, '#f1d9cf', R(110,370,160,190,'#b5684d',30) + R(330,370,160,190,'#7d8b6f',30) + `<g fill='none' stroke-width='24'><path d='M110 420q-60 40 0 90' stroke='#b5684d'/><path d='M490 420q60 40 0 90' stroke='#7d8b6f'/></g>` + P('M300 290C220 230 250 160 300 210C350 160 380 230 300 290','#c4564a') + R(0,560,600,190,'#c9ad8c',0)],
  health: [/fit|gym|health|run|yoga|exercise|strong/, '#cfd6cc', R(130,360,340,40,'#3d443a') + [90,150,400,460].map((x, i) => R(x, i%3 ? 280 : 310, 60, i%3 ? 200 : 140, '#2f342c', 18)).join('') + R(0,560,600,190,'#a99f8b',0)],
  learn: [/read|book|study|learn|exam|degree|college|write/, '#e8dcc5', [['#7d8b6f',130,330],['#b5684d',160,300],['#4a5a73',120,360],['#c99b45',170,270]].map(([c,x,w], i) => R(x, 500-i*70, w, 66, c)).join('') + R(0,566,600,184,'#8a6a4f',0)],
  confidence: [/confiden|brave|happy|peace|calm|mind/, '#e6a77c', C(300,430,160,'#fbe3ae') + R(0,440,600,310,'#8c6a78',0) + [0,1,2,3].map(i => R(190+i*25, 480+i*55, 220-i*50, 16, '#fbe3ae')).join('')],
  growth: [/./, '#ece6d6', P('M200 500H400L370 670H230Z','#b5684d') + R(292,250,16,260,'#4f6642') + P('M300 400Q180 400 150 280Q290 270 300 400M300 340Q420 340 455 210Q305 215 300 340M300 270Q240 210 280 130Q350 190 300 270','#6f8a5c')]
};
export function art(text = '') {
  const t = text.toLowerCase();
  const [, bg, body] = SCENES[t] || Object.values(SCENES).find(([re]) => re.test(t));
  return `data:image/svg+xml,${encodeURIComponent(`<svg xmlns='http://www.w3.org/2000/svg' width='600' height='750' viewBox='0 0 600 750' preserveAspectRatio='xMidYMid slice'><rect width='600' height='750' fill='${bg}'/>${body}</svg>`)}`;
}
