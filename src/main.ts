import "./style.css";

import * as THREE from "three";
import { Renderer } from "./rendering/renderer";

import {
  CLIP_HEIGHT,
  SKADIS_GRID_PITCH,
  SQUARE10_GRID_PITCH,
  buildModel,
  type BoardStandard,
  type CornerStyle,
  type HookStyle,
  type ModelParams,
  type MountType,
  type ShapeType,
} from "./model/manifold";
import { mesh2geometry } from "./model/export";
import { TMFLoader } from "./model/load";
import { Animate, immediate } from "./animate";

import {
  optionGroup,
  rangeControl,
  shapeSelector,
  stepper,
  toggleControl,
  viewBar,
  type ViewPreset,
} from "./controls";
import { STRINGS, type Lang } from "./i18n";

/// REACTIVE STATE (updates .latest BEFORE notifying listeners)

class State<T> {
  public latest: T;
  private listeners: Array<(val: T) => void> = [];

  constructor(initial: T) {
    this.latest = initial;
  }

  addListener(fn: (val: T) => void): void {
    this.listeners.push(fn);
    fn(this.latest);
  }

  send(next: T): void {
    if (Object.is(this.latest, next)) {
      return;
    }
    this.latest = next;
    for (const fn of this.listeners) {
      fn(next);
    }
  }

  update(updater: (prev: T) => T): void {
    this.send(updater(this.latest));
  }

  map<U>(mapper: (val: T) => U): State<U> {
    const derived = new State<U>(mapper(this.latest));
    this.addListener((val) => {
      derived.send(mapper(val));
    });
    return derived;
  }

  static watch(
    states: ReadonlyArray<{ addListener: (fn: () => void) => void }>,
    fn: () => void,
  ): void {
    let initialized = false;
    for (const s of states) {
      s.addListener(() => {
        if (initialized) fn();
      });
    }
    initialized = true;
    fn();
  }
}

/// CONSTANTS

// Align axes with 3D printer
THREE.Object3D.DEFAULT_UP = new THREE.Vector3(0, 0, 1);

const ANIMATED_DIMS = [
  "height",
  "width",
  "depth",
  "radius",
  "wall",
  "bottom",
  "slotPercent",
  "lipHeight",
  "holeDiameter",
] as const;

const TOP_CAMERA_Z = 230;
const BOTTOM_CAMERA_Z = -230;

const START_RADIUS = 6;
const START_WALL = 2;
const MIN_CYLINDER_WALL = 1;
const MAX_CYLINDER_WALL = 15;
const START_BOTTOM = 3;

const START_LEVELS = 2;
const MIN_LEVELS = 1;
const MAX_LEVELS = 5;
const START_HEIGHT =
  START_LEVELS * CLIP_HEIGHT + (START_LEVELS - 1) * (40 - CLIP_HEIGHT);
const MIN_CYLINDER_HEIGHT = CLIP_HEIGHT;
const MAX_CYLINDER_HEIGHT = 200;

const START_INNER_WIDTH = 76;
const MIN_INNER_WIDTH = 12;
const MIN_CYLINDER_INNER_DIA = 6;
const MAX_INNER_WIDTH = 300;

const START_INNER_DEPTH = 56;
const MIN_INNER_DEPTH = 12;
const MAX_INNER_DEPTH = 200;

const START_DIVIDERS = 0;
const MIN_DIVIDERS = 0;
const MAX_DIVIDERS = 4;

const START_SLOT_PERCENT = 60;
const MIN_SLOT_PERCENT = 25;
const MAX_SLOT_PERCENT = 100;

const START_LIP_HEIGHT = 14;
const MIN_LIP_HEIGHT = 4;
const MAX_LIP_HEIGHT = 45;

const START_HOLE_COUNT = 4;
const MIN_HOLE_COUNT = 1;
const MAX_HOLE_COUNT = 8;

const START_HOLE_DIAMETER = 12;
const MIN_HOLE_DIAMETER = 6;
const MAX_HOLE_DIAMETER = 35;

const START_CLIP_TOLERANCE = 0;
const MIN_CLIP_TOLERANCE = -0.2;
const MAX_CLIP_TOLERANCE = 0.2;

const START_BOARD_WIDTH = 160;
const START_BOARD_HEIGHT = 160;
const MIN_BOARD_SIZE = 60;
const MAX_BOARD_SIZE = 300;

/// STATE

const urlParams = new URLSearchParams(window.location.search);
const initialLang: Lang =
  urlParams.get("lang") === "en"
    ? "en"
    : urlParams.get("lang") === "zh"
      ? "zh"
      : "zh";

const VALID_SHAPES: ReadonlyArray<ShapeType> = [
  "box",
  "cylinder",
  "cradle",
  "bracket",
  "hook",
  "rack",
  "board",
];
const VALID_CORNERS: ReadonlyArray<CornerStyle> = [
  "square",
  "rounded",
  "chamfered",
];
const VALID_HOOKS: ReadonlyArray<HookStyle> = [
  "j-hook",
  "angled",
  "double",
  "l-hook",
];
const VALID_MOUNTS: ReadonlyArray<MountType> = ["clip", "hook"];
const VALID_BOARDS: ReadonlyArray<BoardStandard> = ["skadis", "square10"];

function readNum(
  key: string,
  fallback: number,
  min: number,
  max: number,
  isFloat: boolean = false,
): number {
  const raw = urlParams.get(key);
  if (raw === null) return fallback;
  const v = isFloat ? parseFloat(raw) : parseInt(raw, 10);
  return Number.isNaN(v) ? fallback : Math.max(min, Math.min(max, v));
}

const initialShape = (
  VALID_SHAPES.includes(urlParams.get("shape") as ShapeType)
    ? urlParams.get("shape")
    : "box"
) as ShapeType;
const initialCorner = (
  VALID_CORNERS.includes(urlParams.get("cs") as CornerStyle)
    ? urlParams.get("cs")
    : "square"
) as CornerStyle;
const initialHook = (
  VALID_HOOKS.includes(urlParams.get("hs") as HookStyle)
    ? urlParams.get("hs")
    : "j-hook"
) as HookStyle;
const initialMount = (
  VALID_MOUNTS.includes(urlParams.get("mt") as MountType)
    ? urlParams.get("mt")
    : "clip"
) as MountType;
const initialBoard = (
  VALID_BOARDS.includes(urlParams.get("bd") as BoardStandard)
    ? urlParams.get("bd")
    : "skadis"
) as BoardStandard;

const lang = new State<Lang>(initialLang);
const shape = new State<ShapeType>(initialShape);
const boardStandard = new State<BoardStandard>(initialBoard);
const mountType = new State<MountType>(initialMount);
const levels = new State(readNum("lv", START_LEVELS, MIN_LEVELS, MAX_LEVELS));
const cylinderHeight = new State(
  readNum("h", START_HEIGHT, MIN_CYLINDER_HEIGHT, MAX_CYLINDER_HEIGHT),
);
const cylinderWall = new State(
  readNum("wall", START_WALL, MIN_CYLINDER_WALL, MAX_CYLINDER_WALL, true),
);
const innerWidth = new State(
  readNum("w", START_INNER_WIDTH, MIN_CYLINDER_INNER_DIA, MAX_INNER_WIDTH),
);
const innerDepth = new State(
  readNum("d", START_INNER_DEPTH, MIN_INNER_DEPTH, MAX_INNER_DEPTH),
);
const openBottom = new State(urlParams.get("ob") === "1");
const dividers = new State(
  readNum("div", START_DIVIDERS, MIN_DIVIDERS, MAX_DIVIDERS),
);
const cornerStyle = new State<CornerStyle>(initialCorner);
const hookStyle = new State<HookStyle>(initialHook);
const holeCount = new State(
  readNum("hc", START_HOLE_COUNT, MIN_HOLE_COUNT, MAX_HOLE_COUNT),
);
const clipTolerance = new State(
  readNum(
    "tol",
    START_CLIP_TOLERANCE,
    MIN_CLIP_TOLERANCE,
    MAX_CLIP_TOLERANCE,
    true,
  ),
);
const boardWidth = new State(
  readNum("bw", START_BOARD_WIDTH, MIN_BOARD_SIZE, MAX_BOARD_SIZE),
);
const boardHeight = new State(
  readNum("bh", START_BOARD_HEIGHT, MIN_BOARD_SIZE, MAX_BOARD_SIZE),
);
const boardMountHoles = new State(urlParams.get("bmh") !== "0");

