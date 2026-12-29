// Run from frontend with node tools/mail-art.mjs. Ship static 3x PNGs in
// the message so rendering doesn't depend on SVG support or remote hosts.
import { readFile } from "node:fs/promises";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { Clock, ShieldCheck } from "lucide-react";
import sharp from "sharp";

const logo = (
  await readFile("src/assets/logo-white-no-bg.svg", "utf8")
).replace(
  'width="1000" height="1000" viewBox="0 0 1000 1000"',
  'width="42" height="21" viewBox="65 290 880 420"',
);
const icon = (component) =>
  renderToStaticMarkup(
    createElement(component, { color: "#616165", strokeWidth: 1.8 }),
  );
for (const [name, svg, width, height] of [
  ["logo", logo, 42, 21],
  ["clock", icon(Clock), 17, 17],
  ["shield", icon(ShieldCheck), 19, 19],
]) {
  await sharp(Buffer.from(svg), { density: 216 })
    .resize(width * 3, height * 3, { fit: "contain", background: "#0000" })
    .png()
    .toFile(`../backend/core/mail/${name}.png`);
}
