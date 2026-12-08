import type { Vec2, Vec3, CrossSection, Manifold } from "manifold-3d";
import type { ManifoldToplevel } from "manifold-3d";
import init from "manifold-3d";
import manifold_wasm from "manifold-3d/manifold.wasm?url";

// NOTE: all values are in mm

export const CLIP_HEIGHT = 12;
export const SKADIS_GRID_PITCH = 40;
export const SQUARE10_GRID_PITCH = 38;
export const SQUARE10_CLIP_HEIGHT = 9.2;
export const SQUARE10_HANG_HOOK_HEIGHT = 9.0;

export type ShapeType =
  "box" | "cylinder" | "cradle" | "bracket" | "hook" | "rack" | "board";

export type CornerStyle = "square" | "rounded" | "chamfered";

export type HookStyle = "j-hook" | "angled" | "double" | "l-hook";

export type MountType = "clip" | "hook";

export type BoardStandard = "skadis" | "square10";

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
  cornerStyle: CornerStyle;
  hookStyle: HookStyle;
  holeCount: number;
  holeDiameter: number;
  clipTolerance: number;
  mountType: MountType;
  boardStandard: BoardStandard;
  boardMountHoles: boolean;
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

async function clipRCrossSection(tolerance: number = 0): Promise<CrossSection> {
  const { CrossSection } = await ManifoldModule.get();
  // Positive tolerance widens prongs slightly (tighter fit); negative narrows (looser fit)
  const dt = Math.max(-0.25, Math.min(0.25, tolerance));

  const vertices: Vec2[] = [
    [0.95, 0],
    [2.45 + dt, 0],
    [2.45 + dt, 3.7],
    [3.05 + dt, 4.3],
    [3.05 + dt, 5.9],
    [2.45 + dt, 6.5],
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
  tolerance: number = 0,
): Promise<[Manifold, Manifold]> {
  const clipR = (await clipRCrossSection(tolerance)).extrude(CLIP_HEIGHT);
  const clipL = (await clipRCrossSection(tolerance))
    .mirror([1, 0])
    .extrude(CLIP_HEIGHT);

  if (!chamfer) {
    return [clipR, clipL];
  }

  const n: Vec3 = [0, 1, 1]; /* a 45deg normal defining the trim plane */
  return [clipR.trimByPlane(n, 0), clipL.trimByPlane(n, 0)];
}

// Classic IKEA SKADIS downward hanging hook (挂扣式):
// Slides horizontally into the 5x15mm slot (total height 10mm < 11.96mm usable slot height),
// then drops down 5.5mm to catch behind the 5mm official board.
export const HANG_HOOK_HEIGHT = 10;

export async function hangingHook(tolerance: number = 0): Promise<Manifold> {
  const { CrossSection } = await ManifoldModule.get();
  // Positive tolerance widens hook slightly (tighter lateral fit); negative narrows (looser fit)
  const dt = Math.max(-0.25, Math.min(0.25, tolerance));
  const hookWidth = 4.6 + 2 * dt; // 4.6mm default inside 5.0mm slot
  const boardClearance = 5.15 - dt * 0.5; // clears 5.0mm IKEA SKADIS board
  const tongueThick = 3.0;
  const neckHeight = 4.5;
  const dropDepth = HANG_HOOK_HEIGHT - neckHeight; // 5.5mm downward catch behind board

  const yBack = -boardClearance;
  const yTip = -(boardClearance + tongueThick);

  // 2D side profile in (y, z) plane (strictly CCW for Manifold CrossSection),
  // extruded along X centered at x = 0: extrudeSideProfile maps 2D u -> +Y, 2D v -> +Z.
  const pts: Vec2[] = [
    [0.2, dropDepth], // slight overlap into back wall for watertight union
    [0.2, HANG_HOOK_HEIGHT],
    [yTip + 1.5, HANG_HOOK_HEIGHT], // 1.5mm top-back chamfer for smooth entry
    [yTip, HANG_HOOK_HEIGHT - 1.5],
    [yTip, 1.0],
    [yTip + 1.0, 0], // 1mm bottom-tip chamfer for easy insertion
    [yBack, 0],
    [yBack, dropDepth],
  ];

  return extrudeSideProfile(new CrossSection(pts), hookWidth);
}

// 10x10mm square-hole pegboard (38mm pitch, 1.5mm thick metal plate):
// Split-tab forward-cantilever snap clip (100% support-free with 45-deg bottom chamfer)
async function square10ClipRCrossSection(
  tolerance: number = 0,
): Promise<CrossSection> {
  const { CrossSection } = await ManifoldModule.get();
  const dt = Math.max(-0.25, Math.min(0.25, tolerance));
  const boardDepth = 1.75 - dt * 0.5; // clears 1.5mm painted steel board
  const xIn = 3.7 + dt;
  const xOut = 4.75 + dt; // 9.5mm neck width inside 10.0mm square hole
  const xBarb = 5.25 + dt; // 10.5mm barb span (~5.8% flex strain, matches SKADIS feel)

  const vertices: Vec2[] = [
    [xOut, -0.2], // slight overlap into back wall for watertight union
    [xOut, boardDepth],
    [xBarb, boardDepth + 0.85],
    [xBarb, boardDepth + 1.55],
    [xIn + 0.5, boardDepth + 2.65],
    [xIn, boardDepth + 2.65],
    [xIn, -0.2],
  ];

  return new CrossSection(vertices).rotate(180);
}

export async function square10Clips(
  chamfer: boolean = false,
  tolerance: number = 0,
): Promise<[Manifold, Manifold]> {
  const clipR = (await square10ClipRCrossSection(tolerance)).extrude(
    SQUARE10_CLIP_HEIGHT,
  );
  const clipL = (await square10ClipRCrossSection(tolerance))
    .mirror([1, 0])
    .extrude(SQUARE10_CLIP_HEIGHT);

  if (!chamfer) {
    return [clipR, clipL];
  }

  const n: Vec3 = [0, 1, 1];
  return [clipR.trimByPlane(n, 0), clipL.trimByPlane(n, 0)];
}

// 10x10mm square-hole pegboard downward hanging hook (挂扣式, 1.5mm board thickness):
// Total height 9.0mm < 10.0mm square hole so multi-hook accessories insert straight horizontally.
export async function square10HangingHook(
  tolerance: number = 0,
): Promise<Manifold> {
  const { CrossSection } = await ManifoldModule.get();
  const dt = Math.max(-0.25, Math.min(0.25, tolerance));
  const hookWidth = 9.4 + 2 * dt; // 9.4mm inside 10.0mm square hole
  const boardClearance = 1.75 - dt * 0.5; // clears 1.5mm painted steel plate
  const tongueThick = 2.8;
  const neckHeight = 4.5;
  const dropDepth = SQUARE10_HANG_HOOK_HEIGHT - neckHeight; // 4.5mm catch behind board

  const yBack = -boardClearance;
  const yTip = -(boardClearance + tongueThick);

  const pts: Vec2[] = [
    [0.2, dropDepth],
    [0.2, SQUARE10_HANG_HOOK_HEIGHT],
    [yTip + 1.2, SQUARE10_HANG_HOOK_HEIGHT],
    [yTip, SQUARE10_HANG_HOOK_HEIGHT - 1.2],
    [yTip, 1.0],
    [yTip + 1.0, 0],
    [yBack, 0],
    [yBack, dropDepth],
  ];

  return extrudeSideProfile(new CrossSection(pts), hookWidth);
}

// Attach pegboard mounts (snap-fit clips OR hanging hooks) for SKADIS (40mm/5mm) or Square 10x10 (38mm/1.5mm)
async function attachClips(
  body: Manifold,
  backY: number,
  flatBackWidth: number,
  height: number,
  clipTolerance: number = 0,
  mountType: MountType = "clip",
  boardStandard: BoardStandard = "skadis",
): Promise<Manifold> {
  const isSq10 = boardStandard === "square10";
  const padding = isSq10 ? 6 : 5; /* mm */
  const W = Math.max(0, flatBackWidth - 2 * padding);
  const gw = isSq10 ? SQUARE10_GRID_PITCH : SKADIS_GRID_PITCH;
  const N = Math.max(1, Math.floor(W / gw + 1));
  const M = N - 1;
  const dx = ((-1 * M) / 2) * gw;

  const mountH = isSq10
    ? mountType === "hook"
      ? SQUARE10_HANG_HOOK_HEIGHT
      : SQUARE10_CLIP_HEIGHT
    : mountType === "hook"
      ? HANG_HOOK_HEIGHT
      : CLIP_HEIGHT;
  const H = Math.max(0, height - mountH);
  const gh = gw;
  const NV = Math.max(1, Math.floor(H / gh + 1));
  const totalSpan = (NV - 1) * gh + mountH;
  let dz = Math.max(0, (height - totalSpan) / 2);
  // For hanging hooks on short 1-level parts, keep bottom tongue flush on Z=0 for support-free printing
  if (mountType === "hook" && dz < 2.0) {
    dz = 0;
  }

  let res = body;
  for (let i = 0; i < N; i++) {
    for (let j = 0; j < NV; j++) {
      const zPos = dz + j * gh;
      if (mountType === "hook") {
        const hk = isSq10
          ? await square10HangingHook(clipTolerance)
          : await hangingHook(clipTolerance);
        res = res.add(hk.translate(i * gw + dx, backY, zPos));
      } else {
        // Chamfer underside whenever the clip does not sit directly on the z=0 build plate
        const chamfer = zPos > 0.05;
        const [clipL, clipR] = isSq10
          ? await square10Clips(chamfer, clipTolerance)
          : await clips(chamfer, clipTolerance);
        res = res.add(clipL.translate(i * gw + dx, backY, zPos));
        res = res.add(clipR.translate(i * gw + dx, backY, zPos));
      }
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
  clipTolerance: number = 0,
  mountType: MountType = "clip",
  boardStandard: BoardStandard = "skadis",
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
  return attachClips(
    res,
    -depth / 2,
    flatBackWidth,
    height,
    clipTolerance,
    mountType,
    boardStandard,
  );
}

// 2. Cylinder / Ring Holder (smooth tangent-bridged flat back for pegboard mounts)
export async function cylinderHolder(
  height: number,
  outerDiameter: number,
  wall: number,
  bottom: number,
  openBottom: boolean = false,
  clipTolerance: number = 0,
  mountType: MountType = "clip",
  boardStandard: BoardStandard = "skadis",
): Promise<Manifold> {
  const { CrossSection } = await ManifoldModule.get();
  const safeWall = Math.max(0.8, wall);
  const innerR = Math.max(3, (outerDiameter - 2 * safeWall) / 2);
  const outerR = innerR + safeWall;
  const effectiveOuterDia = 2 * outerR;
  const safeHeight = Math.max(CLIP_HEIGHT, height);

  const pitch =
    boardStandard === "square10" ? SQUARE10_GRID_PITCH : SKADIS_GRID_PITCH;
  const clipCols = Math.max(
    1,
    Math.floor((effectiveOuterDia * 0.7 - 10) / pitch + 1),
  );
  const backPlateWidth =
    clipCols > 1
      ? (clipCols - 1) * pitch + 16
      : Math.min(20, Math.max(12, effectiveOuterDia * 0.6));
  const barThickness = Math.max(safeWall + 1, 3);

  const outerCircle = CrossSection.circle(outerR, 64);
  const backBar = CrossSection.square(
    [backPlateWidth, barThickness],
    true,
  ).translate([0, -outerR + barThickness / 2]);

  const outerProfile = CrossSection.hull([outerCircle, backBar]);
  const outer = outerProfile.extrude(safeHeight);

  const effectiveBottom = Math.min(bottom, Math.max(1, safeHeight - 2));
  const innerCircle = CrossSection.circle(innerR, 64);
  const innerNeg = openBottom
    ? innerCircle.extrude(safeHeight + 2).translate([0, 0, -1])
    : innerCircle
        .extrude(Math.max(1, safeHeight - effectiveBottom + 1))
        .translate([0, 0, effectiveBottom]);

  const body = outer.subtract(innerNeg);
  return attachClips(
    body,
    -outerR,
    backPlateWidth,
    safeHeight,
    clipTolerance,
    mountType,
    boardStandard,
  );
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
  clipTolerance: number = 0,
  mountType: MountType = "clip",
  boardStandard: BoardStandard = "skadis",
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
  return attachClips(
    res,
    -depth / 2,
    flatBackWidth,
    height,
    clipTolerance,
    mountType,
    boardStandard,
  );
}

// Helper: 2D rectangle centered at (0,0) with flat back edge (y = -d/2) and styled front corners (y = +d/2)
async function frontStyledRect(
  w: number,
  d: number,
  cornerSize: number,
  style: CornerStyle,
): Promise<CrossSection> {
  const { CrossSection } = await ManifoldModule.get();
  const c = Math.max(0, Math.min(cornerSize, w / 2 - 0.2, d - 1));
  if (style === "square" || c <= 0.1) {
    return CrossSection.square([w, d], true);
  }

  const hw = w / 2;
  const hd = d / 2;

  if (style === "chamfered") {
    const pts: Vec2[] = [
      [-hw, -hd],
      [hw, -hd],
      [hw, hd - c],
      [hw - c, hd],
      [-hw + c, hd],
      [-hw, hd - c],
    ];
    return new CrossSection(pts);
  }

  // style === "rounded"
  const topRight = generateArc({ center: [hw - c, hd - c], radius: c });
  const topLeft: Vec2[] = topRight.map(([x, y]) => [-x, y]);
  topLeft.reverse();
  const pts: Vec2[] = [[-hw, -hd], [hw, -hd], ...topRight, ...topLeft];
  return new CrossSection(pts);
}

// 4. Shelf Bracket / 挂托 (L-bracket / tray with selectable square, rounded, or chamfered corners)
export async function shelfBracket(
  height: number,
  width: number,
  reach: number,
  wall: number,
  bottom: number,
  lipHeight: number,
  cornerStyle: CornerStyle = "square",
  clipTolerance: number = 0,
  mountType: MountType = "clip",
  boardStandard: BoardStandard = "skadis",
): Promise<Manifold> {
  const { CrossSection, Manifold } = await ManifoldModule.get();

  const backThick = Math.max(4, wall + 2);
  const armThick = Math.max(4.5, bottom + 1.5);
  const lipThick = Math.max(3.5, wall + 1.5);
  const effectiveW = Math.max(16, width);
  const effectiveReach = Math.max(12, reach);
  const effectiveLip = armThick + Math.max(2, lipHeight);

  const totalD = backThick + effectiveReach + lipThick;
  const backY = -totalD / 2;
  const cornerSize = Math.min(14, effectiveW * 0.28, effectiveReach * 0.55);

  const backPlate = CrossSection.square([effectiveW, backThick], true)
    .translate([0, backY + backThick / 2])
    .extrude(height);

  const shelfOuter2D = await frontStyledRect(
    effectiveW,
    totalD,
    cornerSize,
    cornerStyle,
  );
  const arm = shelfOuter2D.extrude(armThick);

  // Front lip following the selected corner style (straight, rounded wrap, or 45-deg chamfered wrap)
  let lip: Manifold;
  if (cornerStyle === "square") {
    lip = CrossSection.square([effectiveW, lipThick], true)
      .translate([0, totalD / 2 - lipThick / 2])
      .extrude(effectiveLip);
  } else {
    const innerW = Math.max(2, effectiveW - 2 * lipThick);
    const innerD = Math.max(2, totalD - lipThick);
    const innerCorner = Math.max(0.5, cornerSize - lipThick);
    const shelfInner2D = (
      await frontStyledRect(innerW, innerD, innerCorner, cornerStyle)
    ).translate([0, -lipThick / 2]);
    const maskDepth = cornerSize + lipThick + 0.5;
    const lipMask2D = CrossSection.square(
      [effectiveW + 2, maskDepth],
      true,
    ).translate([0, totalD / 2 - maskDepth / 2 + 0.5]);
    lip = shelfOuter2D
      .subtract(shelfInner2D)
      .intersect(lipMask2D)
      .extrude(effectiveLip);
  }

  let body = backPlate.add(arm).add(lip);

  // Add a 45-deg inner reinforcing chamfer where arm meets backplate for chamfered style
  if (cornerStyle === "chamfered") {
    const ribSize = Math.min(
      6,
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
  }

  return attachClips(
    body,
    backY,
    effectiveW,
    height,
    clipTolerance,
    mountType,
    boardStandard,
  );
}

// Helper: Extrude a 2D (y, z) side profile along X centered at x = 0
function extrudeSideProfile(cs: CrossSection, width: number): Manifold {
  return cs
    .extrude(width)
    .translate([0, 0, -width / 2])
    .rotate([90, 0, 90]);
}

// 5. Pegboard Hook / 挂钩 (4 popular IKEA SKADIS hook styles: J-hook, Angled peg, Double prong, L-hook)
export async function pegHook(
  height: number,
  width: number,
  reach: number,
  wall: number,
  bottom: number,
  lipHeight: number,
  hookStyle: HookStyle = "j-hook",
  clipTolerance: number = 0,
  mountType: MountType = "clip",
  boardStandard: BoardStandard = "skadis",
): Promise<Manifold> {
  const { CrossSection } = await ManifoldModule.get();

  const backThick = Math.max(4, wall + 2);
  const armThick = Math.max(5, bottom + 2);
  const lipThick = 4.2;
  const effectiveReach = Math.max(12, reach);
  const effectiveLip = Math.max(4, lipHeight);

  if (hookStyle === "angled") {
    // Classic 40-deg upward-sloping peg hook with front anti-slip nib (100% support-free)
    const prongW = Math.max(6, Math.min(36, width));
    const backW = Math.max(14, prongW);
    const rise = effectiveReach * 0.82;
    const nibH = 3.5;
    const nibW = 3.5;
    const totalD = backThick + effectiveReach;
    const backY = -totalD / 2;

    const backPlate = CrossSection.square([backW, backThick], true)
      .translate([0, backY + backThick / 2])
      .extrude(height);

    const pts: Vec2[] = [
      [backThick - 0.5, 0],
      [backThick + effectiveReach, rise],
      [backThick + effectiveReach, rise + armThick + nibH],
      [backThick + effectiveReach - nibW, rise + armThick + nibH],
      [backThick + effectiveReach - nibW, rise + armThick],
      [backThick - 0.5, armThick],
    ];
    const peg = extrudeSideProfile(new CrossSection(pts), prongW).translate([
      0,
      backY,
      0,
    ]);

    return attachClips(
      backPlate.add(peg),
      backY,
      backW,
      height,
      clipTolerance,
      mountType,
      boardStandard,
    );
  }

  if (hookStyle === "j-hook") {
    // Classic curved J-hook: smooth rounded inner cradle + rounded tip + 45-deg print-friendly outer bottom
    const prongW = Math.max(6, Math.min(36, width));
    const backW = Math.max(14, prongW);
    const totalD = backThick + effectiveReach + lipThick;
    const backY = -totalD / 2;

    const backPlate = CrossSection.square([backW, backThick], true)
      .translate([0, backY + backThick / 2])
      .extrude(height);

    const outerEndY = totalD;
    const innerEndY = totalD - lipThick;
    const bevel = Math.min(armThick + 3, effectiveReach * 0.4, 9);
    const tipZ = Math.max(bevel + 2, armThick + effectiveLip);
    const tipR = lipThick / 2;

    // Rounded top tip cap (semi-circle from 0 to pi)
    const tipArc: Vec2[] = [];
    const tipSteps = 8;
    for (let i = 0; i <= tipSteps; i++) {
      const a = (i * Math.PI) / tipSteps;
      tipArc.push([
        innerEndY + tipR + tipR * Math.cos(a),
        tipZ + tipR * Math.sin(a),
      ]);
    }

    // Smooth inner J-curve (quarter-circle concave cradle at bottom-front)
    const innerR = Math.min(
      Math.max(2, effectiveReach * 0.45),
      Math.max(2, effectiveLip * 0.75),
      12,
    );
    const innerArc: Vec2[] = [];
    const innerSteps = 10;
    const icY = innerEndY - innerR;
    const icZ = armThick + innerR;
    for (let i = 0; i <= innerSteps; i++) {
      const a = -(i * Math.PI) / (2 * innerSteps); // 0 to -pi/2
      innerArc.push([icY + innerR * Math.cos(a), icZ + innerR * Math.sin(a)]);
    }

    const innerFillet = Math.min(
      4,
      Math.max(0, height - armThick - 1),
      Math.max(0, icY - backThick - 1),
    );

    const pts: Vec2[] = [
      [backThick - 0.5, 0],
      [outerEndY - bevel, 0],
      [outerEndY, bevel],
      ...tipArc,
      ...innerArc,
    ];
    if (innerFillet >= 1.5) {
      pts.push([backThick + innerFillet, armThick]);
      pts.push([backThick - 0.5, armThick + innerFillet]);
    } else {
      pts.push([backThick - 0.5, armThick]);
    }

    const hookArm = extrudeSideProfile(new CrossSection(pts), prongW).translate(
      [0, backY, 0],
    );

    return attachClips(
      backPlate.add(hookArm),
      backY,
      backW,
      height,
      clipTolerance,
      mountType,
      boardStandard,
    );
  }

  // Shared clean straight-arm + inner 45-deg fillet + rounded-tip stop profile for "l-hook" and "double"
  const buildProngProfile = (totalD: number): CrossSection => {
    const innerEndY = totalD - lipThick;
    const tipZ = armThick + effectiveLip;
    const tipR = lipThick / 2;
    const tipArc: Vec2[] = [];
    for (let i = 0; i <= 6; i++) {
      const a = (i * Math.PI) / 6;
      tipArc.push([
        innerEndY + tipR + tipR * Math.cos(a),
        tipZ + tipR * Math.sin(a),
      ]);
    }
    const innerFillet = Math.min(
      4.5,
      Math.max(0, height - armThick - 1),
      effectiveReach * 0.35,
    );
    const pts: Vec2[] = [
      [backThick - 0.5, 0],
      [totalD, 0],
      ...tipArc,
      [innerEndY, armThick],
    ];
    if (innerFillet >= 1.5) {
      pts.push([backThick + innerFillet, armThick]);
      pts.push([backThick - 0.5, armThick + innerFillet]);
    } else {
      pts.push([backThick - 0.5, armThick]);
    }
    return new CrossSection(pts);
  };

  const totalD = backThick + effectiveReach + lipThick;
  const backY = -totalD / 2;

  if (hookStyle === "double") {
    // Dual-prong tool hook (for pliers, hammers, hair dryers, scissors, power tools)
    const prongW = 7;
    const spacing = Math.max(10, width);
    const totalW = spacing + 2 * prongW;

    const backPlate = CrossSection.square([totalW, backThick], true)
      .translate([0, backY + backThick / 2])
      .extrude(height);

    const profile = buildProngProfile(totalD);
    const offsetX = (spacing + prongW) / 2;
    const leftProng = extrudeSideProfile(profile, prongW).translate([
      -offsetX,
      backY,
      0,
    ]);
    const rightProng = extrudeSideProfile(profile, prongW).translate([
      offsetX,
      backY,
      0,
    ]);

    return attachClips(
      backPlate.add(leftProng).add(rightProng),
      backY,
      totalW,
      height,
      clipTolerance,
      mountType,
      boardStandard,
    );
  }

  // hookStyle === "l-hook" (Minimalist straight L-hook)
  const prongW = Math.max(6, Math.min(36, width));
  const backW = Math.max(14, prongW);
  const backPlate = CrossSection.square([backW, backThick], true)
    .translate([0, backY + backThick / 2])
    .extrude(height);
  const prong = extrudeSideProfile(buildProngProfile(totalD), prongW).translate(
    [0, backY, 0],
  );
  return attachClips(
    backPlate.add(prong),
    backY,
    backW,
    height,
    clipTolerance,
    mountType,
    boardStandard,
  );
}

// 6. Tool Rack (horizontal perforated plate with circular holes & side gussets)
export async function toolRack(
  height: number,
  width: number,
  depth: number,
  wall: number,
  holeCount: number,
  holeDiameter: number,
  clipTolerance: number = 0,
  mountType: MountType = "clip",
  boardStandard: BoardStandard = "skadis",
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

  return attachClips(
    body,
    backY,
    effectiveW,
    height,
    clipTolerance,
    mountType,
    boardStandard,
  );
}

// 7. Pegboard / 洞洞板本体 (SKADIS 5mm staggered 5x15mm slots OR Square 10x10 1.5mm regular 38mm grid)
export const SKADIS_BOARD_THICKNESS = 5;
export const SQUARE10_BOARD_THICKNESS = 1.5;

export async function skadisBoard(
  boardWidth: number,
  boardHeight: number,
  cornerRadius: number = 8,
  mountHoles: boolean = true,
  boardStandard: BoardStandard = "skadis",
): Promise<Manifold> {
  const { CrossSection } = await ManifoldModule.get();

  const W = Math.max(60, boardWidth);
  const H = Math.max(60, boardHeight);
  const isSq10 = boardStandard === "square10";
  const T = isSq10 ? SQUARE10_BOARD_THICKNESS : SKADIS_BOARD_THICKNESS;

  let plateCS = await roundedRectangle([W, H], cornerRadius);

  const cutouts: CrossSection[] = [];
  if (isSq10) {
    // 10x10mm square holes, 38mm center-to-center pitch (28mm edge-to-edge), regular grid
    const holeTemplate = CrossSection.square([10, 10], true);
    const margin = 16;
    const pitch = SQUARE10_GRID_PITCH;
    const nCols = Math.max(1, Math.floor((W - 2 * margin) / pitch) + 1);
    const nRows = Math.max(1, Math.floor((H - 2 * margin) / pitch) + 1);
    const xStart = -((nCols - 1) * pitch) / 2;
    const yStart = -((nRows - 1) * pitch) / 2;
    for (let c = 0; c < nCols; c++) {
      for (let r = 0; r < nRows; r++) {
        cutouts.push(
          holeTemplate.translate([xStart + c * pitch, yStart + r * pitch]),
        );
      }
    }
  } else {
    // Standard IKEA SKADIS stadium slot: 5mm wide x 15mm tall
    const slotR = 2.5;
    const slotHalfStraight = 5; // center-to-center = 10mm, total height = 15mm
    const slotTemplate = CrossSection.hull([
      CrossSection.circle(slotR, 24).translate([0, -slotHalfStraight]),
      CrossSection.circle(slotR, 24).translate([0, slotHalfStraight]),
    ]);

    // Standard IKEA SKADIS staggered grid: 40mm pitch in-row, 20mm vertical step with +20mm X offset on odd rows
    const marginX = 18;
    const marginY = 20;
    const nRows = Math.max(1, Math.floor((H - 2 * marginY) / 20) + 1);
    const yStart = -((nRows - 1) * 20) / 2;

    for (let r = 0; r < nRows; r++) {
      const ry = yStart + r * 20;
      const shifted = r % 2 === 1;
      const maxAbsX = W / 2 - marginX;
      if (shifted) {
        for (let x = 20; x <= maxAbsX + 0.01; x += 40) {
          cutouts.push(slotTemplate.translate([x, ry]));
          cutouts.push(slotTemplate.translate([-x, ry]));
        }
      } else {
        if (maxAbsX >= 0) {
          cutouts.push(slotTemplate.translate([0, ry]));
        }
        for (let x = 40; x <= maxAbsX + 0.01; x += 40) {
          cutouts.push(slotTemplate.translate([x, ry]));
          cutouts.push(slotTemplate.translate([-x, ry]));
        }
      }
    }
  }

  // Optional 4 corner mounting holes (4.5mm diameter for M4 / drywall screws, inset 9mm from edges)
  if (mountHoles) {
    const holeTemplate = CrossSection.circle(2.25, 24);
    const hx = W / 2 - 9;
    const hy = H / 2 - 9;
    for (const sx of [-1, 1]) {
      for (const sy of [-1, 1]) {
        cutouts.push(holeTemplate.translate([sx * hx, sy * hy]));
      }
    }
  }

  if (cutouts.length > 0) {
    plateCS = plateCS.subtract(CrossSection.union(cutouts));
  }

  return plateCS.extrude(T);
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
        params.clipTolerance,
        params.mountType,
        params.boardStandard,
      );
    case "cylinder":
      return cylinderHolder(
        params.height,
        params.width,
        params.wall,
        params.bottom,
        params.openBottom,
        params.clipTolerance,
        params.mountType,
        params.boardStandard,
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
        params.clipTolerance,
        params.mountType,
        params.boardStandard,
      );
    case "bracket":
      return shelfBracket(
        params.height,
        params.width,
        params.depth,
        params.wall,
        params.bottom,
        params.lipHeight,
        params.cornerStyle,
        params.clipTolerance,
        params.mountType,
        params.boardStandard,
      );
    case "hook":
      return pegHook(
        params.height,
        Math.max(6, params.width - 2 * params.wall),
        Math.max(10, params.depth - 2 * params.wall),
        params.wall,
        params.bottom,
        params.lipHeight,
        params.hookStyle,
        params.clipTolerance,
        params.mountType,
        params.boardStandard,
      );
    case "rack":
      return toolRack(
        params.height,
        params.width,
        params.depth,
        params.wall,
        params.holeCount,
        params.holeDiameter,
        params.clipTolerance,
        params.mountType,
        params.boardStandard,
      );
    case "board":
      return skadisBoard(
        params.width,
        params.depth,
        params.radius,
        params.boardMountHoles,
        params.boardStandard,
      );
  }
}