const modelDimensions = {
  height: new State(START_HEIGHT),
  width: new State(START_INNER_WIDTH + 2 * START_WALL),
  depth: new State(START_INNER_DEPTH + 2 * START_WALL),
  radius: new State(START_RADIUS),
  wall: new State(START_WALL),
  bottom: new State(START_BOTTOM),
  slotPercent: new State(
    readNum("slot", START_SLOT_PERCENT, MIN_SLOT_PERCENT, MAX_SLOT_PERCENT),
  ),
  lipHeight: new State(
    readNum("lip", START_LIP_HEIGHT, MIN_LIP_HEIGHT, MAX_LIP_HEIGHT),
  ),
  holeDiameter: new State(
    readNum("hd", START_HOLE_DIAMETER, MIN_HOLE_DIAMETER, MAX_HOLE_DIAMETER),
  ),
};

// Sync height, wall, bottom, outer width, and outer depth from primary user states
State.watch([shape, levels, cylinderHeight, boardStandard], () => {
  if (shape.latest === "cylinder") {
    modelDimensions.height.send(cylinderHeight.latest);
  } else {
    const lv = levels.latest;
    const pitch =
      boardStandard.latest === "square10"
        ? SQUARE10_GRID_PITCH
        : SKADIS_GRID_PITCH;
    modelDimensions.height.send(
      lv * CLIP_HEIGHT + (lv - 1) * (pitch - CLIP_HEIGHT),
    );
  }
});

State.watch([shape, cylinderWall], () => {
  if (shape.latest === "cylinder") {
    modelDimensions.wall.send(cylinderWall.latest);
    modelDimensions.bottom.send(
      Math.max(START_BOTTOM, Math.min(cylinderWall.latest, 8)),
    );
  } else {
    modelDimensions.wall.send(START_WALL);
    modelDimensions.bottom.send(START_BOTTOM);
  }
});

State.watch([shape, innerWidth, boardWidth, modelDimensions.wall], () => {
  if (shape.latest === "board") {
    modelDimensions.width.send(boardWidth.latest);
  } else {
    modelDimensions.width.send(
      innerWidth.latest + 2 * modelDimensions.wall.latest,
    );
  }
});

State.watch([shape, innerDepth, boardHeight, modelDimensions.wall], () => {
  if (shape.latest === "board") {
    modelDimensions.depth.send(boardHeight.latest);
  } else {
    modelDimensions.depth.send(
      innerDepth.latest + 2 * modelDimensions.wall.latest,
    );
  }
});

// Rack constraint helpers (match manifold.ts toolRack math)
function rackMinInnerWidth(count: number, dia: number): number {
  return count * dia + (count - 1) * 4 + 14 - 2 * modelDimensions.wall.latest;
}

function rackMinInnerDepth(dia: number): number {
  return dia + 10;
}

let reconcilingRack = false;
function reconcileRackFromHoles(): void {
  if (shape.latest !== "rack" || reconcilingRack) return;
  reconcilingRack = true;
  try {
    const count = holeCount.latest;
    const maxOuterW = MAX_INNER_WIDTH + 2 * modelDimensions.wall.latest;
    const maxAllowedDia = Math.min(
      MAX_HOLE_DIAMETER,
      Math.floor((maxOuterW - 14 - (count - 1) * 4) / count),
    );
    if (modelDimensions.holeDiameter.latest > maxAllowedDia) {
      modelDimensions.holeDiameter.send(
        Math.max(MIN_HOLE_DIAMETER, maxAllowedDia),
      );
    }
    const dia = modelDimensions.holeDiameter.latest;
    const reqInnerW = rackMinInnerWidth(count, dia);
    const reqInnerD = rackMinInnerDepth(dia);
    if (innerWidth.latest < reqInnerW) {
      innerWidth.send(Math.min(MAX_INNER_WIDTH, reqInnerW));
    }
    if (innerDepth.latest < reqInnerD) {
      innerDepth.send(Math.min(MAX_INNER_DEPTH, reqInnerD));
    }
  } finally {
    reconcilingRack = false;
  }
}

function reconcileRackFromSize(): void {
  if (shape.latest !== "rack" || reconcilingRack) return;
  reconcilingRack = true;
  try {
    const count = holeCount.latest;
    const absMinW = rackMinInnerWidth(count, MIN_HOLE_DIAMETER);
    const absMinD = rackMinInnerDepth(MIN_HOLE_DIAMETER);
    if (innerWidth.latest < absMinW) {
      innerWidth.send(absMinW);
    }
    if (innerDepth.latest < absMinD) {
      innerDepth.send(absMinD);
    }
    const outerW = innerWidth.latest + 2 * modelDimensions.wall.latest;
    const maxDiaW = Math.floor((outerW - 14 - (count - 1) * 4) / count);
    const maxDiaD = Math.floor(innerDepth.latest - 10);
    const maxFitDia = Math.max(MIN_HOLE_DIAMETER, Math.min(maxDiaW, maxDiaD));
    if (modelDimensions.holeDiameter.latest > maxFitDia) {
      modelDimensions.holeDiameter.send(maxFitDia);
    }
  } finally {
    reconcilingRack = false;
  }
}

// Current state of part positioning
type PartPositionStatic = Extract<PartPosition, { tag: "static" }>;
type PartPosition =
  | {
      tag: "static";
      position: -1 | 0 | 1;
    }
  | {
      tag: "will-move";
      startRot: number;
      startPos: [number, number];
      clock: THREE.Clock;
      lastStatic: Extract<PartPosition, { tag: "static" }>;
    }
  | {
      tag: "moving";
      startRot: number;
      startPos: [number, number];
      lastStatic: Extract<PartPosition, { tag: "static" }>;
      clock: THREE.Clock;
      x: number;
    };
const partPositioning = new State<PartPosition>({ tag: "static", position: 0 });
const targetCameraZ = new State<number>(TOP_CAMERA_Z);

/// MODEL

const tmfLoader = new TMFLoader();
let modelLoadSeq = 0;

async function reloadModel(params: ModelParams, seq: number): Promise<boolean> {
  const model = await buildModel(params);
  if (seq !== modelLoadSeq) {
    return false;
  }
  const geometry = mesh2geometry(model);
  geometry.computeVertexNormals();
  mesh.geometry.dispose();
  mesh.geometry = geometry;
  mesh.clear();
  return true;
}

