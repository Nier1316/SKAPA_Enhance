# 贡献指南 (Contributing Guide)

欢迎为 **SKÅPA Enhance** 贡献新的宜家 SKÅDIS 洞洞板支架形状、UI 改进或打印结构优化！

## 本地开发环境

```bash
git clone https://github.com/Nier1316/SKAPA_Enhance.git
cd SKAPA_Enhance
npm install
npm run dev
```

提交 PR 前请确认以下命令均无报错：

```bash
npm run format
npm run build
```

## 如何新增一种支架形状

本项目采用纯函数式 Manifold 几何建模，新增一种形状只需修改 3 个文件：

1. **`src/model/manifold.ts`**
   - 在 `ShapeType` 联合类型中加入新的形状 ID。
   - 编写对应的建模函数，遵循 `Z = 0` 贴合热床、免支撑打印原则，最后调用 `attachClips(body, backY, flatBackWidth, height, clipTolerance)` 自动挂载居中且带 45° 倒角的 SKÅDIS 卡扣。
   - 在 `buildModel(params)` 的 `switch` 中完成分发。
2. **`src/controls.tsx`**
   - 在 `SHAPE_OPTIONS` 中注册新形状的中英文名称。
3. **`src/main.ts`**
   - 在 `syncShapeUI()` 中配置该形状需要显示的控件及标签名称。
   - 在 URL 序列化/反序列化逻辑中同步任何新增参数。

## 设计原则

- **零支撑打印优先**：所有新增模型应尽量保证底面平整坐落于 `Z = 0`，避免无必要的 90° 悬空。
- **参数无死区**：UI 中展示的滑块与输入框范围应与几何体真实变化一一对应。
- **孔距标准**：宜家 SKÅDIS 标准横向/纵向卡扣中心距为 `40mm`，请复用 `attachClips` 保持一致。
