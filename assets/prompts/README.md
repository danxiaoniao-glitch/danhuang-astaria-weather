# Astaria NAI5 Prompt Archive (`assets/prompts/`)

本目录正式归档《阿斯塔利亚 · 世界》天象与现象插画的 **NovelAI Diffusion V5** 标准化提示词资产，所有文件名均采用纯 ASCII 命名以便本地站点、静态前端或 `jsDelivr` 直接按固定路径拉取（无需中文 URL 编码）。

## 目录结构

```text
assets/prompts/
  README.md
  index.json
  nai5/
    weather-phenomena.md                 # 全量天象（83 条）+ 现象（83 条）NAI5 提示词原稿
    weather-phenomena.json               # 全量 166 条结构化 JSON（含拼接好的完整负向 ucFull 与对应 webp 相对路径）
    guaranteed-weather-phenomena.md      # 条件必现天象（3 条）+ 现象（3 条）速查提示词原稿
    guaranteed-weather-phenomena.json    # 条件必现 6 条结构化 JSON（含触发条件速览、场景描述与提示词）
```

## 远程 / 本地拉取示例

- 索引清单（JSON）：
  `https://cdn.jsdelivr.net/gh/danxiaoniao-glitch/danhuang-astaria-weather@main/assets/prompts/index.json`
- 全量 166 条（JSON / Markdown）：
  - `https://cdn.jsdelivr.net/gh/danxiaoniao-glitch/danhuang-astaria-weather@main/assets/prompts/nai5/weather-phenomena.json`
  - `https://cdn.jsdelivr.net/gh/danxiaoniao-glitch/danhuang-astaria-weather@main/assets/prompts/nai5/weather-phenomena.md`
- 条件必现 6 条（JSON / Markdown）：
  - `https://cdn.jsdelivr.net/gh/danxiaoniao-glitch/danhuang-astaria-weather@main/assets/prompts/nai5/guaranteed-weather-phenomena.json`
  - `https://cdn.jsdelivr.net/gh/danxiaoniao-glitch/danhuang-astaria-weather@main/assets/prompts/nai5/guaranteed-weather-phenomena.md`

## NAI5 统一出图参数基线

- **模型**：`NovelAI Diffusion V5`
- **分辨率**：`1216 × 832`
- **采样参数**：`steps: 23` · `scale: 7.0` · `sampler: k_euler_ancestral` · `noise_schedule: karras`
- **开关项**：`qualityToggle: true` · `ucPreset: 0` · `sm: false` · `sm_dyn: false` · `dynamic_thresholding: false` · `cfg_rescale: 0.0`
- **统一画师串**：`0.9::artist:mocha (cotton)::, 0.85::artist:rella::, 0.75::artist:liduke::, 0.7::artist:monokubo::`