function currentTargetParams(): ModelParams {
  return {
    shape: shape.latest,
    height: modelDimensions.height.latest,
    width: modelDimensions.width.latest,
    depth: modelDimensions.depth.latest,
    radius: modelDimensions.radius.latest,
    wall: modelDimensions.wall.latest,
    bottom: modelDimensions.bottom.latest,
    openBottom: openBottom.latest,
    dividers: dividers.latest,
    slotPercent: modelDimensions.slotPercent.latest,
    lipHeight: modelDimensions.lipHeight.latest,
    cornerStyle: cornerStyle.latest,
    hookStyle: hookStyle.latest,
    holeCount: holeCount.latest,
    holeDiameter: modelDimensions.holeDiameter.latest,
    clipTolerance: clipTolerance.latest,
    mountType: mountType.latest,
    boardStandard: boardStandard.latest,
    boardMountHoles: boardMountHoles.latest,
  };
}

function scheduleTmfUpdate() {
  const p = currentTargetParams();
  const boardTag = p.boardStandard === "square10" ? "-sq10" : "";
  const mountSuffix =
    p.shape !== "board" && p.mountType === "hook" ? "-hang" : "";
  let baseName: string;
  if (p.shape === "board") {
    const thickTag = p.boardStandard === "square10" ? "1.5mm" : "5mm";
    baseName = `skapa-board${boardTag}-${Math.round(p.width)}x${Math.round(p.depth)}-${thickTag}`;
  } else if (p.shape === "cylinder") {
    baseName = `skapa-cylinder${boardTag}-id${Math.round(innerWidth.latest)}-w${p.wall}-h${Math.round(p.height)}${mountSuffix}`;
  } else if (p.shape === "bracket") {
    baseName = `skapa-bracket${boardTag}-${p.cornerStyle}-${Math.round(p.width)}-${Math.round(p.depth)}-${Math.round(p.height)}${mountSuffix}`;
  } else if (p.shape === "hook") {
    baseName = `skapa-hook${boardTag}-${p.hookStyle}-${Math.round(innerWidth.latest)}-${Math.round(p.depth)}-${Math.round(p.height)}${mountSuffix}`;
  } else {
    baseName = `skapa-${p.shape}${boardTag}-${Math.round(p.width)}-${Math.round(p.depth)}-${Math.round(p.height)}${mountSuffix}`;
  }
  tmfLoader.load(buildModel(p), baseName);
}

State.watch(
  [
    shape,
    boardStandard,
    mountType,
    modelDimensions.height,
    modelDimensions.width,
    modelDimensions.depth,
    modelDimensions.radius,
    modelDimensions.wall,
    modelDimensions.bottom,
    openBottom,
    dividers,
    modelDimensions.slotPercent,
    modelDimensions.lipHeight,
    cornerStyle,
    hookStyle,
    holeCount,
    modelDimensions.holeDiameter,
    clipTolerance,
    boardMountHoles,
  ],
  scheduleTmfUpdate,
);

/// RENDER

let centerCameraNeeded = true;

const mesh: THREE.Mesh = new THREE.Mesh(
  new THREE.BoxGeometry(
    modelDimensions.width.latest,
    modelDimensions.height.latest,
    modelDimensions.depth.latest,
  ),
  new THREE.Material(),
);

async function centerCamera() {
  const mat = new THREE.Matrix4();
  mat.makeRotationAxis(new THREE.Vector3(0, 0, 1), MESH_ROTATION_DELTA);
  renderer.centerCameraAround(mesh, mat);
}

const MESH_ROTATION_DELTA = 0.1;
mesh.rotation.z = MESH_ROTATION_DELTA;

const canvas = document.querySelector("canvas") as HTMLCanvasElement;
const renderer = new Renderer(canvas, mesh);

let reloadModelNeeded = true;

const rotation = new Animate(0);
const cameraZ = new Animate(TOP_CAMERA_Z);

const bound = (v: number, [lo, hi]: [number, number]): number =>
  ((v - lo) % (hi - lo)) + lo;

partPositioning.addListener((val) => {
  if (val.tag === "static") {
    rotation.startAnimationTo(val.position);
  } else if (val.tag === "moving") {
    const dwdx = 2 / renderer.canvasWidth;
    const v = (val.x - val.startPos[0]) * dwdx - val.startRot;
    rotation.startAnimationTo(bound(v, [-1, 1]), immediate);
  } else {
    val.tag satisfies "will-move";
  }
});

targetCameraZ.addListener((z) => {
  cameraZ.startAnimationTo(z);
});

/// ANIMATIONS

const animations = {
  height: new Animate(modelDimensions.height.latest),
  width: new Animate(modelDimensions.width.latest),
  depth: new Animate(modelDimensions.depth.latest),
  radius: new Animate(modelDimensions.radius.latest),
  wall: new Animate(modelDimensions.wall.latest),
  bottom: new Animate(modelDimensions.bottom.latest),
  slotPercent: new Animate(modelDimensions.slotPercent.latest),
  lipHeight: new Animate(modelDimensions.lipHeight.latest),
  holeDiameter: new Animate(modelDimensions.holeDiameter.latest),
};

ANIMATED_DIMS.forEach((dim) =>
  modelDimensions[dim].addListener((val) => {
    animations[dim].startAnimationTo(val);
  }),
);

// Discrete parameter changes trigger immediate model reload
[
  shape,
  boardStandard,
  mountType,
  openBottom,
  dividers,
  cornerStyle,
  hookStyle,
  holeCount,
  clipTolerance,
  boardMountHoles,
].forEach((d) =>
  d.addListener(() => {
    reloadModelNeeded = true;
  }),
);

/// DOM

const link3mf = document.querySelector("#download-3mf") as HTMLAnchorElement;
const linkStl = document.querySelector("#download-stl") as HTMLAnchorElement;
const shareBtn = document.querySelector("#share-link") as HTMLButtonElement;
const langBtn = document.querySelector("#lang-toggle") as HTMLButtonElement;
const partSection = document.querySelector("#part") as HTMLDivElement;
const controls = document.querySelector("#controls") as HTMLDivElement;

// View angle bar below 3D canvas
const viewCtrl = viewBar("back", (preset: ViewPreset) => {
  if (preset === "front") {
    targetCameraZ.send(TOP_CAMERA_Z);
    partPositioning.send({ tag: "static", position: 1 });
  } else if (preset === "back") {
    targetCameraZ.send(TOP_CAMERA_Z);
    partPositioning.send({ tag: "static", position: 0 });
  } else {
    targetCameraZ.send(BOTTOM_CAMERA_Z);
  }
});
partSection.append(viewCtrl.wrapper);

State.watch([partPositioning, targetCameraZ], () => {
  if (targetCameraZ.latest < 0) {
    viewCtrl.setActive("bottom");
    return;
  }
  const pos = partPositioning.latest;
  if (pos.tag === "static") {
    viewCtrl.setActive(pos.position === 0 ? "back" : "front");
  } else {
    viewCtrl.setActive(null);
  }
});

