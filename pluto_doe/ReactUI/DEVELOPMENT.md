# PLUTO React 桌面版

## 本地开发

在 ReactUI 目录运行 `npm run dev`。脚本使用 Vite 在 127.0.0.1 启动开发服务，并自动打开带原生计算接口的 WebView2 窗口。保存 CSS 后实时更新，修改 JSX 时可能整页刷新。关闭开发窗口或按 Ctrl+C 退出。修改 C++ 或 Host.cs 后重新启动命令。开发文件写入 .dev，发布目录 app 不受影响。

本机需要 Node.js、可从 PATH 调用的 MinGW-w64 g++、.NET Framework 4.8 和 WebView2。新副本请先在上一级 pluto_doe 目录运行 `./build.ps1`，再返回 ReactUI。已有 app 目录中的 WebView2 DLL 也可直接使用。运行 `npm run dev -- --smoke` 可加载四环示例并验证首帧 512 × 512 角谱图，随后自动退出。

## 计算与发布

总距离上限为 25000 mm，实体透镜模式对最后一段扣除前距。src/Optics.jsx 使用毫米保存手动光屏边长，为空时与网页相同，按总屏距自动计算。AngularScreen 接口接收实际取样边长，返回数值传播窗口边长。两者分别写入 screen_width_mm 和 angular_span_mm。仅改变边长时保留 c 中的 4096² 复场，用两次一维面积加权将强度投影到 512² 检测器，超过计算域的部分按零处理。tests/spectrum.py 使用独立稀疏矩阵验证该投影。

光屏传播模块为 native/Angular.cpp，包含 Direct3D 11 计算着色器。以整屏实际输出为入射相位，居中补零。4096 点行变换后转置再行变换，频谱保持转置布局，径向传递函数不受转置影响。原频谱只在相位或光路参数变化时重建。移动屏距时传输新的 512 × 512 光强帧，跳过排队的过时距离。显示轴向与原 IFTA 一致。

对波长 λ、网格间距 p、点数 N 的每一段，当 λz ≤ Np² 时使用标准角谱核，去除公共相位并按横向位移限带。距离更长时，先在频域补偿精确角谱和菲涅耳核之间的相位差，再用中心对齐的单步菲涅耳变换将采样间距变为 λz/(Np)。保留输出二次相位以支持实体透镜后的第二段传播。列入测试的 CPU 参考实现见 tests/spectrum.py，需要 SciPy 和 NumPy。

参考文献包括 [Matsushima 和 Shimobaba 的带限角谱法](https://pubmed.ncbi.nlm.nih.gov/19997186/) 和 [Heintzmann 等的缩放角谱法](https://doi.org/10.1364/OPTICA.497809)。

发送按钮取自桌面组件库，沿用纸飞机、描边、逐字动画和 MIT 署名，用实际计算事件替代焦点事件。光路控件在 src/Optics.jsx。C++17 透镜模块在 native/Lens.cpp，构建还需要 g++（MinGW-w64）。检查脚本额外需要 NumPy，以全屏零填充 FFT 复核衍射级强度。

LensCore.dll 读取原始全屏 DOE。实体透镜使用理想后焦面模型。数字透镜添加 −π(x²+y²)/(λf)，坐标从 SLM 几何中心计算。用导出量化相位乘上 z=f 的菲涅耳输入二次项，在每一个周期衍射级取样。以 N 为周期折叠全屏复振幅再作 N 点二维逆变换，与 IFTA 原预览的坐标约定一致。只计算级次中心，不插值级间的连续光场。原 PlutoCore.dll 和生成算法未改动。

组件库中的 GradientCheckbox、Switch、AddFileButton 已适配 JSX。成功标记在新结果返回时挂载，切换预览不会重播。反相开关和文件按钮保留原生处理流程。各 CSS 模块与组件库一致，布局和中文字号由 src/style.css 设置。运行 `./build.ps1 -Stage` 可以在旧版运行时构建到 dist/app。

- `src/main.jsx` 管理 React 状态、文件拖放、参数、预览和快捷键。
- `src/DownloadButton.jsx` 从桌面组件库的 TypeScript 组件转为 JSX。保留原版 CSS Modules、图标及许可说明。
- `native/Host.cs` 在 WebView2 内加载内嵌的 React 应用，提供原生文件对话框和与旧版相同的 WIC 图像处理。通过本地消息调用原有 `../UI/PlutoCore.dll` 的 Generate 接口。C++ 源码位于 `../UI/Core.cpp` 和 `../compute_doe.cpp`。
- `app/` 是发布目录。`dist/` 是嵌入 EXE 的中间产物，单独打开 HTML 无法调用计算接口。

首次构建请在上一级 `pluto_doe` 目录运行 `pwsh -NoProfile -File .\build.ps1`，先生成 `UI/PlutoCore.dll` 和用于测试的 WPF 程序。之后只更新桌面界面时可在本目录使用 PowerShell 7 和 Node.js 24 运行 `npm.cmd run desktop`。首次构建需下载 npm 依赖和 WebView2 SDK，构建脚本使用 Windows .NET Framework 4.x 自带的 x64 csc。请保留相邻的 UI 和 targets 目录。重新构建前退出正在运行的 React 版。

运行 `./tests/check.ps1` 对比本项目的 WPF 和 React 界面。测试需要已构建的 UI 目录及其中的人物示例、Python 3、Pillow、NumPy 和 SciPy。测试版用临时路径代替原生文件选择与保存对话框，其余流程通过 React 控件运行。检查默认及最小窗口、预览切换、缩放、参数失效、非法种子、拖放、保存和导出。每次输出至新的 check/trial-* 目录。
