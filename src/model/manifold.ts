import type { Vec2, Vec3, CrossSection, Manifold } from "manifold-3d";
import type { ManifoldToplevel } from "manifold-3d";
import init from "manifold-3d";
import manifold_wasm from "manifold-3d/manifold.wasm?url";

// NOTE: all values are in mm

export const CLIP_HEIGHT = 12;

export type ShapeType = "box" | "cylinder" | "cradle" | "hook" | "rack";

export interface ModelParams {
  shape: ShapeType;
  height: number;
  width: number;
  depth: number;
  radius: number;
  wall: number;
  bottom: number;
  openBottom: boolean;
  dividers: number;
  slotPercent: number;
  lipHeight: number;
  holeCount: number;
  holeDiameter: number;
}

// Load manifold 3d
class ManifoldModule {
  private static wasmPromise: Promise<ManifoldToplevel> | undefined = undefined;
  static get(): Promise<ManifoldToplevel> {
    if (this.wasmPromise === undefined) {
      this.wasmPromise = (async () => {
        const wasm = await init({ locateFile: () => manifold_wasm });
        await wasm.setup();
        return wasm;
      })();
    }
    return this.wasmPromise;
  }
}

// Generates a CCW arc (quarter)
function generateArc({
  center,
  radius,
}: {
  center: Vec2;
  radius: number;
}): Vec2[] {
  // Number of segments (total points - 2)
  const N_SEGMENTS = 10;
  const N_POINTS = N_SEGMENTS + 2;

  const pts: Vec2[] = [];
  for (let i = 0; i < N_POINTS; i++) {
    const angle = (i * (Math.PI / 2)) / (N_POINTS - 1);

    pts.push([
      center[0] + radius * Math.cos(angle),
      center[1] + radius * Math.sin(angle),
    ]);
  }

  return pts;
}

// Rounded rect centered at (0,0)
async function roundedRectangle(
  size: Vec2,
  cornerRadius: number,
): Promise<CrossSection> {
  const { CrossSection } = await ManifoldModule.get();
  const w = size[0];
  const h = size[1];
  const r = Math.max(0, Math.min(cornerRadius, w / 2 - 0.1, h / 2 - 0.1));
  if (r <= 0.05) {
    return CrossSection.square([w, h], true);
  }

  const basicArc = generateArc({
    center: [w / 2 - r, h / 2 - r],
    radius: r,
  });

  // Reuse the basic arc and mirror & reverse as necessary for each corner
  const topRight: Vec2[] = basicArc;
  const topLeft: Vec2[] = Array.from(basicArc.map(([x, y]) => [-x, y]));
  topLeft.reverse();
  const bottomLeft: Vec2[] = basicArc.map(([x, y]) => [-x, -y]);
  const bottomRight: Vec2[] = Array.from(basicArc.map(([x, y]) => [x, -y]));
  bottomRight.reverse();

  const vertices: Vec2[] = [
    ...topRight,
    ...topLeft,
    ...bottomLeft,
    ...bottomRight,
  ];

  return new CrossSection(vertices);
}

async function clipRCrossSection(): Promise<CrossSection> {
  const { CrossSection } = await ManifoldModule.get();

  const vertices: Vec2[] = [
    [0.95, 0],
    [2.45, 0],
    [2.45, 3.7],
    [3.05, 4.3],
    [3.05, 5.9],
    [2.45, 6.5],
    [0.95, 6.5],
    [0.95, 0],
  ];

  return new CrossSection(vertices).rotate(180);
}

// The skadis clips, starting at the origin and pointing in -Y
// If chamfer is true, the bottom of the clip has a 45 deg chamfer
// (to print without supports)
export async function clips(
  chamfer: boolean = false,
): Promise<[Manifold, Manifold]> {
  const clipR = (await clipRCrossSection()).extrude(CLIP_HEIGHT);
  const clipL = (await clipRCrossSection()).mirror([1, 0]).extrude(CLIP_HEIGHT);

  if (!chamfer) {
    return [clipR, clipL];
  }

  const n: Vec3 = [0, 1, 1]; /* a 45deg normal defining the trim plane */
  return [clipR.trimByPlane(n, 0), clipL.trimByPlane(n, 0)];
}

// Attach IKEA SKADIS clips to a flat back face at y = backY
async function attachClips(
  body: Manifold,
  backY: number,
  flatBackWidth: number,
  height: number,
): Promise<Manifold> {
  const padding = 5; /* mm */
  const W = Math.max(0, flatBackWidth - 2 * padding);
  const gw = 40; // (horizontal) gap between clip origins
  const N = Math.max(1, Math.floor(W / gw + 1));
  const M = N - 1;
  const dx = ((-1 * M) / 2) * gw;

  const H = Math.max(0, height - CLIP_HEIGHT);
  const gh = 40;
  const NV = Math.max(1, Math.floor(H / gh + 1));

  let res = body;
  for (let i = 0; i < N; i++) {
    for (let j = 0; j < NV; j++) {
      const chamfer = j > 0;
      const [clipL, clipR] = await clips(chamfer);
      res = res.add(clipL.translate(i * gw + dx, backY, j * gh));
      res = res.add(clipR.translate(i * gw + dx, backY, j * gh));
    }
  }
  return res;
}