// 1. Shape selector
const shapeCtrl = shapeSelector(shape.latest, (next) => {
  shape.send(next);

  // Auto-orient camera so key features of the selected shape face the user
  if (
    next === "cradle" ||
    next === "bracket" ||
    next === "hook" ||
    next === "rack"
  ) {
    targetCameraZ.send(TOP_CAMERA_Z);
    partPositioning.send({ tag: "static", position: 1 });
  } else if (next === "cylinder") {
    targetCameraZ.send(TOP_CAMERA_Z);
    partPositioning.send({ tag: "static", position: 0 });
  } else if (next === "board") {
    targetCameraZ.send(TOP_CAMERA_Z);
  } else if (targetCameraZ.latest < 0 && !openBottom.latest) {
    targetCameraZ.send(TOP_CAMERA_Z);
  }

  // Apply sensible default proportions when switching into specialized shapes
  if (next === "bracket") {
    if (innerWidth.latest < 36) innerWidth.send(76);
    if (innerDepth.latest < 24 || innerDepth.latest > 80) innerDepth.send(46);
  } else if (next === "hook") {
    if (hookStyle.latest === "double") {
      if (innerWidth.latest < 14 || innerWidth.latest > 80) innerWidth.send(28);
    } else {
      if (innerWidth.latest > 30) innerWidth.send(10);
    }
    if (innerDepth.latest > 60) innerDepth.send(36);
  } else if (next === "cylinder") {
    if (innerWidth.latest < 6 || innerWidth.latest > 120) {
      innerWidth.send(52);
    }
  } else if (next === "rack") {
    if (innerWidth.latest < 66) innerWidth.send(96);
    if (innerDepth.latest > 46) innerDepth.send(30);
    reconcileRackFromHoles();
  } else {
    if (innerWidth.latest < 36) innerWidth.send(76);
    if (innerDepth.latest < 26) innerDepth.send(56);
  }
});
controls.append(shapeCtrl.wrapper);

// 1a. Collapsible Board & Mount configuration (洞洞板规格 + 固定方式 + 配合公差)
const mountConfigDetails = document.createElement("details");
mountConfigDetails.className = "mount-config-section";

const mountConfigSummary = document.createElement("summary");
mountConfigSummary.className = "mount-config-summary";

const mountConfigTitle = document.createElement("span");
mountConfigTitle.className = "mount-config-title";
mountConfigTitle.textContent = STRINGS[lang.latest].labels.advanced;

const mountConfigBadge = document.createElement("span");
mountConfigBadge.className = "mount-config-badge";

mountConfigSummary.append(mountConfigTitle, mountConfigBadge);
mountConfigDetails.append(mountConfigSummary);

const mountConfigBody = document.createElement("div");
mountConfigBody.className = "mount-config-body";
mountConfigDetails.append(mountConfigBody);

// Pegboard standard selector (宜家 SKÅDIS 5mm / 方孔 10×10 1.5mm)
const boardStandardCtrl = optionGroup<BoardStandard>(
  "洞洞板",
  [
    { id: "skadis", label: "宜家 SKÅDIS (5mm)" },
    { id: "square10", label: "方孔 10×10 (1.5mm)" },
  ],
  boardStandard.latest,
  (next) => {
    boardStandard.send(next);
    if (shape.latest !== "board") {
      targetCameraZ.send(TOP_CAMERA_Z);
      partPositioning.send({ tag: "static", position: 0 });
    }
  },
);
mountConfigBody.append(boardStandardCtrl.wrapper);
boardStandard.addListener((val) => boardStandardCtrl.setActive(val));

// Mount type selector (卡扣式 / 挂扣式)
const mountTypeCtrl = optionGroup<MountType>(
  "固定方式",
  [
    { id: "clip", label: "卡扣式" },
    { id: "hook", label: "挂扣式" },
  ],
  mountType.latest,
  (next) => {
    mountType.send(next);
    targetCameraZ.send(TOP_CAMERA_Z);
    partPositioning.send({ tag: "static", position: 0 });
  },
);
mountConfigBody.append(mountTypeCtrl.wrapper);
mountType.addListener((val) => mountTypeCtrl.setActive(val));

// Clip / mount fit tolerance slider
const clipTolCtrl = rangeControl("clip-tol", {
  name: STRINGS[lang.latest].labels.clipTolerance,
  min: String(MIN_CLIP_TOLERANCE),
  max: String(MAX_CLIP_TOLERANCE),
  sliderMin: String(MIN_CLIP_TOLERANCE),
  sliderMax: String(MAX_CLIP_TOLERANCE),
  step: "0.05",
});
mountConfigBody.append(clipTolCtrl.wrapper);

const advHint = document.createElement("p");
advHint.className = "advanced-hint";
advHint.textContent = STRINGS[lang.latest].labels.clipToleranceHint;
mountConfigBody.append(advHint);

controls.append(mountConfigDetails);

function updateMountConfigBadge() {
  const t = STRINGS[lang.latest];
  const parts: string[] = [t.boardsShort[boardStandard.latest]];
  if (shape.latest !== "board") {
    parts.push(t.mounts[mountType.latest]);
    if (clipTolerance.latest !== 0) {
      const sign = clipTolerance.latest > 0 ? "+" : "";
      parts.push(`${sign}${clipTolerance.latest.toFixed(2)}mm`);
    }
  }
  mountConfigBadge.textContent = parts.join(" · ");
}

State.watch(
  [lang, shape, boardStandard, mountType, clipTolerance],
  updateMountConfigBadge,
);

// 1b. Bracket corner style selector (直角 / 圆角 / 倒角)
const cornerStyleCtrl = optionGroup<CornerStyle>(
  "边角",
  [
    { id: "square", label: "直角" },
    { id: "rounded", label: "圆角" },
    { id: "chamfered", label: "倒角" },
  ],
  cornerStyle.latest,
  (next) => {
    cornerStyle.send(next);
  },
);
controls.append(cornerStyleCtrl.wrapper);
cornerStyle.addListener((val) => cornerStyleCtrl.setActive(val));

// 1c. Hook style selector (J型圆弧 / 斜向挂钩 / 双爪挂钩 / 直臂L钩)
const hookStyleCtrl = optionGroup<HookStyle>(
  "款式",
  [
    { id: "j-hook", label: "J型圆弧" },
    { id: "angled", label: "斜向挂钩" },
    { id: "double", label: "双爪挂钩" },
    { id: "l-hook", label: "直臂L钩" },
  ],
  hookStyle.latest,
  (next) => {
    hookStyle.send(next);
    if (shape.latest === "hook") {
      if (next === "double") {
        if (innerWidth.latest < 16) innerWidth.send(28);
      } else {
        if (innerWidth.latest > 26) innerWidth.send(10);
      }
      syncShapeUI("hook");
    }
  },
);
controls.append(hookStyleCtrl.wrapper);
hookStyle.addListener((val) => hookStyleCtrl.setActive(val));

// 2a. Levels stepper (for non-cylinder shapes)
const levelsCtrl = stepper("levels", {
  label: "层数",
  min: String(MIN_LEVELS),
  max: String(MAX_LEVELS),
});
controls.append(levelsCtrl.wrapper);

// 2b. Continuous Height slider (for cylinder)
const cylHeightCtrl = rangeControl("cyl-height", {
  name: "高度",
  min: String(MIN_CYLINDER_HEIGHT),
  max: String(MAX_CYLINDER_HEIGHT),
  sliderMin: String(MIN_CYLINDER_HEIGHT),
  sliderMax: String(MAX_CYLINDER_HEIGHT),
});
controls.append(cylHeightCtrl.wrapper);

// 3. Width / Inner Diameter slider
const widthCtrl = rangeControl("width", {
  name: "内宽",
  min: String(MIN_INNER_WIDTH),
  max: String(MAX_INNER_WIDTH),
  sliderMin: String(MIN_INNER_WIDTH),
  sliderMax: "200",
});
controls.append(widthCtrl.wrapper);

