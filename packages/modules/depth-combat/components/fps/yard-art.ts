import type { WorldEnemyLayout } from "./fps-stage-helpers";

type Ink = CanvasRenderingContext2D;
function material(c: Ink, width: number, colors: string[]) {
  const g = c.createLinearGradient(-width, 0, width, 0);
  colors.forEach((color, i) => g.addColorStop(i / (colors.length - 1), color));
  return g;
}
function plate(
  c: Ink,
  path: string,
  paint: string | CanvasGradient,
  stroke = "#1c1615",
  weight = 2,
) {
  const p = new Path2D(path);
  c.fillStyle = paint;
  c.fill(p);
  c.lineWidth = weight;
  c.strokeStyle = stroke;
  c.stroke(p);
}
function disc(
  c: Ink,
  x: number,
  y: number,
  w: number,
  h: number,
  color: string | CanvasGradient,
) {
  c.fillStyle = color;
  c.beginPath();
  c.ellipse(x, y, w, h, 0, 0, 2 * Math.PI);
  c.fill();
}
const oak = ["#36211b", "#b17040", "#865035", "#46291d"];
const iron = ["#192226", "#748383", "#363f43", "#172024"];
function bullseye(c: Ink, y: number, r: number) {
  ["#352019", "#e1c89a", "#a53724", "#e4cca2", "#b43722"].forEach(
    (color, i) => {
      const size = r * [1, 0.91, 0.73, 0.48, 0.26][i];
      disc(c, 0, y, size, size, color);
    },
  );
  for (const dir of [-1, 1]) disc(c, dir * r * 0.82, y, 1.4, 1.5, "#30251b");
}

// A four-legged siege dummy. The broad shoulders are the contact surface,
// with the horn tips and harness sitting above the target plate.
function drawBeast(c: Ink, metal: CanvasGradient, sway: number) {
  const hide = material(c, 64, ["#31201b", "#975336", "#623828", "#241c1a"]);
  for (const side of [-1, 1]) {
    c.save();
    c.scale(side, 1);
    plate(c, "M14 160L60 145L55 221L46 245L52 292H23L17 240Z", hide);
    plate(
      c,
      "M20 251L50 247L53 263L20 266ZM17 296L24 277L50 276L64 296Z",
      metal,
    );
    c.restore();
  }
  c.translate(0, 217);
  c.rotate(sway * 0.5);
  c.translate(0, -217);
  plate(
    c,
    "M-51 81L-25 39L8 29L44 48L65 105L71 158L38 207L0 219L-49 203L-71 159Z",
    hide,
  );
  for (const side of [-1, 1]) {
    c.save();
    c.scale(side, 1);
    plate(c, "M18 60L48 53L77 107L68 141L43 137L12 107Z", metal);
    plate(c, "M7 208L45 119L61 126L23 213Z", "#47322a");
    for (let i = 0; i < 6; i++)
      disc(c, 52 - i * 6, 130 + 14 * i, 2.5, 2.5, "#c89958");
    plate(c, "M25 85Q64 92 73 26Q84 109 34 109Z", "#e0be82");
    plate(c, "M25 85L43 83L52 104L34 112Z", metal);
    c.restore();
  }
  plate(c, "M-36 83L-19 68L12 67L38 78L30 118L14 146L-14 146L-31 117Z", hide);
  plate(c, "M-40 74L0 61L40 74L28 94L0 108L-30 91Z", metal);
  for (const side of [-1, 1]) disc(c, side * 20, 100, 7, 3, "#f99f40");
  plate(c, "M-19 121L19 121L24 141L10 151L-14 148L-24 140Z", "#302526");
  for (const side of [-1, 1]) disc(c, side * 11, 134, 5, 4, "#110f12");
  bullseye(c, 181, 30);
}