// The box (without clips) with origin in the middle of the bottom face
export async function base(
  height: number,
  width: number,
  depth: number,
  radius: number,
  wall: number,
  bottom: number,
  openBottom: boolean = false,
): Promise<Manifold> {
  const innerRadius = Math.max(0, radius - wall);
  const outer = (await roundedRectangle([width, depth], radius)).extrude(
    height,
  );
  const innerCS = await roundedRectangle(
    [Math.max(2, width - 2 * wall), Math.max(2, depth - 2 * wall)],
    innerRadius,
  );
  const innerNeg = openBottom
    ? innerCS.extrude(height + 2).translate([0, 0, -1])
    : innerCS
        .extrude(Math.max(1, height - bottom + 1))
        .translate([0, 0, bottom]);

  return outer.subtract(innerNeg);
}

// 1. Box (rounded rectangle container, with optional dividers & open bottom)
export async function box(
  height: number,
  width: number,
  depth: number,
  radius: number,
  wall: number,
  bottom: number,
  openBottom: boolean = false,
  dividers: number = 0,
): Promise<Manifold> {
  const { CrossSection } = await ManifoldModule.get();
  let res = await base(height, width, depth, radius, wall, bottom, openBottom);

  const divCount = Math.max(0, Math.round(dividers));
  if (divCount > 0) {
    const innerW = width - 2 * wall;
    for (let k = 1; k <= divCount; k++) {
      const x = -innerW / 2 + (k * innerW) / (divCount + 1);
      const divider = CrossSection.square([wall, depth - wall], true)
        .translate([x, 0])
        .extrude(height);
      res = res.add(divider);
    }
  }

  const flatBackWidth = Math.max(16, width - 2 * radius);
  return attachClips(res, -depth / 2, flatBackWidth, height);
}

// 2. Cylinder / Ring Holder (smooth tangent-bridged flat back for SKADIS clips)
export async function cylinderHolder(
  height: number,
  outerDiameter: number,
  wall: number,
  bottom: number,
  openBottom: boolean = false,
): Promise<Manifold> {
  const { CrossSection } = await ManifoldModule.get();
  const outerR = Math.max(8, outerDiameter / 2);
  const innerR = Math.max(2, outerR - wall);

  const clipCols = Math.max(1, Math.floor((outerDiameter * 0.7 - 10) / 40 + 1));
  const backPlateWidth = Math.max(18, (clipCols - 1) * 40 + 14);
  const barThickness = Math.max(wall + 1, 3);

  const outerCircle = CrossSection.circle(outerR, 64);
  const backBar = CrossSection.square(
    [backPlateWidth, barThickness],
    true,
  ).translate([0, -outerR + barThickness / 2]);

  const outerProfile = CrossSection.hull([outerCircle, backBar]);
  const outer = outerProfile.extrude(height);

  const innerCircle = CrossSection.circle(innerR, 64);
  const innerNeg = openBottom
    ? innerCircle.extrude(height + 2).translate([0, 0, -1])
    : innerCircle
        .extrude(Math.max(1, height - bottom + 1))
        .translate([0, 0, bottom]);

  const body = outer.subtract(innerNeg);
  return attachClips(body, -outerR, backPlateWidth, height);
}

// 3. U-Cradle (front-open slot holder for phones, remotes, tools, power banks)
export async function cradleHolder(
  height: number,
  width: number,
  depth: number,
  radius: number,
  wall: number,
  bottom: number,
  openBottom: boolean = false,
  slotPercent: number = 60,
): Promise<Manifold> {
  const { CrossSection } = await ManifoldModule.get();
  let res = await base(height, width, depth, radius, wall, bottom, openBottom);

  const innerW = Math.max(6, width - 2 * wall);
  const clampedPct = Math.max(20, Math.min(100, slotPercent));
  const slotW = Math.min(innerW, Math.max(6, (innerW * clampedPct) / 100));

  const zStart = openBottom ? -1 : bottom;
  const zHeight = height - zStart + 2;
  const cutout = CrossSection.square([slotW, depth / 2 + 2], true)
    .translate([0, depth / 4 + 1])
    .extrude(zHeight)
    .translate([0, 0, zStart]);

  res = res.subtract(cutout);

  const flatBackWidth = Math.max(16, width - 2 * radius);
  return attachClips(res, -depth / 2, flatBackWidth, height);
}