// 3b. Cylinder Wall Thickness slider (0.5mm step)
const cylWallCtrl = rangeControl("cyl-wall", {
  name: "壁厚",
  min: String(MIN_CYLINDER_WALL),
  max: String(MAX_CYLINDER_WALL),
  sliderMin: String(MIN_CYLINDER_WALL),
  sliderMax: String(MAX_CYLINDER_WALL),
  step: "0.5",
});
controls.append(cylWallCtrl.wrapper);

// 4. Depth / Reach slider
const depthCtrl = rangeControl("depth", {
  name: "内深",
  min: String(MIN_INNER_DEPTH),
  max: String(MAX_INNER_DEPTH),
  sliderMin: String(MIN_INNER_DEPTH),
  sliderMax: "140",
});
controls.append(depthCtrl.wrapper);

// 5. Box: Dividers stepper
const dividersCtrl = stepper("dividers", {
  label: "分隔数",
  min: String(MIN_DIVIDERS),
  max: String(MAX_DIVIDERS),
});
controls.append(dividersCtrl.wrapper);

// 6. Cradle: Front slot width %
const slotCtrl = rangeControl("slot", {
  name: "前开口",
  min: String(MIN_SLOT_PERCENT),
  max: String(MAX_SLOT_PERCENT),
  sliderMin: String(MIN_SLOT_PERCENT),
  sliderMax: String(MAX_SLOT_PERCENT),
  unit: "%",
});
controls.append(slotCtrl.wrapper);

// 7. Hook: Front lip height
const lipCtrl = rangeControl("lip", {
  name: "前挡高",
  min: String(MIN_LIP_HEIGHT),
  max: String(MAX_LIP_HEIGHT),
  sliderMin: String(MIN_LIP_HEIGHT),
  sliderMax: String(MAX_LIP_HEIGHT),
});
controls.append(lipCtrl.wrapper);

// 8. Rack: Hole count stepper & hole diameter slider
const holeCountCtrl = stepper("hole-count", {
  label: "孔数",
  min: String(MIN_HOLE_COUNT),
  max: String(MAX_HOLE_COUNT),
});
controls.append(holeCountCtrl.wrapper);

const holeDiaCtrl = rangeControl("hole-dia", {
  name: "孔径",
  min: String(MIN_HOLE_DIAMETER),
  max: String(MAX_HOLE_DIAMETER),
  sliderMin: String(MIN_HOLE_DIAMETER),
  sliderMax: String(MAX_HOLE_DIAMETER),
});
controls.append(holeDiaCtrl.wrapper);

// 9. Box / Cylinder / Cradle: Open bottom toggle
const openBottomCtrl = toggleControl("open-bottom", {
  label: "底部通孔",
  checked: openBottom.latest,
});
controls.append(openBottomCtrl.wrapper);

// 9b. Pegboard controls (Board Width, Board Height, Board Thickness, Corner Mount Holes)
const boardWidthCtrl = rangeControl("board-width", {
  name: STRINGS[lang.latest].labels.boardWidth,
  min: String(MIN_BOARD_SIZE),
  max: String(MAX_BOARD_SIZE),
  sliderMin: String(MIN_BOARD_SIZE),
  sliderMax: "250",
});
controls.append(boardWidthCtrl.wrapper);

const boardHeightCtrl = rangeControl("board-height", {
  name: STRINGS[lang.latest].labels.boardHeight,
  min: String(MIN_BOARD_SIZE),
  max: String(MAX_BOARD_SIZE),
  sliderMin: String(MIN_BOARD_SIZE),
  sliderMax: "250",
});
controls.append(boardHeightCtrl.wrapper);

const boardHolesCtrl = toggleControl("board-holes", {
  label: STRINGS[lang.latest].labels.boardMountHoles,
  checked: boardMountHoles.latest,
});
controls.append(boardHolesCtrl.wrapper);

function minInnerWidthForCurrentShape(): number {
  if (shape.latest === "cylinder") {
    return MIN_CYLINDER_INNER_DIA;
  }
  if (shape.latest === "hook") {
    return hookStyle.latest === "double" ? 10 : 6;
  }
  if (shape.latest === "rack") {
    return rackMinInnerWidth(holeCount.latest, MIN_HOLE_DIAMETER);
  }
  return MIN_INNER_WIDTH;
}

function maxInnerWidthForCurrentShape(): number {
  if (shape.latest === "hook") {
    return hookStyle.latest === "double" ? 100 : 36;
  }
  return MAX_INNER_WIDTH;
}

function updateWidthBoundsForShape() {
  const minInnerW = minInnerWidthForCurrentShape();
  const maxInnerW = maxInnerWidthForCurrentShape();
  const sliderMaxW =
    shape.latest === "hook" ? maxInnerW : Math.min(200, maxInnerW);
  const minInnerD =
    shape.latest === "rack" ? MIN_HOLE_DIAMETER + 10 : MIN_INNER_DEPTH;

  widthCtrl.range.min = String(minInnerW);
  widthCtrl.range.max = String(sliderMaxW);
  widthCtrl.input.min = String(minInnerW);
  widthCtrl.input.max = String(maxInnerW);
  depthCtrl.range.min = String(minInnerD);
  depthCtrl.input.min = String(minInnerD);

  if (innerWidth.latest < minInnerW) {
    innerWidth.send(minInnerW);
  } else if (innerWidth.latest > maxInnerW) {
    innerWidth.send(maxInnerW);
  }
  if (innerDepth.latest < minInnerD) {
    innerDepth.send(minInnerD);
  }

  widthCtrl.range.value = String(innerWidth.latest);
  depthCtrl.range.value = String(innerDepth.latest);
}

// Show/hide controls & adapt labels per shape
function syncShapeUI(s: ShapeType) {
  const t = STRINGS[lang.latest];
  shapeCtrl.setActive(s);

  const show = (el: HTMLElement, visible: boolean) => {
    el.classList.toggle("hidden", !visible);
  };

  if (s === "cylinder") {
    widthCtrl.label.textContent = t.labels.innerDiameter;
  } else if (s === "hook") {
    widthCtrl.label.textContent =
      hookStyle.latest === "double"
        ? t.labels.prongSpacing
        : t.labels.hookWidth;
  } else if (s === "bracket" || s === "rack") {
    widthCtrl.label.textContent = t.labels.width;
  } else {
    widthCtrl.label.textContent = t.labels.innerWidth;
  }

  if (s === "bracket" || s === "hook") {
    depthCtrl.label.textContent = t.labels.reach;
  } else if (s === "rack") {
    depthCtrl.label.textContent = t.labels.depth;
  } else {
    depthCtrl.label.textContent = t.labels.innerDepth;
  }

  show(mountTypeCtrl.wrapper, s !== "board");
  show(cornerStyleCtrl.wrapper, s === "bracket");
  show(hookStyleCtrl.wrapper, s === "hook");
  show(levelsCtrl.wrapper, s !== "cylinder" && s !== "board");
  show(cylHeightCtrl.wrapper, s === "cylinder");
  show(widthCtrl.wrapper, s !== "board");
  show(cylWallCtrl.wrapper, s === "cylinder");
  show(depthCtrl.wrapper, s !== "cylinder" && s !== "board");
  show(dividersCtrl.wrapper, s === "box");
  show(slotCtrl.wrapper, s === "cradle");
  show(
    lipCtrl.wrapper,
    s === "bracket" || (s === "hook" && hookStyle.latest !== "angled"),
  );
  show(holeCountCtrl.wrapper, s === "rack");
  show(holeDiaCtrl.wrapper, s === "rack");
  show(
    openBottomCtrl.wrapper,
    s === "box" || s === "cylinder" || s === "cradle",
  );
  show(boardWidthCtrl.wrapper, s === "board");
  show(boardHeightCtrl.wrapper, s === "board");
  show(boardHolesCtrl.wrapper, s === "board");
  show(clipTolCtrl.wrapper, s !== "board");
  show(advHint, s !== "board");

  updateWidthBoundsForShape();
}

