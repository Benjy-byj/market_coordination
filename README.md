# Market-Based Multi-Arm Coordination Sandbox

这是一个早期研究原型，用来探索 **market-like price heuristic** 能否帮助多机械臂在共享有限空间内做更可扩展的 motion planning / coordination。

核心定位不是“货币机制本身有趣”，而是：

> 在 multi-arm shared-space planning 中，价格能否作为低维 coordination signal，压缩 congestion、resource scarcity 和 conflict 信息，帮助每个 arm 更快做 task/motion choice；底层硬约束仍由 collision checker / safety layer 保证。

更完整的开题报告草稿见：

[docs/opening_report.md](docs/opening_report.md)

## 当前问题设定

- 多个固定基座的 2-link planar arms 位于同一 2D 工作空间。
- 每个 arm 是一个 agent。
- 任务是 reach-and-dwell target：到达目标点并停留指定时长。
- 任务可以 assigned，也可以由 arm 在局部规划中选择。
- 不能碰撞，不能违反 IK 可达性等硬约束。
- 完成任务后，market 策略会让 arm 撤回到 parking pose，避免停在目标点附近挡住别人。

当前模型是轻量仿真，不是真实机器人动力学。它适合验证协调机制，不适合直接声称真实机械臂安全。

## 策略

当前实现了四种策略，用于 ablation study：

| Strategy | Task lease | Link-space price | Hard safety | Parking | Purpose |
|---|---:|---:|---:|---:|---|
| `greedy` | No | No | No | No | naive decentralized baseline |
| `lease-only` | Yes | No | No | No | test whether leases remove duplicate target chasing |
| `price-only` | No | Yes | No | No | test whether prices reduce link-space conflict |
| `market` | Yes | Yes | Yes | Yes | full safety-oriented coordinator |

结论目前很清楚：

- `lease-only` 主要解决多个 arm 抢同一个 target。
- `price-only` 主要降低 link conflict，但不能完全解决抢点。
- `market` 最安全，但会付出 waiting 和 parking motion 的成本。

## Run

启动浏览器 demo：

```bash
python3 -m http.server 8787
```

打开：

```text
http://localhost:8787/demo/
```

在 demo 里可以切换：

```text
Greedy
Lease only
Price only
Market
```

点击 `A/B` 会跑四策略对比。

## Batch Experiment

运行 40 个随机种子的批量实验：

```bash
node experiments/run_batch.js --seeds 40 --arms 5 --tasks 34
```

输出 per-seed 明细：

```bash
node experiments/run_batch.js --seeds 40 --arms 5 --tasks 34 --rows
```

## Current Results

实验设置：

```text
seeds: 40
arms: 5
tasks: 34
maxTime: 220s
arm model: 2-link planar arm
task type: reach-and-dwell
```

当前结果：

| Metric | greedy | lease-only | price-only | market |
|---|---:|---:|---:|---:|
| completed | 34 | 34 | 34 | 34 |
| completionRate | 1.0 | 1.0 | 1.0 | 1.0 |
| linkConflictEvents | 32.925 | 17.600 | 15.700 | 0.875 |
| linkConflictTime | 26.547 | 27.186 | 15.873 | 3.237 |
| duplicateTargetSteps | 84.375 | 0 | 24.125 | 0 |
| duplicateContentions | 61.325 | 0 | 8.225 | 0 |
| wastedDistance | 1753 | 0 | 443 | 202 |
| waitTime | 0 | 0 | 0 | 32.163 |
| parkingDistance | 0 | 0 | 0 | 5237 |
| score | 2774 | 3032 | 3061 | 2751 |

Interpretation:

- `lease-only` 把 duplicate target chasing 降到 0。
- `price-only` 把 link conflict time 从 26.547 降到 15.873，但仍有重复抢点。
- `market` 把 link conflict time 降到 3.237，并把 duplicate target chasing 降到 0。
- `market` 的代价是更高的 wait time 和 parking distance。
- 当前启发式 score 最高的是 `price-only`，但它不是最安全策略。

## Research Claim

当前不应声称该方法“超过所有传统规划器”。更准确的研究主张是：

> Price is a low-dimensional coordination signal, not a replacement for motion planning. Task leasing removes redundant target contention, link-space pricing reduces geometric interference, and a hard safety layer preserves non-negotiable constraints.

后续要证明的是：

- 在相同计算预算下是否提高 success rate；
- 是否降低 planning time；
- 是否减少 deadlock；
- 随着 arm/task 数量增加，是否比 centralized 或 naive decentralized 方法更 scalable。

## Files

```text
market_sim_core.js        core simulator and strategies
demo/index.html           browser demo
demo/app.js               visualization and interaction logic
demo/styles.css           demo styling
experiments/run_batch.js  batch ablation runner
docs/opening_report.md    opening-report style research writeup
```

## Next Steps

1. 把当前 demo 规范成 RoboBallet-style reaching/parking benchmark。
2. 加入 traditional baselines：
   - centralized greedy assignment + local planner
   - prioritized planning
   - min-cost flow / MILP task allocation
3. 增加 scalability curves：
   - arms 数量变化
   - tasks 数量变化
   - target density 变化
   - online task arrival
4. 增加关键指标：
   - success rate
   - planning time
   - deadlock rate
   - safety intervention count
   - collision / near-miss metrics
5. 将离散 link collision 升级为 swept-link / continuous-time collision checking。
6. 从 2-link planar arm 扩展到 3-link 或 3D robot simulation。
