# PLUTO 相位生成器

[下载单文件 EXE](https://github.com/qianyuyingluo/D2NN-experiment/raw/refs/heads/main/pluto_doe/PLUTO_Standalone.exe) · [下载 Windows x64 便携包](https://github.com/qianyuyingluo/D2NN-experiment/raw/refs/heads/main/pluto_doe/PLUTO_React.zip) · [操作说明](ReactUI/README.txt) · [算法与开发说明](ReactUI/DEVELOPMENT.md) · [测试数据](validation/)

导入目标强度图，生成适合 **1920 × 1080、8 μm 像元**的相位图。可以切换无透镜、实体透镜和数字透镜，拖动光屏观察离焦变化。总屏距最大 25 m，正方形光屏边长可调范围为 1–100 cm。

![数字透镜模式下的四环示例，焦距和屏距均为 750 mm](docs/digital-lens.png)

## 直接运行

1. 直接双击 `PLUTO_Standalone.exe`，程序会把依赖解压到 `%LOCALAPPDATA%\PLUTOPhase\Portable` 并校验文件。也可将 [PLUTO_React.zip](PLUTO_React.zip) 完整解压到可写目录，保留所有 DLL，双击 `PLUTO_React.exe`。运行环境为 Windows x64、.NET Framework 4.8 和 Microsoft Edge WebView2 Runtime。光屏预览需要支持 Direct3D 11 功能级别 11.0 的显卡。
2. 选择「载入示例」中的四圆环，或拖入自己的目标图后点「生成相位」。默认自动周期、128 级相位、随机种子 42。程序将过大的输入等比缩小到长边不超过 400 像素。
3. 试选「数字透镜」，设波长 532 nm、焦距 750 mm，点「回焦面」。拖动光屏或调整边长，观察光强如何变化。
4. 「保存相位 PNG」输出 1920 × 1080 的 8 位灰度图。「导出全部」还包含实际目标图、相位单元、傅里叶预览、参数和计算成功时的光屏强度图。

已有相位 PNG 应按设备要求逐像素显示。导入目标图的入口会把相位条纹当作新的强度目标。数字透镜模式已把透镜写入整屏相位，实体透镜模式不写入透镜相位。调整屏距和边长只更新光屏预览。

## 闪耀光栅

在光屏边长右侧选择水平光栅。默认关闭。P2 为双向二值光栅，P4、P8、P16、P32 可选正向和反向。切换时复用原始 DOE，光栅只写入整屏相位。输出 PNG 可直接逐像素上屏。

以 532 nm、焦距 240 mm 的数字透镜为例，P2 主像中心预计在两侧各约 7.98 mm，建议光屏边长至少 2 cm。P4、P8、P16、P32 的偏移分别约为 3.99、2.00、1.00 和 0.50 mm。P2 在采样带宽边缘，预览可能截断。使用 200 像素平铺时，P16 和 P32 的傅里叶预览分别使用 400 和 800 点网格。

## 下载校验

| 文件 | SHA-256 |
|---|---|
| PLUTO_Standalone.exe | `c281d8670376be0d60ae18a43a1301cbe3f82ce5bcd822e9eac9e62df14671e6` |
| PLUTO_React.zip | `14edce5f6a5defa3a327a362733ad394c83683c14627b30eb3c29087bb6cb39b` |

## 计算与验证

- [C++ 生成核心](compute_doe.cpp) 使用 30 轮迭代傅里叶变换算法（IFTA），包含像素孔径补偿和相位量化。[DLL 接口](UI/Core.cpp) 供桌面程序调用。
- [透镜](ReactUI/native/Lens.cpp) 和 [角谱传播](ReactUI/native/Angular.cpp) 分别处理透镜相位与有限距离光强。傅里叶页用于查看衍射级，光屏页以 4096 × 4096 网格计算并输出 512 × 512 的逐帧归一化光强。超出计算窗口的区域补黑。
- 仿真假设均匀入射平面波和理想薄透镜。实际成像还受光束分布、偏振、灰度相位标定、像差和孔径影响。

| 验证项目 | 结果 |
|---|---|
| [与官方 Compute DOE 的存档导出对照](validation/official.csv) | 7 组整屏相位在对齐随机初相后有 99.22%–99.99% 的像素相同，最大环形灰度差 2。6 组有傅里叶预览，相关系数均超过 0.99998。 |
| [生成回归测试](validation/regression.csv) | 16 张厂商目标和 11 张自选目标在固定种子下与本项目旧版逐像素一致。 |
| [透镜与导出检查](validation/optics.csv) | 4 组输入、32 种状态，保存与导出的整屏相位均符合预期。 |

本项目为独立实现。表格记录软件测试，官方对照采用历史导出并沿用估计的初始随机状态。独立随机运行可能得到不同相位。仓库包含核查统计，未附带厂商软件或原始对照集。

## 从源码构建

在 Windows x64 上安装 PowerShell 7、Node.js 24、MinGW-w64 x64 的 `g++` 和 .NET Framework 4.8。首次构建需要联网获取 npm 依赖和 WebView2 SDK。在本目录运行以下命令。

```powershell
pwsh -NoProfile -File .\build.ps1
.\ReactUI\app\PLUTO_React.exe
```

构建脚本先编译生成核心和用于回归对照的 WPF 界面，再编译 React、WebView2 宿主和原生计算模块。保留 `UI/`、`ReactUI/`、`targets/` 的相对位置。桌面程序通过宿主调用本地 DLL，单独打开 HTML 无法生成相位。

完成首次构建后，在 `ReactUI` 下运行 `npm run dev` 启动开发窗口，或运行 `npm run dev -- --smoke` 检查首帧。运行 `./ReactUI/package-single.ps1` 会从 app 目录重新生成单文件 EXE，覆盖本地同名文件。

如需运行界面、导出和角谱数值测试，请在有图形桌面的 Windows 环境中安装 Python 3 及下列依赖。测试会打开独立的程序实例，结果保存在 `ReactUI/check/trial-*`。

```powershell
python -m pip install numpy scipy pillow
pwsh -NoProfile -File .\build.ps1 -Test
```

[组件作者与许可](ReactUI/src/button-license.txt)随源码保留。解压包内的 `THIRD-PARTY-NOTICES.txt`、`WebView2-LICENSE.txt` 和 `WebView2-NOTICE.txt` 包含运行依赖许可说明。