function applyLanguage(l: Lang) {
  const t = STRINGS[l];
  document.documentElement.lang = l === "zh" ? "zh-CN" : "en";
  document.title = t.pageTitle;
  langBtn.textContent = t.actions.langSwitch;

  shapeCtrl.setLabels(t.shapes);
  boardStandardCtrl.setLabels(t.labels.boardStandard, t.boards);
  mountTypeCtrl.setLabels(t.labels.mountType, t.mounts);
  cornerStyleCtrl.setLabels(t.labels.cornerStyle, t.corners);
  hookStyleCtrl.setLabels(t.labels.hookStyle, t.hooks);
  viewCtrl.setLabels(t.views);

  levelsCtrl.label.textContent = t.labels.levels;
  cylHeightCtrl.label.textContent = t.labels.height;
  cylWallCtrl.label.textContent = t.labels.wall;
  dividersCtrl.label.textContent = t.labels.dividers;
  slotCtrl.label.textContent = t.labels.slot;
  lipCtrl.label.textContent = t.labels.lip;
  holeCountCtrl.label.textContent = t.labels.holeCount;
  holeDiaCtrl.label.textContent = t.labels.holeDiameter;
  openBottomCtrl.label.textContent = t.labels.openBottom;
  boardWidthCtrl.label.textContent = t.labels.boardWidth;
  boardHeightCtrl.label.textContent = t.labels.boardHeight;
  boardHolesCtrl.label.textContent = t.labels.boardMountHoles;

  mountConfigTitle.textContent = t.labels.advanced;
  clipTolCtrl.label.textContent = t.labels.clipTolerance;
  advHint.textContent = t.labels.clipToleranceHint;
  updateMountConfigBadge();

  link3mf.textContent = t.actions.download3mf;
  linkStl.textContent = t.actions.downloadStl;
  shareBtn.textContent = t.actions.shareLink;

  const usageTitle = document.querySelector("#about-usage-title");
  const usageBody = document.querySelector("#about-usage-body");
  const implTitle = document.querySelector("#about-impl-title");
  const implBody = document.querySelector("#about-impl-body");
  const creditTitle = document.querySelector("#about-credit-title");
  const creditBody = document.querySelector("#about-credit-body");

  if (usageTitle) usageTitle.textContent = t.about.usageTitle;
  if (usageBody) usageBody.textContent = t.about.usageBody;
  if (implTitle) implTitle.textContent = t.about.implTitle;
  if (implBody) {
    implBody.innerHTML = `${t.about.implBodyPrefix} <a target="_blank" rel="noopener noreferrer" href="https://github.com/elalish/manifold">Manifold</a> ${t.about.implBodyMid} <a target="_blank" rel="noopener noreferrer" href="https://threejs.org/">Three.js</a> ${t.about.implBodyEnd} <a target="_blank" rel="noopener noreferrer" href="https://github.com/Nier1316/SKAPA_Enhance">Nier1316/SKAPA_Enhance</a>`;
  }
  if (creditTitle) creditTitle.textContent = t.about.creditTitle;
  if (creditBody) {
    creditBody.innerHTML = `${t.about.creditPrefix} <a target="_blank" rel="noopener noreferrer" href="https://nmattia.com">Nicolas Mattia</a> ${t.about.creditMid} <a target="_blank" rel="noopener noreferrer" href="https://github.com/nmattia/skapa">nmattia/skapa</a> ${t.about.creditEnd}`;
  }

  syncShapeUI(shape.latest);
}

langBtn.addEventListener("click", () => {
  lang.send(lang.latest === "zh" ? "en" : "zh");
});

lang.addListener(applyLanguage);
shape.addListener(syncShapeUI);

// Helper to bind a numeric State with both range and number inputs (supports integer & float steps)
function bindRangeAndNumber(
  ctrl: { range: HTMLInputElement; input: HTMLInputElement },
  state: State<number>,
  clampFn: (raw: number) => number,
  onUserChange?: () => void,
  allowFloat: boolean = false,
) {
  const parse = (s: string) => (allowFloat ? parseFloat(s) : parseInt(s, 10));

  state.addListener((val) => {
    ctrl.range.value = `${val}`;
    if (document.activeElement !== ctrl.input) {
      ctrl.input.value = `${val}`;
    }
  });

  ctrl.range.addEventListener("input", () => {
    const v = parse(ctrl.range.value);
    if (!Number.isNaN(v)) {
      state.send(clampFn(v));
      onUserChange?.();
      ctrl.input.value = `${state.latest}`;
    }
  });

  ctrl.input.addEventListener("input", () => {
    const v = parse(ctrl.input.value);
    if (!Number.isNaN(v)) {
      state.send(clampFn(v));
      onUserChange?.();
    }
  });

  const normalizeInput = () => {
    const v = parse(ctrl.input.value);
    if (!Number.isNaN(v)) {
      state.send(clampFn(v));
      onUserChange?.();
    }
    ctrl.input.value = `${state.latest}`;
  };
  ctrl.input.addEventListener("change", normalizeInput);
  ctrl.input.addEventListener("blur", normalizeInput);
}

// Helper to bind stepper controls (live updates while typing + +/- buttons)
function bindStepper(
  ctrl: {
    input: HTMLInputElement;
    plus: HTMLButtonElement;
    minus: HTMLButtonElement;
  },
  state: State<number>,
  min: number,
  max: number,
  onUserChange?: () => void,
) {
  state.addListener((n) => {
    if (document.activeElement !== ctrl.input) {
      ctrl.input.value = `${n}`;
    }
    ctrl.plus.disabled = max <= n;
    ctrl.minus.disabled = n <= min;
  });

  ctrl.input.addEventListener("input", () => {
    const n = parseInt(ctrl.input.value, 10);
    if (!Number.isNaN(n)) {
      state.send(Math.max(min, Math.min(n, max)));
      onUserChange?.();
    }
  });

  const normalize = () => {
    const n = parseInt(ctrl.input.value, 10);
    if (!Number.isNaN(n)) {
      state.send(Math.max(min, Math.min(n, max)));
      onUserChange?.();
    }
    ctrl.input.value = `${state.latest}`;
  };
  ctrl.input.addEventListener("change", normalize);
  ctrl.input.addEventListener("blur", normalize);

  ctrl.plus.addEventListener("click", () => {
    state.send(Math.min(max, state.latest + 1));
    ctrl.input.value = `${state.latest}`;
    onUserChange?.();
  });

  ctrl.minus.addEventListener("click", () => {
    state.send(Math.max(min, state.latest - 1));
    ctrl.input.value = `${state.latest}`;
    onUserChange?.();
  });
}

// Bind steppers
bindStepper(levelsCtrl, levels, MIN_LEVELS, MAX_LEVELS);
bindStepper(dividersCtrl, dividers, MIN_DIVIDERS, MAX_DIVIDERS, () => {
  if (targetCameraZ.latest < 0) {
    targetCameraZ.send(TOP_CAMERA_Z);
  }
});
bindStepper(holeCountCtrl, holeCount, MIN_HOLE_COUNT, MAX_HOLE_COUNT, () => {
  updateWidthBoundsForShape();
  reconcileRackFromHoles();
});

