import "./style.css";

import * as THREE from "three";
import { Renderer } from "./rendering/renderer";

import {
  CLIP_HEIGHT,
  buildModel,
  type CornerStyle,
  type HookStyle,
  type ModelParams,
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

/// STATE

const shape = new State<ShapeType>("box");
const levels = new State(START_LEVELS);
const cylinderHeight = new State(START_HEIGHT);
const cylinderWall = new State(START_WALL);
const innerWidth = new State(START_INNER_WIDTH);
const innerDepth = new State(START_INNER_DEPTH);
const openBottom = new State(false);
const dividers = new State(START_DIVIDERS);
const cornerStyle = new State<CornerStyle>("square");
const hookStyle = new State<HookStyle>("j-hook");
const holeCount = new State(START_HOLE_COUNT);

const modelDimensions = {
  height: new State(START_HEIGHT),
  width: new State(START_INNER_WIDTH + 2 * START_WALL),
  depth: new State(START_INNER_DEPTH + 2 * START_WALL),
  radius: new State(START_RADIUS),
  wall: new State(START_WALL),
  bottom: new State(START_BOTTOM),
  slotPercent: new State(START_SLOT_PERCENT),
  lipHeight: new State(START_LIP_HEIGHT),
  holeDiameter: new State(START_HOLE_DIAMETER),
};

// Sync height, wall, bottom, outer width, and outer depth from primary user states
State.watch([shape, levels, cylinderHeight], () => {
  if (shape.latest === "cylinder") {
    modelDimensions.height.send(cylinderHeight.latest);
  } else {
    const lv = levels.latest;
    modelDimensions.height.send(
      lv * CLIP_HEIGHT + (lv - 1) * (40 - CLIP_HEIGHT),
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

State.watch([innerWidth, modelDimensions.wall], () => {
  modelDimensions.width.send(
    innerWidth.latest + 2 * modelDimensions.wall.latest,
  );
});

State.watch([innerDepth, modelDimensions.wall], () => {
  modelDimensions.depth.send(
    innerDepth.latest + 2 * modelDimensions.wall.latest,
  );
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
  };
}

function scheduleTmfUpdate() {
  const p = currentTargetParams();
  let filename: string;
  if (p.shape === "cylinder") {
    filename = `skapa-cylinder-id${Math.round(innerWidth.latest)}-w${p.wall}-h${Math.round(p.height)}.3mf`;
  } else if (p.shape === "bracket") {
    filename = `skapa-bracket-${p.cornerStyle}-${Math.round(p.width)}-${Math.round(p.depth)}-${Math.round(p.height)}.3mf`;
  } else if (p.shape === "hook") {
    filename = `skapa-hook-${p.hookStyle}-${Math.round(innerWidth.latest)}-${Math.round(p.depth)}-${Math.round(p.height)}.3mf`;
  } else {
    filename = `skapa-${p.shape}-${Math.round(p.width)}-${Math.round(p.depth)}-${Math.round(p.height)}.3mf`;
  }
  tmfLoader.load(buildModel(p), filename);
}

State.watch(
  [
    shape,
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
  height: new Animate(START_HEIGHT),
  width: new Animate(START_INNER_WIDTH + 2 * START_WALL),
  depth: new Animate(START_INNER_DEPTH + 2 * START_WALL),
  radius: new Animate(START_RADIUS),
  wall: new Animate(START_WALL),
  bottom: new Animate(START_BOTTOM),
  slotPercent: new Animate(START_SLOT_PERCENT),
  lipHeight: new Animate(START_LIP_HEIGHT),
  holeDiameter: new Animate(START_HOLE_DIAMETER),
};

ANIMATED_DIMS.forEach((dim) =>
  modelDimensions[dim].addListener((val) => {
    animations[dim].startAnimationTo(val);
  }),
);

// Discrete parameter changes trigger immediate model reload
[shape, openBottom, dividers, cornerStyle, hookStyle, holeCount].forEach((d) =>
  d.addListener(() => {
    reloadModelNeeded = true;
  }),
);

/// DOM

const link = document.querySelector("#download") as HTMLAnchorElement;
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
  shapeCtrl.setActive(s);

  const show = (el: HTMLElement, visible: boolean) => {
    el.classList.toggle("hidden", !visible);
  };

  if (s === "cylinder") {
    widthCtrl.label.textContent = "内径";
  } else if (s === "hook") {
    widthCtrl.label.textContent =
      hookStyle.latest === "double" ? "爪距" : "钩宽";
  } else if (s === "bracket" || s === "rack") {
    widthCtrl.label.textContent = "宽度";
  } else {
    widthCtrl.label.textContent = "内宽";
  }

  if (s === "bracket" || s === "hook") {
    depthCtrl.label.textContent = "伸出";
  } else if (s === "rack") {
    depthCtrl.label.textContent = "深度";
  } else {
    depthCtrl.label.textContent = "内深";
  }

  show(cornerStyleCtrl.wrapper, s === "bracket");
  show(hookStyleCtrl.wrapper, s === "hook");
  show(levelsCtrl.wrapper, s !== "cylinder");
  show(cylHeightCtrl.wrapper, s === "cylinder");
  show(cylWallCtrl.wrapper, s === "cylinder");
  show(depthCtrl.wrapper, s !== "cylinder");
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

  updateWidthBoundsForShape();
}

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

function loop(nowMillis: DOMHighResTimeStamp) {
  requestAnimationFrame(loop);

  const newTmf = tmfLoader.take();
  if (newTmf !== undefined) {
    link.href = URL.createObjectURL(newTmf.blob);
    link.download = newTmf.filename;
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
