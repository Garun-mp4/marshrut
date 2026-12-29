// Run from frontend with node tools/mail-art.mjs. Email clients get a 2x PNG,
// so the illustration needs neither an external host nor SVG support.
import { readFile } from "node:fs/promises";
import sharp from "sharp";

const logo = (await readFile("src/assets/logo-black-no-bg.svg", "utf8"))
  .match(/<path[^>]+>/g)
  .join("")
  .replaceAll('fill="black"', 'fill="#0071e3"');

const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="1120" height="328" viewBox="0 0 560 164">
  <defs>
    <linearGradient id="sky" x2="1" y2="1">
      <stop stop-color="#edf6ff"/><stop offset="1" stop-color="#c2e0ff"/>
    </linearGradient>
    <linearGradient id="paper" x2="0" y2="1">
      <stop stop-color="white"/><stop offset="1" stop-color="#dcecff"/>
    </linearGradient>
    <linearGradient id="fold" x2=".3" y2="1">
      <stop stop-color="#53aeff"/><stop offset="1" stop-color="#0071e3"/>
    </linearGradient>
    <linearGradient id="front" x2=".1" y2="1">
      <stop stop-color="#3199ff"/><stop offset="1" stop-color="#0066cc"/>
    </linearGradient>
    <filter id="shadow" x="-50%" y="-50%" width="200%" height="200%">
      <feGaussianBlur stdDeviation="7"/>
    </filter>
  </defs>
  <rect width="560" height="164" fill="url(#sky)"/>
  <!-- Streets and stops from the entrance screen, extended for a wide banner. -->
  <g fill="none" stroke="white" opacity=".77" stroke-linejoin="round">
    <path stroke-width="7" d="M-5 80H113L205 -12M5 185L113 80V-10M-20 142H168L219 91H420L527 -16M253 196L345 104V-8M170 200V91L235 26H416L460-18M-10 24H30L93 87M250 -6V180M-10 112H96L162 178M415 182L382 149V-8M484 180V60H570M347 132H572M529 190V60"/>
    <path stroke-width="3" d="M48 174V-5M-10 54H113M145 0V48M195 180V116M285 0V166M320 58H476M410 -5V164M484 92H568M443 73V175M555 149L464 58V-5M172 52H342"/>
  </g>
  <path d="M-8 119H92Q104 119 114 109L155 68Q164 59 178 59H222Q235 59 246 70L278 102Q289 113 305 113H353Q367 113 378 102L422 58Q432 48 446 48H571" fill="none" stroke="#086dda" stroke-width="5"/>
  <circle cx="460" cy="48" r="20" fill="#0071e3" opacity=".16"/>
  <g stroke="#086dda" stroke-width="4" fill="white">
    <circle cx="68" cy="119" r="6"/><circle cx="192" cy="59" r="6"/>
    <circle cx="362" cy="112" r="6"/><circle cx="460" cy="48" r="7"/>
  </g>
  <g transform="translate(280 84) rotate(-8)">
    <rect x="-53" y="-13" width="106" height="77" rx="12" fill="#005abe" opacity=".28" filter="url(#shadow)"/>
    <path d="M-56 -10Q-56 -15 -50 -19L-7 -50Q0 -55 7 -50L50 -19Q56 -15 56 -10V41Q56 52 45 52H-45Q-56 52 -56 41Z" fill="#005abe"/>
    <rect x="-45" y="-43" width="90" height="82" rx="8" fill="url(#paper)"/>
    <g transform="translate(-23 -38) scale(.046)">${logo}</g>
    <path d="M-56 -11L0 25L56 -11V41Q56 52 45 52H-45Q-56 52 -56 41Z" fill="url(#fold)"/>
    <path d="M-54 47L-6 15Q0 11 6 15L54 47Q51 52 45 52H-45Q-51 52 -54 47" fill="url(#front)"/>
  </g>
</svg>`;
await sharp(Buffer.from(svg))
  .png({ palette: true, effort: 10 })
  .toFile("../backend/core/mail/route.png");