// Cylinder continuous height & wall thickness
bindRangeAndNumber(
  cylHeightCtrl,
  cylinderHeight,
  (v) =>
    Math.max(MIN_CYLINDER_HEIGHT, Math.min(Math.round(v), MAX_CYLINDER_HEIGHT)),
  () => {
    if (targetCameraZ.latest < 0) {
      targetCameraZ.send(TOP_CAMERA_Z);
    }
  },
);

bindRangeAndNumber(
  cylWallCtrl,
  cylinderWall,
  (v) => {
    const rounded = Math.round(v * 10) / 10;
    return Math.max(MIN_CYLINDER_WALL, Math.min(rounded, MAX_CYLINDER_WALL));
  },
  () => {
    // If viewing closed bottom, flip back to top view so wall thickness change is clearly visible
    if (targetCameraZ.latest < 0 && !openBottom.latest) {
      targetCameraZ.send(TOP_CAMERA_Z);
    }
  },
  true,
);

// Width / Inner Diameter
bindRangeAndNumber(
  widthCtrl,
  innerWidth,
  (v) =>
    Math.max(
      minInnerWidthForCurrentShape(),
      Math.min(v, maxInnerWidthForCurrentShape()),
    ),
  () => {
    reconcileRackFromSize();
    if (
      shape.latest === "cylinder" &&
      targetCameraZ.latest < 0 &&
      !openBottom.latest
    ) {
      targetCameraZ.send(TOP_CAMERA_Z);
    }
  },
);

// Depth / Reach
bindRangeAndNumber(
  depthCtrl,
  innerDepth,
  (v) => {
    const minD =
      shape.latest === "rack" ? MIN_HOLE_DIAMETER + 10 : MIN_INNER_DEPTH;
    return Math.max(minD, Math.min(v, MAX_INNER_DEPTH));
  },
  () => {
    reconcileRackFromSize();
  },
);

// Slot percent, Lip height, Hole diameter
bindRangeAndNumber(
  slotCtrl,
  modelDimensions.slotPercent,
  (v) => Math.max(MIN_SLOT_PERCENT, Math.min(v, MAX_SLOT_PERCENT)),
  () => {
    if (targetCameraZ.latest < 0) targetCameraZ.send(TOP_CAMERA_Z);
    if (
      partPositioning.latest.tag === "static" &&
      partPositioning.latest.position === 0
    ) {
      partPositioning.send({ tag: "static", position: 1 });
    }
  },
);

bindRangeAndNumber(lipCtrl, modelDimensions.lipHeight, (v) =>
  Math.max(MIN_LIP_HEIGHT, Math.min(v, MAX_LIP_HEIGHT)),
);

bindRangeAndNumber(
  holeDiaCtrl,
  modelDimensions.holeDiameter,
  (v) => Math.max(MIN_HOLE_DIAMETER, Math.min(v, MAX_HOLE_DIAMETER)),
  () => {
    reconcileRackFromHoles();
  },
);

// Pegboard controls
bindRangeAndNumber(boardWidthCtrl, boardWidth, (v) =>
  Math.max(MIN_BOARD_SIZE, Math.min(Math.round(v), MAX_BOARD_SIZE)),
);

bindRangeAndNumber(boardHeightCtrl, boardHeight, (v) =>
  Math.max(MIN_BOARD_SIZE, Math.min(Math.round(v), MAX_BOARD_SIZE)),
);

boardMountHoles.addListener((checked) => {
  boardHolesCtrl.input.checked = checked;
});
boardHolesCtrl.input.addEventListener("change", () => {
  boardMountHoles.send(boardHolesCtrl.input.checked);
});

// Clip fit tolerance
bindRangeAndNumber(
  clipTolCtrl,
  clipTolerance,
  (v) => {
    const rounded = Math.round(v * 100) / 100;
    return Math.max(MIN_CLIP_TOLERANCE, Math.min(rounded, MAX_CLIP_TOLERANCE));
  },
  undefined,
  true,
);

// Shareable URL builder
function buildShareUrl(): string {
  const params = new URLSearchParams();
  const s = shape.latest;
  params.set("shape", s);
  if (boardStandard.latest !== "skadis") {
    params.set("bd", boardStandard.latest);
  }
  if (lang.latest !== "zh") params.set("lang", lang.latest);
  if (s === "board") {
    params.set("bw", String(boardWidth.latest));
    params.set("bh", String(boardHeight.latest));
    if (!boardMountHoles.latest) params.set("bmh", "0");
    return `${window.location.origin}${window.location.pathname}?${params.toString()}`;
  }
  if (s === "cylinder") {
    params.set("h", String(cylinderHeight.latest));
    params.set("wall", String(cylinderWall.latest));
  } else {
    params.set("lv", String(levels.latest));
  }
  params.set("w", String(innerWidth.latest));
  if (s !== "cylinder") params.set("d", String(innerDepth.latest));
  if (s === "box" && dividers.latest > 0)
    params.set("div", String(dividers.latest));
  if (s === "cradle")
    params.set("slot", String(modelDimensions.slotPercent.latest));
  if (s === "bracket") {
    params.set("cs", cornerStyle.latest);
    params.set("lip", String(modelDimensions.lipHeight.latest));
  }
  if (s === "hook") {
    params.set("hs", hookStyle.latest);
    if (hookStyle.latest !== "angled") {
      params.set("lip", String(modelDimensions.lipHeight.latest));
    }
  }
  if (s === "rack") {
    params.set("hc", String(holeCount.latest));
    params.set("hd", String(modelDimensions.holeDiameter.latest));
  }
  if (
    (s === "box" || s === "cylinder" || s === "cradle") &&
    openBottom.latest
  ) {
    params.set("ob", "1");
  }
  if (mountType.latest !== "clip") {
    params.set("mt", mountType.latest);
  }
  if (clipTolerance.latest !== 0) {
    params.set("tol", String(clipTolerance.latest));
  }
  const url = `${window.location.origin}${window.location.pathname}?${params.toString()}`;
  return url;
}

async function copyTextFallback(text: string): Promise<void> {
  if (navigator.clipboard?.writeText) {
    try {
      await navigator.clipboard.writeText(text);
      return;
    } catch {
      // Fall through to execCommand fallback
    }
  }
  const ta = document.createElement("textarea");
  ta.value = text;
  ta.setAttribute("readonly", "");
  ta.style.position = "fixed";
  ta.style.opacity = "0";
  document.body.appendChild(ta);
  ta.select();
  try {
    document.execCommand("copy");
  } finally {
    document.body.removeChild(ta);
  }
}

let shareResetTimer: number | undefined;
shareBtn.addEventListener("click", async () => {
  const url = buildShareUrl();
  window.history.replaceState(null, "", url);

  const isTouch = window.matchMedia("(pointer: coarse)").matches;
  if (isTouch && typeof navigator.share === "function") {
    try {
      await navigator.share({ title: document.title, url });
      return;
    } catch {
      // User dismissed share sheet or unsupported — fall back to clipboard copy
    }
  }

  await copyTextFallback(url);
  shareBtn.textContent = STRINGS[lang.latest].actions.copied;
  if (shareResetTimer !== undefined) window.clearTimeout(shareResetTimer);
  shareResetTimer = window.setTimeout(() => {
    shareBtn.textContent = STRINGS[lang.latest].actions.shareLink;
  }, 2000);
});

