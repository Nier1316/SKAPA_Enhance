import plusIcon from "./plus.svg?raw";
import minusIcon from "./minus.svg?raw";
import type { ShapeType } from "./model/manifold";

export const SHAPE_OPTIONS: Array<{ id: ShapeType; label: string }> = [
  { id: "box", label: "方形盒" },
  { id: "cylinder", label: "圆筒/环" },
  { id: "cradle", label: "U型架" },
  { id: "bracket", label: "挂托" },
  { id: "hook", label: "挂钩" },
  { id: "rack", label: "多孔架" },
  { id: "board", label: "洞洞板" },
];

export const optionGroup = <T extends string>(
  labelText: string,
  options: Array<{ id: T; label: string }>,
  initial: T,
  onChange: (value: T) => void,
): {
  wrapper: HTMLElement;
  setActive: (value: T) => void;
  setLabels: (newLabel: string, newOptions: Record<T, string>) => void;
} => {
  const buttons = new Map<T, HTMLButtonElement>();

  const btnGroup = (
    <div className="option-group-buttons">
      {options.map((opt) => {
        const btn = (
          <button
            type="button"
            className={opt.id === initial ? "option-btn active" : "option-btn"}
            aria-pressed={opt.id === initial ? "true" : "false"}
          >
            {opt.label}
          </button>
        ) as HTMLButtonElement;
        btn.addEventListener("click", () => onChange(opt.id));
        buttons.set(opt.id, btn);
        return btn;
      })}
    </div>
  ) as HTMLElement;

  const wrapper = (
    <div className="option-group-wrapper">
      <label>{labelText}</label>
      {btnGroup}
    </div>
  ) as HTMLElement;

  const setActive = (value: T) => {
    buttons.forEach((btn, id) => {
      const isActive = id === value;
      btn.classList.toggle("active", isActive);
      btn.setAttribute("aria-pressed", isActive ? "true" : "false");
    });
  };

  const setLabels = (newLabel: string, newOptions: Record<T, string>) => {
    const lbl = wrapper.querySelector("label");
    if (lbl) lbl.textContent = newLabel;
    buttons.forEach((btn, id) => {
      btn.textContent = newOptions[id];
    });
  };

  return { wrapper, setActive, setLabels };
};

export const shapeSelector = (
  initial: ShapeType,
  onChange: (shape: ShapeType) => void,
): {
  wrapper: HTMLElement;
  setActive: (shape: ShapeType) => void;
  setLabels: (labels: Record<ShapeType, string>) => void;
} => {
  const buttons = new Map<ShapeType, HTMLButtonElement>();

  const wrapper = (
    <div className="shape-selector" aria-label="Shape">
      {SHAPE_OPTIONS.map((opt) => {
        const btn = (
          <button
            type="button"
            className={opt.id === initial ? "shape-btn active" : "shape-btn"}
            aria-pressed={opt.id === initial ? "true" : "false"}
          >
            {opt.label}
          </button>
        ) as HTMLButtonElement;
        btn.addEventListener("click", () => onChange(opt.id));
        buttons.set(opt.id, btn);
        return btn;
      })}
    </div>
  ) as HTMLElement;

  const setActive = (shape: ShapeType) => {
    buttons.forEach((btn, id) => {
      const isActive = id === shape;
      btn.classList.toggle("active", isActive);
      btn.setAttribute("aria-pressed", isActive ? "true" : "false");
    });
  };

  const setLabels = (labels: Record<ShapeType, string>) => {
    buttons.forEach((btn, id) => {
      btn.textContent = labels[id];
    });
  };

  return { wrapper, setActive, setLabels };
};

