# 图像预处理流水线（image_pipeline）

一个确定性、可恢复、并发安全的批量图像预处理流水线。它把异构输入目录
（灰度 / RGB / RGBA、任意分辨率，可能含损坏文件）转换为规格统一的
`float32`、固定通道与尺寸的归一化数组，并保证：

- **统一输出规格**：所有结果均为 `(3, H, W)` 的 `float32` CHW 数组，RGB
  通道顺序，取值经 ImageNet 均值/方差归一化；
- **通道与取值正确**：灰度广播为三通道，RGBA 按 alpha 合成到背景色，
  亮度/对比度计算后显式裁剪到 `[0,255]`，无整数回绕、无通道错位；
- **尺寸与边界正确**：先按短边等比缩放（可放大），再居中裁剪，裁剪坐标
  永远落在图像内；旋转不扩张画布并显式填充背景；
- **失败隔离**：单个文件失败只记录到 `state/failures.jsonl`，不中断整批；
- **断点续跑**：已完成样本（日志 + 有效输出同时存在）直接复用，只处理
  未成功样本；`--retry-failed` 才重跑历史失败；
- **并发安全**：同一样本的锁保证两个进程/线程不会互相覆盖中间结果，也
  不会把对方的成功样本误判为失败；
- **资源稳定**：一次只持有一张图像，逐样本释放，多轮运行内存不持续增长。

## 目录结构

```
image_pipeline/
  config.py       # BatchConfig：输出规格、变换参数、路径与校验
  transforms.py   # 确定性变换链（加载→RGB→缩放→翻转→亮度对比度→旋转→裁剪→归一化）
  state.py        # 跨进程样本锁、原子写、JSONL 日志、陈旧锁接管
  pipeline.py     # BatchProcessor：多趟扫描、失败隔离、续跑、manifest 对账
  cli.py          # run / verify 命令行
scripts/image_pipeline/
  generate_dataset.py       # 生成混合模式数据集与 3 个损坏样本
  cli_bootstrap.py          # python -I 下的 CLI 引导入口
  run_multi_round.py        # 场景 1：多轮规格一致性 + 失败恢复 + 内存
  run_concurrent.py         # 场景 2：并发提交互不覆盖、exactly-once
  run_interrupt.py          # 场景 3：SIGTERM 中断与重启恢复、陈旧锁接管
  run_memory_stability.py   # 固定规模多轮内存稳定性
tests/img_pipeline/         # 28 个 pytest 单元测试
```

## 输出目录布局

```
output_dir/
  outputs/<sample_id>.npy   # 原子写入，永远不会出现半写文件
  state/success.jsonl       # 每个成功样本一行（含 run_id、pid、时间戳）
  state/failures.jsonl      # 每次失败一行（含阶段名与错误信息）
  state/manifest.json       # 对账后的聚合摘要（成功/失败集合、规格）
  locks/<sample_id>.lock/   # 跨进程目录锁（owner.json 记录持有者）
  tmp/                      # 原子写的暂存区，启动时清扫
```

## 命令行用法

```bash
# 处理（或续跑）一个批次
python scripts/image_pipeline/cli_bootstrap.py run \
  --input data/raw --output data/processed --seed 1234

# 仅重跑历史失败样本
python scripts/image_pipeline/cli_bootstrap.py run \
  --input data/raw --output data/processed --retry-failed

# 独立校验全部输出的形状/dtype/有限性与日志一致性
python scripts/image_pipeline/cli_bootstrap.py verify --output data/processed
```

## 关键设计说明

### 确定性随机

每个样本的随机数生成器由 `(run_seed, sample_id)` 经哈希派生
（`transforms.sample_rng`），与 worker 数量、调度顺序无关。因此同一种子
在不同目录、不同并发度下产出字节一致的结果。

### 两层锁

- **进程内**：按锁路径维护 `threading.RLock`，串行化同进程的多个线程
  （文件目录锁无法区分共享同一 PID 的线程，且 Windows 下目录重命名在
  并发访问时会触发 `PermissionError`）；
- **进程间**：`os.mkdir` 原子目录锁。崩溃留下的锁在超过
  `stale_lock_seconds` 且持有者进程已死时可被接管。

### 原子写与日志

- 数组先写入 `tmp/` 下唯一临时文件，`fsync` 后 `os.replace` 到目标，读者
  永远观察不到半写文件；
- JSONL 日志的每次追加都由独立的日志锁串行化，避免 Windows 下多进程
  追加导致的字节交错；读取时容忍崩溃留下的末尾半行。

### 并发下的失败记账

每个运行有唯一 `run_id` 并在启动时记录失败日志快照。锁内复核时：

- 非 retry 模式：任何已记录的失败都跳过；
- retry 模式：历史失败（在启动快照中）会被重试，但快照之后由**其他运行**
  写入的失败说明并发 worker 刚刚处理过，跳过以保证失败也是 exactly-once。

被锁竞争挡住的样本会在有限多趟扫描中重试，因此并发风暴后不会有样本
处于“无人负责”的状态。