// Open bottom toggle — switch to bottom view so user immediately sees bottom opening/closing
openBottom.addListener((checked) => {
  openBottomCtrl.input.checked = checked;
});
openBottomCtrl.input.addEventListener("change", () => {
  openBottom.send(openBottomCtrl.input.checked);
  targetCameraZ.send(BOTTOM_CAMERA_Z);
});

// Select-all on number input focus
[
  levelsCtrl.input,
  cylHeightCtrl.input,
  widthCtrl.input,
  cylWallCtrl.input,
  depthCtrl.input,
  dividersCtrl.input,
  slotCtrl.input,
  lipCtrl.input,
  holeCountCtrl.input,
  holeDiaCtrl.input,
  boardWidthCtrl.input,
  boardHeightCtrl.input,
  clipTolCtrl.input,
].forEach((input) => {
  input.addEventListener("focus", () => {
    input.select();
  });
});

/* Extract X & Y from event (offsetX/Y) */
const eventCoords = (e: MouseEvent | TouchEvent): [number, number] => {
  if (e instanceof MouseEvent) {
    return [e.offsetX, e.offsetY];
  }

  const target = e.target;
  if (!target || !(target instanceof HTMLElement)) {
    return [0, 0];
  }

  const rect = target.getBoundingClientRect();
  const x = e.targetTouches[0].clientX - rect.x;
  const y = e.targetTouches[0].clientY - rect.y;
  return [x, y];
};

/* Get ready on first touchdown */
const readyMouseTarget = canvas;
const readyMouseEvents = ["mousedown", "touchstart"] as const;
const readyMouse = (e: MouseEvent | TouchEvent) => {
  renderer.render();

  const [x, y] = eventCoords(e);
  const [r, g, b, a] = renderer.getCanvasPixelColor([x, y]);

  if (r === 0 && g === 0 && b === 0 && a === 0) {
    return;
  }

  e.preventDefault();
  partPositioning.update((val) => {
    if (val.tag === "will-move" || val.tag === "moving") {
      return val;
    } else {
      const clock = new THREE.Clock();
      clock.start();
      return {
        tag: "will-move",
        startRot: rotation.current,
        startPos: [x, y],
        clock,
        lastStatic: val,
      };
    }
  });

  trackMouseEvents.forEach((evt) =>
    trackMouseTarget.addEventListener(evt, trackMouse, { passive: false }),
  );
  forgetMouseEvents.forEach((evt) =>
    forgetMouseTarget.addEventListener(evt, forgetMouse),
  );
};

readyMouseEvents.forEach((evt) =>
  readyMouseTarget.addEventListener(evt, readyMouse),
);

const trackMouseTarget = window;
const trackMouseEvents = ["mousemove", "touchmove"] as const;
const trackMouse = (e: MouseEvent | TouchEvent) => {
  const [x] = eventCoords(e);

  partPositioning.update((val) => {
    if (val.tag === "will-move" || val.tag === "moving") {
      return {
        tag: "moving",
        x,
        startPos: val.startPos,
        startRot: val.startRot,
        lastStatic: val.lastStatic,
        clock: val.clock,
      };
    }

    val.tag satisfies "static";
    return val;
  });
};

const forgetMouseTarget = window;
const forgetMouseEvents = ["mouseup", "touchend"] as const;
const forgetMouse = () => {
  trackMouseEvents.forEach((evt) =>
    trackMouseTarget.removeEventListener(evt, trackMouse),
  );
  forgetMouseEvents.forEach((evt) =>
    forgetMouseTarget.removeEventListener(evt, forgetMouse),
  );

  const toggle = (p: PartPositionStatic): PartPositionStatic =>
    ({
      [-1]: { tag: "static", position: 0 } as const,
      [0]: { tag: "static", position: 1 } as const,
      [1]: { tag: "static", position: 0 } as const,
    })[p.position];

  partPositioning.update((was) => {
    if (was.tag === "will-move") {
      return toggle(was.lastStatic);
    } else if (was.tag === "static") {
      return toggle(was);
    } else {
      was.tag satisfies "moving";

      const elapsed = was.clock.getElapsedTime();
      const delta = Math.abs(was.x - was.startPos[0]);
      if (elapsed < 0.3 && delta < 15) {
        return toggle(was.lastStatic);
      }

      const rounded = Math.round(bound(rotation.current, [-1, 1]));
      if (rounded <= -1) {
        return { tag: "static", position: -1 };
      } else if (1 <= rounded) {
        return { tag: "static", position: 1 };
      } else {
        return { tag: "static", position: 0 };
      }
    }
  });
};

/// LOOP

let modelLoadStarted: undefined | DOMHighResTimeStamp;

let prevTmfUrl: string | undefined;
let prevStlUrl: string | undefined;

function loop(nowMillis: DOMHighResTimeStamp) {
  requestAnimationFrame(loop);

  const exported = tmfLoader.take();
  if (exported !== undefined) {
    if (prevTmfUrl) URL.revokeObjectURL(prevTmfUrl);
    if (prevStlUrl) URL.revokeObjectURL(prevStlUrl);
    prevTmfUrl = URL.createObjectURL(exported.tmfBlob);
    prevStlUrl = URL.createObjectURL(exported.stlBlob);
    link3mf.href = prevTmfUrl;
    link3mf.download = exported.tmfFilename;
    linkStl.href = prevStlUrl;
    linkStl.download = exported.stlFilename;
  }

  const rotationUpdated = rotation.update();
  if (rotationUpdated) {
    mesh.rotation.z = rotation.current * Math.PI + MESH_ROTATION_DELTA;
  }

  const cameraZUpdated = cameraZ.update();
  if (cameraZUpdated) {
    renderer.camera.position.z = cameraZ.current;
    renderer.camera.lookAt(300, 300, 0);
    renderer.camera.updateMatrixWorld();
    centerCameraNeeded = true;
  }

  const dimensionsUpdated = ANIMATED_DIMS.reduce(
    (acc, dim) => animations[dim].update() || acc,
    false,
  );

  if (dimensionsUpdated) {
    reloadModelNeeded = true;
  }

  const reloadModelNow =
    reloadModelNeeded &&
    (modelLoadStarted === undefined || nowMillis - modelLoadStarted > 100);

  if (reloadModelNow) {
    modelLoadStarted = nowMillis;
    reloadModelNeeded = false;
    const seq = ++modelLoadSeq;
    reloadModel(
      {
        shape: shape.latest,
        height: animations.height.current,
        width: animations.width.current,
        depth: animations.depth.current,
        radius: animations.radius.current,
        wall: animations.wall.current,
        bottom: animations.bottom.current,
        openBottom: openBottom.latest,
        dividers: dividers.latest,
        slotPercent: animations.slotPercent.current,
        lipHeight: animations.lipHeight.current,
        cornerStyle: cornerStyle.latest,
        hookStyle: hookStyle.latest,
        holeCount: holeCount.latest,
        holeDiameter: animations.holeDiameter.current,
        clipTolerance: clipTolerance.latest,
        mountType: mountType.latest,
        boardStandard: boardStandard.latest,
        boardMountHoles: boardMountHoles.latest,
      },
      seq,
    )
      .then((applied) => {
        if (applied) {
          modelLoadStarted = undefined;
          centerCameraNeeded = true;
        }
      })
      .catch((err) => {
        console.error("Failed to build model:", err);
        modelLoadStarted = undefined;
      });
  }

  const canvasResized = renderer.resizeCanvas();

  if (canvasResized) {
    centerCameraNeeded = true;
  }

  if (centerCameraNeeded) {
    centerCamera();
    centerCameraNeeded = false;
  }

  renderer.render();
}

loop(performance.now());
