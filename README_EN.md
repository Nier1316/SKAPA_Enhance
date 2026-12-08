<div align="center">

# SKÅPA Enhance

**Browser-Based Parametric Multi-Shape 3D Model Generator for IKEA SKÅDIS Pegboards**

[简体中文](./README.md) · [English](./README_EN.md)

[![Live Demo](https://img.shields.io/badge/Live%20Demo-GitHub%20Pages-000000?style=flat-square&logo=github)](https://nier1316.github.io/SKAPA_Enhance/)
[![CI](https://github.com/Nier1316/SKAPA_Enhance/actions/workflows/ci.yml/badge.svg)](https://github.com/Nier1316/SKAPA_Enhance/actions/workflows/ci.yml)
[![Deploy](https://github.com/Nier1316/SKAPA_Enhance/actions/workflows/deploy.yml/badge.svg)](https://github.com/Nier1316/SKAPA_Enhance/actions/workflows/deploy.yml)

<br/>

<img src="./docs/preview.png" width="540" alt="SKAPA Enhance Preview" />

</div>

---

Design and export ready-to-slice **`.3MF`** and **`.STL`** accessories for IKEA SKÅDIS pegboards directly in your browser—no CAD software required. Every generated part is engineered for **support-free** FDM 3D printing.

> **Try it online**: https://nier1316.github.io/SKAPA_Enhance/?lang=en

---

## Features

### 1. Seven Parametric Models (Pegboard + 6 Accessory Shapes)

| Shape | Best For | Customizable Parameters |
| :--- | :--- | :--- |
| **Pegboard** | Custom-sized 3D-printable pegboard supporting **IKEA SKÅDIS** (40mm staggered 5×15mm slots, 5mm thick) and **Square 10×10** (38mm pitch / 28mm gap, 10×10mm square holes, 1.5mm thick) | Board standard, board width (60–300mm), board height (60–300mm), 4 corner M4 mounting holes toggle |
| **Box** | Parts bins, desk organizers, tall tool cups | Levels, inner width, inner depth, internal dividers (0–4), open bottom |
| **Cylinder / Ring** | Pen cups, spray cans, bottles, ring holders | Continuous height (12–200mm with auto-centered clips), inner diameter (6–300mm), wall thickness (1–15mm in 0.5mm steps while preserving inner Ø), open bottom |
| **U-Cradle** | Phones, power banks, remotes, routers, controllers | Levels, inner width, inner depth, front slot width (25–100%), open bottom (cable pass-through) |
| **Bracket** | Headphone rests, mini shelves, speakers/routers | Levels, corner style (**Square / Rounded / Chamfered** with matching wrap-around lip), width, reach, lip height |
| **Hook** | Keys, cables, headphones, scissors, pliers, hammers | 4 popular styles (**J-Hook / Angled Peg / Double Prong / L-Hook**), levels, hook width or prong spacing, reach, lip height |
| **Tool Rack** | Screwdrivers, brushes, hex keys, drill bits | Levels, width, depth, hole count (1–8), hole diameter (6–35mm) with bidirectional fit constraints |

### 2. Built for Real-World 3D Printing
* **Dual Pegboard Standards (IKEA SKÅDIS 5mm & Square 10×10 1.5mm)**: Switch all 7 models between **IKEA SKÅDIS** (5×15mm slots, 40mm pitch, 5mm board) and **10×10mm Square-Hole Metal Pegboards** (10×10mm holes, 38mm center pitch / 28mm edge gap, 1.5mm sheet) with automatic grid pitch & board-thickness clearance adaptation.
* **Dual Mount Modes (Snap Clip / Hang Hook)**: Every accessory supports switching between **Snap Clip** (tight, 45° support-free underside chamfer) and **Hang Hook** (drop-in hanging hook for quick tool-free swapping).
* **Auto-Centered Grid Alignment**: Clips and hooks center automatically horizontally & vertically on the 40mm SKÅDIS grid.
* **Mount Fit Tolerance Tuning**: Expand **Advanced Print Settings** to fine-tune mount fit from `-0.20mm` (looser) to `+0.20mm` (tighter) in `0.05mm` increments for your specific printer and filament.
* **Dual 3MF & STL Export**: Instant binary STL and 3MF export directly from the browser.
* **Shareable Config URLs**: Copy a URL capturing the exact shape, mount style, dimensions, and tolerance to share or bookmark.
* **Bilingual UI (中文 / EN) & 3-Angle Preview**: Instant language switch and **Front / Back Mount / Bottom** camera presets.

---

## Local Development

Requirements: Node.js 18+

```bash
git clone https://github.com/Nier1316/SKAPA_Enhance.git
cd SKAPA_Enhance
npm install
npm run dev      # Start dev server (http://localhost:5173/)
npm run build    # Typecheck & production build
npm run format   # Format with Prettier
```

---

## Slicing Recommendations

1. **Orientation & Supports**: Exported parts sit flat on `Z = 0`. **Snap Clip** parts are 100% support-free; single-row **Hang Hook** parts sit flush on the bed, while multi-row hang hooks benefit from light supports under upper hooks.
2. **Layer Height**: `0.2mm` (`0.2–0.28mm` works great).
3. **Filament & Walls**: **PLA** for light bins; **PETG / PLA+ / ABS** with `3–4` wall loops for load-bearing hooks, brackets, and tool racks.
4. **Fit Tuning**: If clips feel tight on your board, adjust **Clip Fit** to `-0.05mm` or `-0.10mm`; increase to `+0.05mm` if too loose.

---

## Contributing

Issues and Pull Requests are welcome! See [CONTRIBUTING.md](./CONTRIBUTING.md) for guidelines on adding new SKÅDIS shapes.

---

## Credits & Notice

* Extended from [Nicolas Mattia](https://nmattia.com)'s [nmattia/skapa](https://github.com/nmattia/skapa), building on its Three.js outline rendering pipeline and SKÅDIS clip geometry.
* Note: Upstream `nmattia/skapa` does not currently include a `LICENSE` file; please respect the upstream author's rights when redistributing.
