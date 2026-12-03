# 统计页图例分类名截断（fix/stats-legend）

SE（375）上图例名列约 40px，3 字以上被截成「待…」「转账…」。15PM 上 6 字已能一行放下。

做法：图例名强制 `font-family: var(--f-sans)`（不扩宋体子集）；去掉省略号。名字与占比同一行放不下时，占比换到下一行右对齐；短名仍保持一行。金额/占比不折行、不截断。热区仍 ≥44（sampledHit）。testid / class 未改名。

重拍（先 `pnpm build`，再 `node app/scripts/serve.mjs 4347`）：

```
node design/redesign/impl/stats-legend/shoot.mjs 4347 after
```

长名字用例：待分类、转账红包、每月生活开支、共享单车月卡（后两个 6 字，分类名上限）。
截图：`before|after-{SE,14,15PM}-long.png` 整页，`-legend.png` 为环形图+图例裁切。
