// Cosmetic catalogue shared by client, server and bots. Purely visual: never
// affects hitboxes or balance. Players send [outfitIndex, hatIndex]; the order
// of these arrays is part of the network format — only append.

// Outfit colours: suit (torso/arms), vest, pants, boots, accent (pouches,
// knee pads, shoulders). `suit: null` = use the player's/team colour.
export const OUTFITS = [
  { id: 'std', name: 'Standart', price: 0, suit: null, vest: 0x2b3138, pants: 0x2f353d, boots: 0x17181b, accent: null },
  { id: 'night', name: 'Gece Operatörü', price: 400, suit: 0x23262c, vest: 0x111317, pants: 0x1a1c20, boots: 0x0b0c0e, accent: 0xd83a3a },
  { id: 'desert', name: 'Çöl Kurdu', price: 300, suit: 0xc8a26a, vest: 0x7d5f37, pants: 0xa88a5a, boots: 0x4a3520, accent: 0x5b4a30 },
  { id: 'arctic', name: 'Kutup', price: 300, suit: 0xe6edf2, vest: 0xb4c1ca, pants: 0xcdd6dd, boots: 0x56616b, accent: 0x4fb2ff },
  { id: 'jungle', name: 'Orman', price: 300, suit: 0x52703a, vest: 0x34472a, pants: 0x3d5230, boots: 0x2a2418, accent: 0x9a8a44 },
  { id: 'crimson', name: 'Kızıl', price: 500, suit: 0x9a1c26, vest: 0x2a0d10, pants: 0x3a1418, boots: 0x140708, accent: 0xffb02e },
  { id: 'royal', name: 'Kraliyet', price: 600, suit: 0x2c44b0, vest: 0xe9e1c8, pants: 0x1e2a66, boots: 0x14182c, accent: 0xffc93a },
  { id: 'neon', name: 'Neon', price: 800, suit: 0x1b1530, vest: 0x120e22, pants: 0x161226, boots: 0x09070f, accent: 0xff3ea5, glow: true },
  { id: 'ghost', name: 'Hayalet', price: 1000, suit: 0xf2f4f6, vest: 0xcfd6dc, pants: 0xe2e6ea, boots: 0xa8b0b8, accent: 0x8fe8ff, glow: true },
  { id: 'gold', name: 'Altın Elit', price: 1500, suit: 0xd9a83a, vest: 0x7a5718, pants: 0x2a2420, boots: 0x14100a, accent: 0xfff0b0, metal: true },
];

// Headgear. 'auto' keeps the seed-based hair/hat so bots stay varied.
export const HATS = [
  { id: 'auto', name: 'Saç', price: 0 },
  { id: 'cap', name: 'Kep', price: 100 },
  { id: 'beanie', name: 'Bere', price: 100 },
  { id: 'helmet', name: 'Kask', price: 200 },
  { id: 'headphones', name: 'Kulaklık', price: 300 },
  { id: 'mask', name: 'Ninja Maskesi', price: 350 },
  { id: 'visor', name: 'Neon Vizör', price: 500 },
  { id: 'tophat', name: 'Silindir', price: 600 },
  { id: 'horns', name: 'Boynuz', price: 700 },
  { id: 'crown', name: 'Taç', price: 2000 },
];

// Weapon camos: unlocked by level (free) or bought with coins.
export const CAMOS = [
  { id: 'stock', name: 'Standart', level: 1, accent: null },
  { id: 'ember', name: 'Kor', level: 3, accent: 0xff4d2e },
  { id: 'arctic', name: 'Kutup', level: 5, accent: 0xbfe9ff },
  { id: 'toxic', name: 'Zehir', level: 8, accent: 0x7dff4d },
  { id: 'ocean', name: 'Okyanus', price: 400, accent: 0x1fa6ff },
  { id: 'blood', name: 'Kan', price: 500, accent: 0xb01020 },
  { id: 'violet', name: 'Mor', level: 12, accent: 0xa66bff },
  { id: 'neon', name: 'Neon', price: 700, accent: 0xff3ea5 },
  { id: 'gold', name: 'Altın', level: 18, accent: 0xffc93a },
  { id: 'void', name: 'Boşluk', level: 25, accent: 0x111111 },
];

// Coins earned (shown in the match summary).
export const REWARD = Object.freeze({ kill: 5, headshot: 3, match: 20, top3: 25, win: 60 });

export function validCos(c) {
  return Array.isArray(c) && c.length === 2 && Number.isInteger(c[0]) && Number.isInteger(c[1]) &&
    c[0] >= 0 && c[0] < OUTFITS.length && c[1] >= 0 && c[1] < HATS.length;
}

// Bots: mostly standard, sometimes something fancy.
export function randomCos(rand) {
  const o = rand() < 0.45 ? 0 : 1 + Math.floor(rand() * (OUTFITS.length - 1));
  const h = rand() < 0.5 ? 0 : 1 + Math.floor(rand() * (HATS.length - 2)); // no crown for bots
  return [o, h];
}
