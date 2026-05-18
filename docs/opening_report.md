# 基于内部货币机制的多机械臂空间时间协调研究开题报告草稿

日期：2026-05-18  
项目阶段：早期概念验证与仿真实验

## 1. 研究题目

基于任务租约与空间价格场的多机械臂 Reach-and-Dwell 任务协调方法研究

英文暂定题目：

**Market-Based Coordination for Multi-Arm Reach-and-Dwell Tasks via Task Leasing and Link-Space Pricing**

## 2. 研究背景与动机

多机械臂系统在工业装配、实验室自动化、仓储分拣和多机器人协同操作中具有重要应用价值。与单机械臂相比，多机械臂可以并行完成多个空间任务，提高吞吐量，并在复杂操作中形成协同。然而，多机械臂协调也带来了显著的计算和控制难题。

传统方法通常将多个机械臂的状态组合到一个联合空间中进行规划或优化。若每条机械臂有若干自由度，则联合状态维度随机械臂数量线性增加，但搜索空间、碰撞约束和时序组合复杂度会快速膨胀。当任务数量较多、任务持续到达、目标点需要停留时长，且多条机械臂位于同一工作空间时，集中式全局优化方法往往难以实时运行。

本研究尝试引入“货币/市场机制”作为多机械臂协调的启发式框架。其核心思想不是用货币替代底层控制或安全约束，而是把任务所有权、空间拥堵、连杆冲突和完成后占位等协调问题转化为可解释的局部决策信号。机械臂不直接求解完整联合规划，而是在任务租约和空间价格场的引导下进行局部规划，并通过硬安全过滤器保证不可违反的几何约束。

## 2.1 研究定位

本研究应收敛为一个 **multi-arm motion planning / coordination** 问题，而不是单纯讨论“货币机制”本身。具体而言，在一个共享且有限的工作空间中，每条机械臂被视为一个 agent。每个 agent 需要到达并在 assigned 或可选择的 target 上停留，同时满足以下条件：

- 不能与其他机械臂发生碰撞；
- 不能违反 IK 可达性、关节限制、速度限制等硬约束；
- 需要在有限计算预算下完成任务选择、路径选择和冲突规避；
- 需要在机械臂数量和任务数量增加时保持可扩展性。

在该问题中，价格机制不是 motion planner 的替代品，而是一种低维 coordination signal。它用于压缩 congestion、resource scarcity 和 conflict 信息，帮助各个机械臂更快做出 task/motion choice。底层仍然依赖 collision checker、hard safety layer 或未来更严格的控制屏障/速度缩放机制来保证硬约束。

因此，本研究真正希望证明的不是“货币机制本身有趣”，而是：

> 在多机械臂共享空间规划中，market-like price heuristic 能否在相同计算预算下提高 success rate、降低 planning time、减少 deadlock，并且随着 arm/task 数量增加，相比 centralized 或 naive decentralized 方法具有更好的 scalability。

当前二维 2-link 原型已经显示出初步正信号，后续应将其规范化为类似 RoboBallet-style reaching/parking benchmark 的系统实验，以便进行可复现、可扩展的对照评估。

## 3. 问题定义

本阶段聚焦一个简化但具有代表性的任务：

多个固定基座的机械臂位于同一二维工作空间中，系统中存在一组待访问目标点。每个目标点具有：

- 空间位置；
- 所需停留时长；
- 基础任务收益；
- 可达机械臂集合。

每条机械臂需要从当前位置出发，到达某个任务点并停留指定时间，然后继续完成其他任务或撤回到不妨碍他人的 parking pose。研究目标是在保证几何安全的前提下，提高任务完成率，减少重复抢点、无效移动和连杆冲突。

当前原型使用 2-link planar arm 近似机械臂。每条机械臂具有：

- 固定基座；
- 两段连杆；
- 逆运动学求解；
- 连杆级碰撞检测；
- 任务完成后的 parking/撤回行为。

## 4. 核心研究问题

本研究希望回答以下问题：

1. 任务租约是否能够消除多机械臂对同一目标点的重复竞争？
2. 空间价格场是否能够降低连杆之间的几何冲突？
3. 将租约、价格、硬安全过滤和 parking 策略组合后，是否能够形成一种可解释且可扩展的多机械臂协调机制？
4. 在相同计算预算下，market-like price heuristic 是否能够提高 success rate、降低 planning time、减少 deadlock？
5. 与传统集中式或优先级规划方法相比，该方法是否能在在线任务、多臂数量增加、实时重规划场景中获得更好的计算效率或协调稳定性？

## 5. 方法设计

### 5.1 任务租约

每个任务点被建模为可独占的服务合约。市场策略中，任务点状态包括：

```text
open       尚未分配
reserved   已被某条臂预定
servicing  正在执行停留
done       已完成
```

当某条机械臂获得任务租约后，其他机械臂不能再服务该任务点，除非租约超时释放。该机制主要解决“多个臂同时抢一个点”的问题。

### 5.2 空间价格场

