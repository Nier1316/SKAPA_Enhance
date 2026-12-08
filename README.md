<div align="center">

# SKÅPA Enhance

**宜家 SKÅDIS（斯考迪斯）洞洞板多形状 3D 打印支架参数化生成器**

[简体中文](./README.md) · [English](./README_EN.md)

[![Live Demo](https://img.shields.io/badge/Live%20Demo-GitHub%20Pages-000000?style=flat-square&logo=github)](https://nier1316.github.io/SKAPA_Enhance/)
[![CI](https://github.com/Nier1316/SKAPA_Enhance/actions/workflows/ci.yml/badge.svg)](https://github.com/Nier1316/SKAPA_Enhance/actions/workflows/ci.yml)
[![Deploy](https://github.com/Nier1316/SKAPA_Enhance/actions/workflows/deploy.yml/badge.svg)](https://github.com/Nier1316/SKAPA_Enhance/actions/workflows/deploy.yml)

<br/>

<img src="./docs/preview.png" width="540" alt="SKAPA Enhance Preview" />

</div>

---

无需安装任何 CAD 软件，直接在浏览器中调整尺寸与打印公差，实时预览并导出可直接切片的 **`.3MF`** 与 **`.STL`** 模型文件。所有内置结构均针对 **零支撑（No Supports）** FDM 3D 打印进行了优化。

> **立即在线使用**：https://nier1316.github.io/SKAPA_Enhance/

---

## 核心特性

### 1. 支持 7 种模型（洞洞板本体 + 6 种常用支架）

| 形状 | 适用场景 | 可调参数 |
| :--- | :--- | :--- |
| **洞洞板（Pegboard）** | 自定义尺寸 3D 打印洞洞板本体：支持 **宜家 SKÅDIS**（40mm 交错孔距、5×15mm 长圆孔、5mm 厚）与 **方孔 10×10**（38mm 中心孔距 / 28mm 边到边间距、10×10mm 方孔、1.5mm 厚） | 洞洞板规格、板宽（60~300mm）、板高（60~300mm）、四角 M4 安装孔开关 |
| **方形盒（Box）** | 零件盒、桌面杂物盒、长柄工具筒 | 层数（卡扣排数）、内宽、内深、分隔数（0~4 格）、底部通孔 |
| **圆筒 / 圆环（Cylinder）** | 笔筒、喷雾罐架、水杯架、圆环支架 | 高度（12~200mm 连续调节，卡扣自动垂直居中）、内径（6~300mm）、壁厚（1~15mm，0.5mm 步进且锁住内径不变）、底部通孔 |
| **U 型开口架（U-Cradle）** | 手机、充电宝、遥控器、路由器、手柄架 | 层数、内宽、内深、前开口宽度比例（25%~100%）、底部通孔（过充电线） |
| **挂托（Bracket）** | 耳机托、音箱/路由托架、桌面小层板 | 层数、边角样式（**直角 / 圆角 / 倒角**，前挡随边角贴合包边）、宽度、伸出长度、前挡高度 |
| **挂钩（Hook）** | 钥匙、数据线、耳机、剪刀、钳子、锤子、吹风机 | 4 种常用款式（**J型圆弧 / 斜向挂钩 / 双爪挂钩 / 直臂L钩**）、层数、钩宽或双爪间距、伸出长度、前挡高度 |
| **多孔排架（Tool Rack）** | 螺丝刀架、画笔/刷子架、批头与内六角架 | 层数、宽度、深度、孔数（1~8 孔）、孔径（6~35mm，与板尺寸双向防干涉联动） |

### 2. 为 3D 打印优化的交互与工程细节
* **双洞洞板规格支持（宜家 SKÅDIS 5mm / 方孔 10×10 1.5mm）**：所有 7 种模型均可一键切换 **宜家 SKÅDIS**（5×15mm 长圆孔、40mm 孔距、5mm 板厚）与国内常见 **金属方孔洞洞板**（10×10mm 方孔、38mm 中心孔距 / 28mm 边到边间距、1.5mm 板厚），背面卡扣/挂扣孔距与板厚净空自动适配。
* **双固定方式一键切换（卡扣式 / 挂扣式）**：所有 6 种配件均支持自由切换 **卡扣式（Snap Clip）** 与 **挂扣式（Hang Hook）**。卡扣式采用免支撑 45° 底面倒角结构，紧固防脱落；挂扣式直插下挂、拆装顺手。
* **自动水平/垂直居中**：任意高度与宽度下卡扣/挂扣均自动按 40mm 孔距居中排布。
* **配合公差微调（高级设置）**：支持 `-0.20mm ~ +0.20mm`（`0.05mm` 步进）微调卡扣/挂扣松紧，适配不同 3D 打印机与耗材（PLA / PETG / ABS）的收缩率差异。
* **双格式一键导出**：同时支持 **`.3MF`** 与 **`.STL`** 二进制导出。
* **参数链接分享**：点击「复制配置链接」可将当前形状、固定方式与全部尺寸编码到 URL 中，方便在社区分享或收藏配置。
* **中 / EN 双语界面 & 三视角预览**：支持界面中英文一键切换，以及 **正面 / 背面固定 / 底面** 三视角平滑切换。

---

## 本地运行与构建

环境要求：Node.js 18+

```bash
git clone https://github.com/Nier1316/SKAPA_Enhance.git
cd SKAPA_Enhance
npm install
npm run dev      # 启动本地开发服务器（http://localhost:5173/）
npm run build    # TypeScript 类型检查 + 生产构建
npm run format   # Prettier 格式化
```

---

## 3D 打印切片建议

1. **摆放方向与支撑**：导出模型默认底面贴合热床（`Z = 0`）。**卡扣式**全部为零支撑设计，直接切片即可；**挂扣式**在单层贴底时免支撑，若生成多层挂扣式配件，建议为上层悬空的挂钩添加局部轻支撑。
2. **推荐层高**：`0.2mm`（`0.2mm ~ 0.28mm` 均可）。
3. **耗材与强度**：普通收纳盒用 **PLA** 即可；承重挂钩、耳机托架、工具排架建议使用 **PETG / PLA+ / ABS**，墙数（Wall Loops）建议 `3~4` 层。
4. **公差微调**：如果打印后卡扣偏紧，可将「高级打印设置 → 卡扣公差」调至 `-0.05mm` 或 `-0.10mm`；若偏松则调为正值。

---

## 参与贡献

欢迎提交 Issue 或 Pull Request！详见 [CONTRIBUTING.md](./CONTRIBUTING.md)。

---

## 致谢与版权说明

* 本项目基于 [Nicolas Mattia](https://nmattia.com) 开源的 [nmattia/skapa](https://github.com/nmattia/skapa) 扩展开发，保留其原始核心渲染管线与 SKÅDIS 卡扣几何基础，并在此之上扩展了多形状建模、公差调节、STL 导出、双语界面与链接分享等功能。
* 注：上游仓库 `nmattia/skapa` 暂未声明开源许可证文件；在使用或二次分发本仓库代码时，请同时尊重上游原作者的版权声明。
