import fs from "fs/promises";
import sharp from "sharp";

const OUT_DIR = "public/icons";

await fs.mkdir(OUT_DIR, { recursive: true });

function svgIcon(size) {
  const fontSize = Math.round(size * 0.52);
  return `
  <svg xmlns="http://www.w3.org/2000/svg" width="${size}" height="${size}">
    <defs>
      <linearGradient id="g" x1="0" y1="0" x2="1" y2="1">
        <stop offset="0%" stop-color="#2a66ff"/>
        <stop offset="100%" stop-color="#7b00ff"/>
      </linearGradient>
      <filter id="shadow" x="-50%" y="-50%" width="200%" height="200%">
        <feDropShadow dx="0" dy="2" stdDeviation="6" flood-color="#000" flood-opacity="0.35"/>
      </filter>
    </defs>
    <rect x="0" y="0" width="${size}" height="${size}" rx="${Math.round(size * 0.18)}" fill="url(#g)"/>
    <text x="50%" y="56%" text-anchor="middle" font-size="${fontSize}" font-weight="700"
          font-family="system-ui, -apple-system, 'Segoe UI', Roboto, Arial, sans-serif"
          fill="#fff" filter="url(#shadow)">♪</text>
  </svg>`;
}

async function makeIcon(size) {
  const svg = Buffer.from(svgIcon(size));
  const out = `${OUT_DIR}/icon-${size}.png`;
  await sharp(svg).png().toFile(out);
  console.log("wrote", out);
}

await Promise.all([makeIcon(192), makeIcon(512)]);
console.log("Done: placeholder icons generated.");