工作空间被离散为网格。若某些区域发生连杆接近或冲突风险，该区域价格上升；价格会随时间衰减。机械臂在候选路径和目标姿态评估时，会把经过高价格区域视为额外成本。

价格场的作用不是保证安全，而是作为分布式协调信号，引导机械臂避开拥堵区域或冲突姿态。

### 5.3 任务投标与局部规划

每条可用机械臂对任务进行局部评估。当前使用的收益形式为：

```text
bid =
任务收益
- 路径运动成本
- 关节运动成本
- 停留时间成本
- 空间价格成本
- 目标姿态连杆冲突惩罚
```

任务分配给净收益较高的机械臂。该过程避免了完整联合空间搜索，而是将协调压力压缩为任务租约和空间价格。

### 5.4 硬安全过滤器

价格机制不能替代安全约束。当前 market 策略中，逆运动学可达性和连杆安全距离作为硬执行门槛：

- 如果目标点 IK 不可达，则该动作不可执行；
- 如果下一步会进入或加剧不安全连杆距离，则机械臂停止；
- 若 returning 过程中卡住，会先尝试 escape waypoint，再重新规划回 parking pose。

这使得“安全”不再只是一个可被高奖励覆盖的软成本。

### 5.5 Parking 与完成后撤回

完成任务后，机械臂如果停留在目标点附近，可能会阻塞其他机械臂。因此当前 market 策略加入了 parking 机制：

- 完成任务后先进入可再分配的 loitering 状态；
- 若下一轮没有被分配新任务，则撤回到各自的 parking pose；
- 撤回路径也经过 IK 与连杆安全检查。

## 6. 已实现实验系统

当前已实现一个轻量级仿真与可视化系统，位于项目目录：

```text
market_sim_core.js        核心仿真器
demo/index.html           浏览器可视化 demo
demo/app.js               demo 交互与绘制逻辑
experiments/run_batch.js  批量实验脚本
README.md                 运行说明
```

浏览器 demo：

```text
http://localhost:8787/demo/
```

批量实验命令：

```bash
node experiments/run_batch.js --seeds 40 --arms 5 --tasks 34
```

## 7. Ablation Study 设计

为了避免只证明“market 比 naive greedy 好”，当前系统拆分了四种策略：

| 策略 | 任务租约 | 空间价格 | 硬安全 | Parking | 目的 |
|---|---:|---:|---:|---:|---|
| greedy | 否 | 否 | 否 | 否 | 基础贪心对照 |
| lease-only | 是 | 否 | 否 | 否 | 验证租约是否解决抢点 |
| price-only | 否 | 是 | 否 | 否 | 验证价格场是否降低冲突 |
| market | 是 | 是 | 是 | 是 | 验证完整安全协调机制 |

## 8. 初步实验结果

实验设置：

```text
随机种子数：40
机械臂数量：5
任务数量：34
机械臂模型：2-link planar arm
任务类型：reach-and-dwell
最大仿真时间：220s
```

关键结果如下：

| 指标 | greedy | lease-only | price-only | market |
|---|---:|---:|---:|---:|
| completed | 34 | 34 | 34 | 34 |
| duplicateTargetSteps | 84.375 | 0 | 24.125 | 0 |
| duplicateContentions | 61.325 | 0 | 8.225 | 0 |
| linkConflictTime | 26.547 | 27.186 | 15.873 | 3.237 |
| linkConflictEvents | 32.925 | 17.600 | 15.700 | 0.875 |
| wastedDistance | 1753 | 0 | 443 | 202 |
| waitTime | 0 | 0 | 0 | 32.163 |
| parkingDistance | 0 | 0 | 0 | 5237 |
| score | 2774 | 3032 | 3061 | 2751 |

## 9. 结果分析

### 9.1 任务租约主要解决抢点

`lease-only` 将 duplicateTargetSteps 从 84.375 降低到 0，duplicateContentions 从 61.325 降低到 0。这说明任务租约非常有效地解决了多个机械臂同时追逐同一目标点的问题。

同时，`lease-only` 的 wastedDistance 也降为 0。这是因为独占任务分配避免了机械臂到达后发现任务已被他人完成的情况。

### 9.2 空间价格场主要降低连杆冲突

`price-only` 将 linkConflictTime 从 26.547 降低到 15.873，说明空间价格场和目标姿态惩罚能够缓解连杆冲突。但由于它不具备任务独占机制，duplicateTargetSteps 仍为 24.125。

因此，价格场能改善几何协调，但不能单独解决任务所有权问题。

### 9.3 完整 market 策略最安全，但代价更高

`market` 将 linkConflictTime 降到 3.237，将 linkConflictEvents 降到 0.875，同时保持 duplicateTargetSteps 为 0。这说明租约、价格场、硬安全过滤器和 parking 策略组合后，能够显著提升系统安全性与协调稳定性。

但 market 的代价是 waitTime 与 parkingDistance 明显上升。这是因为硬安全过滤器会阻止危险动作，而 parking 会增加撤回路径。因此，market 并不一定在吞吐或综合分上最优，但它是当前最安全、最可解释的策略。

### 9.4 当前综合分最高的是 price-only，但它不是最安全