export const rangeControl = (
  id: string,
  opts: {
    name: string;
    min: string;
    max: string;
    sliderMin: string;
    sliderMax: string;
    step?: string;
    unit?: string;
  },
): {
  wrapper: HTMLElement;
  label: HTMLLabelElement;
  range: HTMLInputElement;
  input: HTMLInputElement;
} => {
  const stepVal = opts.step ?? "1";
  const label = (<label htmlFor={id}>{opts.name}</label>) as HTMLLabelElement;

  const range = (
    <input
      type="range"
      id={`${id}-range`}
      min={opts.sliderMin}
      max={opts.sliderMax}
      step={stepVal}
      aria-label={`${opts.name} slider`}
    />
  ) as HTMLInputElement;

  const input = (
    <input
      type="number"
      id={id}
      name={id}
      min={opts.min}
      max={opts.max}
      step={stepVal}
      aria-label={opts.name}
    />
  ) as HTMLInputElement;

  const valueBox = (
    <div className="range-input-value" data-unit={opts.unit ?? "mm"}>
      {input}
    </div>
  ) as HTMLElement;

  const wrapper = (
    <div className="range-input-wrapper">
      {label}
      {range}
      {valueBox}
    </div>
  ) as HTMLElement;

  return { wrapper, label, range, input };
};

export const stepper = (
  id: string,
  opts: { min: string; max: string; label: string },
) => {
  const minus = (
    <button
      type="button"
      id={`${id}-minus`}
      innerHTML={minusIcon}
      aria-label={`Decrease ${opts.label}`}
    ></button>
  ) as HTMLButtonElement;

  const plus = (
    <button
      type="button"
      id={`${id}-plus`}
      innerHTML={plusIcon}
      aria-label={`Increase ${opts.label}`}
    ></button>
  ) as HTMLButtonElement;

  const input = (
    <input type="number" id={id} name={id} min={opts.min} max={opts.max} />
  ) as HTMLInputElement;

  const label = (<label htmlFor={id}>{opts.label}</label>) as HTMLLabelElement;

  const wrapper = (
    <div className="stepper-input-wrapper">
      {label}
      {minus}
      <div className="stepper-input-value">{input}</div>
      {plus}
    </div>
  ) as HTMLElement;

  return { wrapper, label, input, plus, minus };
};

export type ViewPreset = "front" | "back" | "bottom";

export const viewBar = (
  initial: ViewPreset,
  onSelect: (view: ViewPreset) => void,
): {
  wrapper: HTMLElement;
  setActive: (view: ViewPreset | null) => void;
  setLabels: (labels: Record<ViewPreset, string>) => void;
} => {
  const opts: Array<{ id: ViewPreset; label: string }> = [
    { id: "front", label: "正面" },
    { id: "back", label: "背面卡扣" },
    { id: "bottom", label: "底面" },
  ];
  const buttons = new Map<ViewPreset, HTMLButtonElement>();

  const wrapper = (
    <div className="view-controls" aria-label="View angle">
      {opts.map((opt) => {
        const btn = (
          <button
            type="button"
            className={opt.id === initial ? "view-btn active" : "view-btn"}
          >
            {opt.label}
          </button>
        ) as HTMLButtonElement;
        btn.addEventListener("click", () => onSelect(opt.id));
        buttons.set(opt.id, btn);
        return btn;
      })}
    </div>
  ) as HTMLElement;

  const setActive = (view: ViewPreset | null) => {
    buttons.forEach((btn, id) => {
      btn.classList.toggle("active", id === view);
    });
  };

  const setLabels = (labels: Record<ViewPreset, string>) => {
    buttons.forEach((btn, id) => {
      btn.textContent = labels[id];
    });
  };

  return { wrapper, setActive, setLabels };
};

export const toggleControl = (
  id: string,
  opts: { label: string; checked: boolean },
): {
  wrapper: HTMLElement;
  label: HTMLLabelElement;
  input: HTMLInputElement;
} => {
  const label = (<label htmlFor={id}>{opts.label}</label>) as HTMLLabelElement;
  const input = (<input type="checkbox" id={id} />) as HTMLInputElement;
  input.checked = opts.checked;

  const wrapper = (
    <div className="toggle-input-wrapper">
      {label}
      <label className="toggle-switch">
        {input}
        <span className="toggle-slider"></span>
      </label>
    </div>
  ) as HTMLElement;

  return { wrapper, label, input };
};