export function drawTrainingTarget(c: Ink, l: WorldEnemyLayout) {
  const e = l.enemy,
    kind = e.training!.kind;
  const giant = kind === "giant",
    armored = kind === "armored";
  const h = l.height / 300;
  if (h <= 0) return;
  c.save();
  c.translate(l.x, l.y);
  c.scale(h, h);
  disc(c, 0, 0, 78, 11, "#030907aa");
  if (l.pose === 4) c.rotate(Math.PI * 0.46);
  c.translate(0, -300);
  const metal = material(c, 47, iron),
    wood = material(c, 17, oak);
  const straw = material(c, 42, ["#613c22", "#dfb764", "#b38242", "#58381e"]);
  const sway = Math.max(-0.42, Math.min(0.42, l.swayAngle * 0.38));
  if (giant) {
    drawBeast(c, metal, sway);
  } else if (kind === "bag") {
    c.rotate(-sway);
    plate(c, "M-4 -300H4V-1L34 31H-34L-4 -1Z", "#2c2925");
    plate(
      c,
      "M-37 42Q-35 15 0 15Q35 15 37 42V199Q37 225 0 226Q-37 225 -37 199Z",
      material(c, 37, ["#321c1b", "#a14732", "#732b23", "#22191a"]),
    );
    for (const y of [36, 189]) {
      c.fillStyle = metal;
      c.fillRect(-37, y, 74, 16);
    }
    bullseye(c, 103, 27);
  } else {
    plate(c, "M-44 294L-25 277H25L44 294V300H-44Z", metal);
    plate(c, "M-12 293L-10 39H10L12 293Z", wood);
    c.translate(0, 273);
    c.rotate(sway * 0.5 + e.hitFlash * 0.07);
    c.translate(0, -273);
    if (kind === "post") {
      plate(c, "M-32 24Q0 11 32 24V262H-32Z", material(c, 32, oak));
      for (let x = -25; x < 32; x += 9) {
        c.fillStyle = "#331c1659";
        c.fillRect(x, 28, 1.5, 229);
      }
      for (const y of [27, 155, 244]) {
        c.fillStyle = metal;
        c.fillRect(-33, y, 66, 14);
      }
    } else {
      plate(c, "M-81 74L81 70V91L-81 94Z", material(c, 81, oak));
      for (const side of [-1, 1]) {
        c.save();
        c.scale(side, 1);
        plate(c, "M22 59L69 66L67 98L26 109Z", straw);
        for (let i = 0; i < 17; i++) {
          c.fillStyle = i % 2 ? "#d2a457" : "#825326";
          c.fillRect(50, 66 + i * 1.85, 18 + Math.sin(i * 17) * 8, 1.5);
        }
        c.fillStyle = "#512e1b";
        c.fillRect(57, 64, 6, 36);
        if (armored) plate(c, "M28 54L60 48L78 63L72 100L42 93Z", metal);
        c.restore();
      }
      const body =
        "M-17 51L-46 65L-42 137L-28 166L-36 191L32 195L27 161L44 139L46 65L17 51Z";
      plate(c, body, straw);
      c.save();
      c.clip(new Path2D(body));
      for (let i = 0; i < 94; i++) {
        c.fillStyle = i % 2 ? "#f8d77f77" : "#3c211672";
        c.fillRect(i - 46, 52 + ((i * 53) % 48), 1.1, 125);
      }
      c.restore();
      for (let i = 0; i < 38; i++) {
        c.fillStyle = ["#af7b3b", "#d7a955", "#86562a"][i % 3];
        c.fillRect(-34 + i * 1.78, 185, 1.8, 10 + Math.cos(i * 5) * 7);
      }
      for (const y of [54, 145, 153, 161]) {
        c.fillStyle = "#42271a";
        c.fillRect(-35, y, 70, 7);
        c.fillStyle = "#a57a47";
        c.fillRect(-34, y + 1, 68, 2);
      }
      if (armored) {
        plate(
          c,
          "M-43 66L0 56L43 66L38 137L0 154L-38 137Z",
          metal,
          "#171c22",
          4,
        );
        for (const x of [-33, 33])
          for (const y of [75, 129]) disc(c, x, y, 3, 3, "#cda867");
      }
      plate(
        c,
        "M-23 14L-17 3L14 1L24 11L21 43L12 55L-16 54L-23 42Z",
        armored ? metal : straw,
      );
      plate(c, "M-22 20L0 24L22 19L20 30L0 35L-22 30Z", "#37221b");
      for (const x of [-11, 11]) disc(c, x, 27, 4, 2, "#ffa64a");
      for (let x = -9; x <= 9; x += 5) {
        c.fillStyle = "#523321";
        c.fillRect(x, 41, 1.5, 6);
      }
    }
    bullseye(c, 101, kind === "post" ? 24 : 32);
  }
  if (e.hitFlash)
    disc(
      c,
      0,
      giant ? 181 : 102,
      30,
      30,
      "rgba(255,245,190," + e.hitFlash * 0.68 + ")",
    );
  c.restore();
}

export function drawWoodBarrel(
  c: Ink,
  x: number,
  y: number,
  scale: number,
  lift: number,
  roll: number,
  surface?: (c: Ink, wall: Path2D) => void,
) {
  c.save();
  c.translate(x, y);
  c.scale(scale / 100, scale / 100);
  if (!surface) disc(c, 0, 0, 42, 8, "#05091099");
  c.translate(0, -50 - lift * 100);
  c.rotate(roll);
  const wall = "M-31 -46Q-42 0 -31 43Q0 54 31 43Q42 0 31 -46Z";
  plate(c, wall, material(c, 36, oak));
  for (let i = -3; i <= 3; i++) {
    c.beginPath();
    c.moveTo(i * 8, -46);
    c.quadraticCurveTo(i * 11, 0, i * 8, 44);
    c.lineWidth = 1;
    c.strokeStyle = "#291b19";
    c.stroke();
  }
  surface?.(c, new Path2D(wall));
  for (const yy of [-41, -19, 23, 39]) {
    c.save();
    c.translate(0, yy);
    plate(
      c,
      "M-35 -5Q0 4 35 -5V2Q0 12 -35 2Z",
      material(c, 35, iron),
      "#17171a",
      1,
    );
    for (const xx of [-26, 0, 26]) disc(c, xx, xx ? 1 : 3, 1, 1, "#d3b28b");
    c.restore();
  }
  disc(c, 0, -46, 33, 8, "#272326");
  disc(c, 0, -46, 30, 6, "#c38c52");
  disc(c, 0, -46, 27, 5, "#885130");
  bullseye(c, 3, 15);
  c.restore();
}
