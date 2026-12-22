# players

真便携版（v1.21.0+）会把本目录作为 `resources/players` 打进安装包，
应用启动后优先从这里找 `mpv.exe`。

需自行放置（体积约 126MB，不入库）：

- `mpv.exe`
- `d3dcompiler_43.dll`
- `mpv.com`（可选）

缺少 mpv 时点播仍可用内置播放器，直播会回退到系统已安装的 mpv 候选路径。