当前 score 中，price-only 得分最高。这说明如果目标偏向吞吐和较低路径成本，price-only 可能是更高效的启发式。然而，price-only 仍存在重复抢点和较高冲突风险。

因此，论文中不应简单宣称“market 全面优于其他策略”，而应强调不同机制的作用分解：

```text
租约解决任务所有权；
价格场降低空间冲突；
硬安全过滤器兜底不可违反约束；
parking 解决完成后占位问题。
```

## 10. 论文讨论重点

本研究的核心主张应是：

> 货币机制是一种可解释的分布式协调层，而不是底层运动规划或安全控制的替代品。

可以进一步表述为：

> For multi-arm reach-and-dwell tasks, task leasing eliminates redundant competition, while link-space pricing reduces geometric interference. Combining both with a hard safety filter yields a safer decentralized coordinator, at the cost of increased waiting and retreat motion.

论文讨论应避免过早声称“超过所有传统方法”。当前结果支持的结论是：

- 相比 naive greedy，市场机制显著降低重复抢点和连杆冲突；
- ablation 表明不同货币机制组件具有明确、可解释的功能分工；
- 完整 market 策略安全性最好，但需要承担等待和 parking 成本；
- 方法更适合在线、多任务、多机械臂、需要实时重规划的场景，而不是小规模离线全局最优问题。

## 11. 与传统方法的关系

传统集中式方法在小规模、离线、模型准确的情况下通常更接近全局最优。本研究的潜在优势不在于单次小规模最优性，而在于：

- 分布式局部决策；
- 在线重规划能力；
- 对任务持续到达的适应性；
- 可解释的协调信号；
- 随机械臂数量增加时更好的计算可扩展性潜力。

后续若要证明“超过传统方法”，需要加入更强 baseline，例如：

1. centralized greedy assignment + local planner；
2. prioritized planning；
3. min-cost flow 或 MILP task allocation；
4. CBS / SIPP 类多智能体路径规划变体；
5. 机械臂场景下的 prioritized arm planning。

## 12. 当前局限

当前系统仍处于概念验证阶段，主要局限包括：

- 仅使用 2D 2-link planar arm，尚未扩展到 3D 机械臂；
- 碰撞检测为离散 step 检查，尚未实现连续时间 swept-volume 检查；
- 未包含真实动力学、力矩限制、速度限制和控制器误差；
- 当前任务仅为 reach-and-dwell，没有姿态约束、抓取约束或接触动力学；
- score 是启发式指标，尚需根据研究目标重新定义；
- 还缺少与传统规划方法的系统对照。

## 13. 后续研究计划

### 阶段一：完善仿真实验

- 加入 prioritized planning baseline；
- 将当前 demo 规范成 RoboBallet-style reaching/parking benchmark；
- 加入 lease-only、price-only、market 在更多任务密度和机械臂数量下的曲线实验；
- 记录 success rate、planning time、deadlock rate、collision/safety intervention、scalability curve；
- 统计不同任务密度下的完成率、冲突时间、等待时间和计算耗时；
- 增加随机任务持续到达的在线实验。

### 阶段二：加强安全建模

- 将离散碰撞检测升级为 swept-link / swept-volume 检查；
- 加入 joint velocity limit；
- 加入简单动力学或速度控制层；
- 将 hard safety filter 从启发式停止改为更接近 CBF 或 velocity scaling 的控制形式。

### 阶段三：提升机械臂真实度

- 从 2-link 升级到 3-link planar arm；
- 加入末端姿态约束；
- 扩展到 2.5D 或 3D voxel-time price field；
- 对接真实机器人仿真环境，如 PyBullet、MuJoCo 或 Isaac Sim。

### 阶段四：论文实验与写作

- 明确 comparison baselines；
- 固定实验指标；
- 做 scalability 曲线；
- 分析 market 机制的计算复杂度；
- 写作 introduction、method、experiment 和 discussion。

## 14. 预期创新点

1. 将多机械臂 reach-and-dwell 协调问题拆分为任务所有权、空间拥堵、安全过滤和完成后撤回四类机制。
2. 使用任务租约解决多机械臂重复抢点问题。
3. 使用 link-space price field 表达机械臂连杆级空间拥堵。
4. 将货币机制定位为可解释的分布式协调层，并与硬安全过滤器组合，而不是用软奖励替代安全约束。
5. 通过 ablation study 证明不同机制组件的作用分工。

## 15. 小结

当前初步实验表明，货币化协调框架在多机械臂 reach-and-dwell 任务中具有研究潜力。任务租约能够直接消除重复抢点，空间价格场能够降低连杆冲突，完整 market 策略在安全性方面表现最佳。与此同时，完整策略也引入了等待和撤回成本，说明安全与吞吐之间存在明确 trade-off。

因此，本研究后续应重点转向两个方向：

1. 与传统规划方法进行严格 baseline 对比；
2. 将当前离散几何原型升级为更接近真实机械臂的连续安全控制框架。

这将决定该方法能否从一个有效 demo 推进为具有论文价值的多机械臂协调方法。
