import sharp from "sharp";
import { mkdirSync } from "node:fs";
mkdirSync("public/media", { recursive: true });
let i = 0;
for (const file of process.argv.slice(2)) {
  const name = ["bus", "seat", "bag", "stop"][i++];
  const meta = await sharp(file).metadata();
  console.log(name, meta.hasAlpha, meta.width, meta.height);
  for (const width of name === "bus" ? [480, 960, 1760] : [320, 800]) {
    const target = "public/media/" + name + width + ".webp";
    await sharp(file)
      .resize(width)
      .webp({ quality: 90, alphaQuality: 98 })
      .toFile(target);
    if (width === 320 || width === 480)
      for (const color of ["ffffff", "f5f5f7"])
        await sharp(target)
          .flatten({ background: "#" + color })
          .resize(220)
          .png()
          .toFile("../.local/" + name + color + ".png");
  }
}