// 4. Hook / L-Bracket (support-free J-hook & wide shelf/headphone bracket)
export async function hookBracket(
  height: number,
  width: number,
  reach: number,
  wall: number,
  bottom: number,
  lipHeight: number,
): Promise<Manifold> {
  const { CrossSection, Manifold } = await ManifoldModule.get();

  const backThick = Math.max(4, wall + 2);
  const armThick = Math.max(4.5, bottom + 1.5);
  const lipThick = Math.max(3.5, wall + 1.5);
  const effectiveW = Math.max(12, width);
  const effectiveReach = Math.max(10, reach);
  const effectiveLip = armThick + Math.max(2, lipHeight);

  const totalD = backThick + effectiveReach + lipThick;
  const backY = -totalD / 2;

  const backPlate = CrossSection.square([effectiveW, backThick], true)
    .translate([0, backY + backThick / 2])
    .extrude(height);

  const arm = CrossSection.square([effectiveW, totalD], true).extrude(armThick);

  const lip = CrossSection.square([effectiveW, lipThick], true)
    .translate([0, totalD / 2 - lipThick / 2])
    .extrude(effectiveLip);

  let body = backPlate.add(arm).add(lip);

  // Add a small 45-deg inner fillet rib where arm meets backplate for extra strength
  const ribSize = Math.min(
    5,
    Math.max(0, height - armThick - 1),
    effectiveReach * 0.4,
  );
  if (ribSize >= 2) {
    const ribBase = CrossSection.square([effectiveW, ribSize], true)
      .translate([0, backY + backThick + ribSize / 2])
      .extrude(0.2)
      .translate([0, 0, armThick]);
    const ribTop = CrossSection.square([effectiveW, 0.2], true)
      .translate([0, backY + backThick + 0.1])
      .extrude(ribSize)
      .translate([0, 0, armThick]);
    body = body.add(Manifold.hull([ribBase, ribTop]));
  }

  return attachClips(body, backY, effectiveW, height);
}

// 5. Tool Rack (horizontal perforated plate with circular holes & side gussets)
export async function toolRack(
  height: number,
  width: number,
  depth: number,
  wall: number,
  holeCount: number,
  holeDiameter: number,
): Promise<Manifold> {
  const { CrossSection, Manifold } = await ManifoldModule.get();

  const count = Math.max(1, Math.min(8, Math.round(holeCount)));
  const dia = Math.max(5, Math.min(40, holeDiameter));
  const gussetThick = 3;
  const sideMargin = gussetThick + 4;
  const minGap = 4;

  const minWidth = count * dia + (count - 1) * minGap + 2 * sideMargin;
  const effectiveW = Math.max(width, minWidth);

  const backThick = Math.max(4, wall + 2);
  const plateDepth = Math.max(depth - 2 * wall, dia + 10);
  const plateThick = 6;
  const totalD = backThick + plateDepth;
  const backY = -totalD / 2;

  // Backplate
  const backPlate = CrossSection.square([effectiveW, backThick], true)
    .translate([0, backY + backThick / 2])
    .extrude(height);

  // Horizontal perforated plate (2D boolean subtraction -> clean extrusion)
  let plateCS = CrossSection.square([effectiveW, totalD], true);
  const holeY = backY + backThick + plateDepth / 2;
  const usableW = effectiveW - 2 * sideMargin;
  const step = usableW / count;

  for (let k = 0; k < count; k++) {
    const hx = -usableW / 2 + (k + 0.5) * step;
    const hole = CrossSection.circle(dia / 2, 40).translate([hx, holeY]);
    plateCS = plateCS.subtract(hole);
  }

  let body = backPlate.add(plateCS.extrude(plateThick));

  // Add support-free side triangular gussets for rigidity when tall enough
  if (height > plateThick + 6) {
    const gussetReach = Math.min(plateDepth - 2, height - plateThick);
    for (const sign of [-1, 1]) {
      const gx = sign * (effectiveW / 2 - gussetThick / 2);
      const gBottom = CrossSection.square([gussetThick, gussetReach], true)
        .translate([gx, backY + backThick + gussetReach / 2])
        .extrude(0.2)
        .translate([0, 0, plateThick]);
      const gBack = CrossSection.square([gussetThick, 0.2], true)
        .translate([gx, backY + backThick + 0.1])
        .extrude(height - plateThick)
        .translate([0, 0, plateThick]);
      body = body.add(Manifold.hull([gBottom, gBack]));
    }
  }

  return attachClips(body, backY, effectiveW, height);
}

// Unified entry point for all shapes
export async function buildModel(params: ModelParams): Promise<Manifold> {
  switch (params.shape) {
    case "box":
      return box(
        params.height,
        params.width,
        params.depth,
        params.radius,
        params.wall,
        params.bottom,
        params.openBottom,
        params.dividers,
      );
    case "cylinder":
      return cylinderHolder(
        params.height,
        params.width,
        params.wall,
        params.bottom,
        params.openBottom,
      );
    case "cradle":
      return cradleHolder(
        params.height,
        params.width,
        params.depth,
        params.radius,
        params.wall,
        params.bottom,
        params.openBottom,
        params.slotPercent,
      );
    case "hook":
      return hookBracket(
        params.height,
        params.width,
        params.depth,
        params.wall,
        params.bottom,
        params.lipHeight,
      );
    case "rack":
      return toolRack(
        params.height,
        params.width,
        params.depth,
        params.wall,
        params.holeCount,
        params.holeDiameter,
      );
  }
}
