(function (root, factory) {
  if (typeof module === "object" && module.exports) {
    module.exports = factory();
  } else {
    root.MonetarySim = factory();
  }
})(typeof self !== "undefined" ? self : this, function () {
  "use strict";

  const DEFAULTS = {
    width: 1000,
    height: 660,
    arms: 5,
    tasks: 34,
    seed: 7,
    armModel: "planar2",
    reach: 430,
    link1Ratio: 0.56,
    linkRadius: 13,
    linkSafeDistance: 28,
    linkSlowDistance: 48,
    parkRadiusRatio: 0.36,
    jointCost: 13,
    singularityCost: 2.2,
    safeDistance: 54,
    slowDistance: 86,
    dt: 0.12,
    planEvery: 0.72,
    maxTime: 220,
    gridCols: 30,
    gridRows: 20,
    priceDecay: 0.18,
    conflictPriceBump: 7.5,
    congestionWeight: 7.8,
    motionCost: 0.075,
    dwellCost: 1.1,
    agingRate: 0.36,
    retryBonus: 8,
    abandonPenalty: 14,
    leaseSlack: 2.25,
    commitHorizon: 1.4,
  };

  const ANCHORS = [
    { x: 110, y: 120 },
    { x: 890, y: 120 },
    { x: 110, y: 540 },
    { x: 890, y: 540 },
    { x: 500, y: 72 },
    { x: 500, y: 588 },
    { x: 75, y: 330 },
    { x: 925, y: 330 },
  ];

  const STRATEGY_ORDER = ["greedy", "lease-only", "price-only", "market"];

  const STRATEGIES = {
    greedy: {
      label: "Greedy",
      lease: false,
      price: false,
      targetPrice: false,
      hardSafety: false,
      parking: false,
      replan: false,
    },
    "lease-only": {
      label: "Lease only",
      lease: true,
      price: false,
      targetPrice: false,
      hardSafety: false,
      parking: false,
      replan: false,
    },
    "price-only": {
      label: "Price only",
      lease: false,
      price: true,
      targetPrice: true,
      hardSafety: false,
      parking: false,
      replan: true,
    },
    market: {
      label: "Market",
      lease: true,
      price: true,
      targetPrice: true,
      hardSafety: true,
      parking: true,
      replan: true,
    },
  };

  function strategyFeatures(strategy) {
    return STRATEGIES[strategy] || STRATEGIES.market;
  }

  function mergeConfig(options) {
    return Object.assign({}, DEFAULTS, options || {});
  }

  function rngFromSeed(seed) {
    let t = seed >>> 0;
    return function () {
      t += 0x6d2b79f5;
      let x = t;
      x = Math.imul(x ^ (x >>> 15), x | 1);
      x ^= x + Math.imul(x ^ (x >>> 7), x | 61);
      return ((x ^ (x >>> 14)) >>> 0) / 4294967296;
    };
  }

  function randRange(rng, min, max) {
    return min + (max - min) * rng();
  }

  function randNormalish(rng) {
    return (rng() + rng() + rng() + rng() - 2) / 2;
  }

  function clamp(value, min, max) {
    return Math.max(min, Math.min(max, value));
  }

  function dist(a, b) {
    const dx = a.x - b.x;
    const dy = a.y - b.y;
    return Math.sqrt(dx * dx + dy * dy);
  }

  function lerp(a, b, t) {
    return { x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t };
  }

  function pointKey(cellX, cellY) {
    return cellX + ":" + cellY;
  }

  function deepClone(value) {
    return JSON.parse(JSON.stringify(value));
  }

  function isReachable(arm, point) {
    const d = dist(arm.base, point);
    return d <= arm.reach && d >= arm.minReach;
  }

  function makeArm(id, base, config, rng) {
    const speed = randRange(rng, 116, 148);
    const link1 = config.reach * config.link1Ratio;
    const link2 = config.reach - link1;
    const home = makeParkPoint(id, base, config, link1, link2);
    const arm = {
      id,
      base: { x: base.x, y: base.y },
      home,
      pos: home,
      reach: config.reach,
      minReach: Math.abs(link1 - link2) + 4,
      link1,
      link2,
      linkRadius: config.linkRadius,
      elbowSign: id % 2 === 0 ? 1 : -1,
      angles: [0, 0],
      segments: [],
      speed,
      budget: 120,
      state: "idle",
      targetTaskId: null,
      route: [],
      routeIndex: 0,
      dwellRemaining: 0,
      assignmentDistance: 0,
      assignmentStartedAt: 0,
      waitUntil: 0,
      color: ARM_COLORS[id % ARM_COLORS.length],
    };
    const ik = solveIK(arm, home, null);
    if (ik) {
      arm.angles = ik.angles;
      setArmPose(arm, home, ik.angles);
    }
    return arm;
  }

  const ARM_COLORS = [
    "#2563eb",
    "#dc2626",
    "#059669",
    "#d97706",
    "#7c3aed",
    "#0891b2",
    "#be185d",
    "#4d7c0f",
  ];

  function createScenario(options) {
    const config = mergeConfig(options);
    const rng = rngFromSeed(config.seed);
    const arms = [];
    for (let i = 0; i < config.arms; i += 1) {
      const base = ANCHORS[i] || ringAnchor(i, config.arms, config);
      arms.push(makeArm(i, base, config, rng));
    }

    const tasks = [];
    let attempts = 0;
    while (tasks.length < config.tasks && attempts < config.tasks * 120) {
      attempts += 1;
      const clustered = rng() < 0.62;
      const p = clustered
        ? {
            x: clamp(config.width / 2 + randNormalish(rng) * 310, 95, config.width - 95),
            y: clamp(config.height / 2 + randNormalish(rng) * 220, 82, config.height - 82),
          }
        : {
            x: randRange(rng, 85, config.width - 85),
            y: randRange(rng, 72, config.height - 72),
          };

      const reachableBy = arms.filter((arm) => isReachable(arm, p)).map((arm) => arm.id);
      if (reachableBy.length === 0) continue;

      const dwell = randRange(rng, 1.25, 4.7);
      const nearestBase = Math.min.apply(
        null,
        arms.map((arm) => dist(arm.base, p))
      );
      const centrality =
        1 -
        Math.min(
          1,
          dist(p, { x: config.width / 2, y: config.height / 2 }) /
            Math.max(config.width, config.height)
        );
      tasks.push({
        id: tasks.length,
        x: p.x,
        y: p.y,
        dwell,
        baseValue: Math.round(34 + dwell * 7 + centrality * 20 + rng() * 18 + nearestBase * 0.015),
        state: "open",
        ownerId: null,
        reservedAt: null,
        leaseExpireAt: null,
        startedAt: null,
        doneAt: null,
        retries: 0,
        openSince: 0,
        reachableBy,
      });
    }

    return {
      config,
      arms,
      tasks,
      seed: config.seed,
    };
  }

  function ringAnchor(i, n, config) {
    const angle = (Math.PI * 2 * i) / Math.max(1, n);
    return {
      x: config.width / 2 + Math.cos(angle) * config.width * 0.42,
      y: config.height / 2 + Math.sin(angle) * config.height * 0.38,
    };
  }

  function makeParkPoint(id, base, config, link1, link2) {
    const center = { x: config.width / 2, y: config.height / 2 };
    const out = unitVector(center, base);
    const tangentA = { x: -out.y, y: out.x };
    const tangentB = { x: out.y, y: -out.x };
    const radius = clamp(config.reach * config.parkRadiusRatio, Math.abs(link1 - link2) + 78, config.reach - 52);
    const candidates = [tangentA, tangentB, out].map((direction, index) => {
      const p = {
        x: base.x + direction.x * radius,
        y: base.y + direction.y * radius,
      };
      const margin = 26;
      const outside =
        Math.max(0, margin - p.x) +
        Math.max(0, p.x - (config.width - margin)) +
        Math.max(0, margin - p.y) +
        Math.max(0, p.y - (config.height - margin));
      const preferredSide = index === id % 2 ? -14 : 0;
      return {
        point: p,
        score: outside * 1000 - dist(p, center) * 0.08 + preferredSide,
      };
    });
    candidates.sort((a, b) => a.score - b.score);
    return candidates[0].point;
  }

  class Simulation {
    constructor(options) {
      const opts = options || {};
      this.strategy = opts.strategy || "market";
      this.features = strategyFeatures(this.strategy);
      this.scenario = deepClone(opts.scenario || createScenario(opts));
      this.config = mergeConfig(Object.assign({}, this.scenario.config || {}, opts.config || {}));
      this.time = 0;
      this.nextPlanAt = 0;
      this.done = false;
      this.price = new Float64Array(this.config.gridCols * this.config.gridRows);
      this.activeConflicts = new Set();
      this.lastAuction = [];
      this.lastConflicts = [];
      this.metrics = {
        completed: 0,
        totalReward: 0,
        totalDistance: 0,
        jointTravel: 0,
        wastedDistance: 0,
        waitTime: 0,
        conflictEvents: 0,
        conflictTime: 0,
        linkConflictEvents: 0,
        linkConflictTime: 0,
        duplicateTargetSteps: 0,
        duplicateContentions: 0,
        assignments: 0,
        taskSwitches: 0,
        leaseExpired: 0,
        abandoned: 0,
        safetyStops: 0,
        ikFailures: 0,
        parkingReturns: 0,
        parkingDistance: 0,
        auctions: 0,
        routeReplans: 0,
      };
    }

    get arms() {
      return this.scenario.arms;
    }

    get tasks() {
      return this.scenario.tasks;
    }

    step(dt) {
      if (this.done) return;
      const stepDt = dt || this.config.dt;
      this.time += stepDt;
      this.decayPrices(stepDt);
      this.expireLeases();
      this.releaseInvalidTargets();

      if (this.time >= this.nextPlanAt) {
        this.plan();
        this.nextPlanAt = this.time + this.config.planEvery;
      }

      const speedScale = this.computeSpeedScales(stepDt);
      this.moveArms(stepDt, speedScale);
      this.detectConflicts(stepDt);
      this.markDuplicateTargets();

      if (
        (this.metrics.completed >= this.tasks.length && this.arms.every((arm) => arm.state === "idle")) ||
        this.time >= this.config.maxTime
      ) {
        this.done = true;
      }
    }

    plan() {
      if (this.features.lease) {
        this.marketAuction();
      } else {
        this.greedyPlan();
      }
      if (this.features.replan) this.replanMarketRoutes();
      if (this.features.parking) {
        this.replanReturnRoutes();
        this.parkUnassignedLoitering();
      }
    }

    greedyPlan() {
      const assignments = [];
      for (const arm of this.arms) {
        if (!isAvailableForTask(arm)) continue;
        let best = null;
        for (const task of this.tasks) {
          if (task.state === "done") continue;
          if (!task.reachableBy.includes(arm.id)) continue;
          const routeEval = this.bestRoute(arm, task);
          if (!routeEval || !Number.isFinite(routeEval.cost)) continue;
          const reward = this.taskValue(task);
          const priceCost = this.features.price ? this.localCrowdingCost(task) : 0;
          const targetPenalty = this.features.targetPrice ? this.targetLinkPenalty(arm, task, []) : 0;
          if (!Number.isFinite(targetPenalty)) continue;
          const score = reward - routeEval.cost - task.dwell * this.config.dwellCost - priceCost - targetPenalty;
          if (!best || score > best.score) {
            best = { task, score, routeEval };
          }
        }
        if (best) {
          this.assignArm(arm, best.task, best.routeEval.route, "greedy", best.routeEval);
          assignments.push({ armId: arm.id, taskId: best.task.id, score: best.score });
        }
      }
      this.lastAuction = assignments;
    }

    marketAuction() {
      const idleArms = this.arms.filter((arm) => isAvailableForTask(arm));
      const candidates = [];
      for (const task of this.tasks) {
        if (task.state !== "open") continue;
        for (const arm of idleArms) {
          if (!task.reachableBy.includes(arm.id)) continue;
          const routeEval = this.bestRoute(arm, task);
          if (!routeEval) continue;
          const targetPenalty = this.features.targetPrice ? this.targetLinkPenalty(arm, task, []) : 0;
          if (!Number.isFinite(targetPenalty)) continue;
          const reward = this.taskValue(task);
          const bid =
            reward -
            routeEval.cost -
            task.dwell * this.config.dwellCost -
            (this.features.price ? this.localCrowdingCost(task) : 0) -
            targetPenalty;
          candidates.push({ arm, task, bid, routeEval, reward });
        }
      }

      candidates.sort((a, b) => b.bid - a.bid);
      const usedArms = new Set();
      const usedTasks = new Set();
      const winners = [];
      for (const item of candidates) {
        if (usedArms.has(item.arm.id) || usedTasks.has(item.task.id)) continue;
        const winnerPenalty = this.features.targetPrice ? this.targetLinkPenalty(item.arm, item.task, winners) : 0;
        if (!Number.isFinite(winnerPenalty) || winnerPenalty > 180) continue;
        if (item.bid < -25 && winners.length > 0) continue;
        usedArms.add(item.arm.id);
        usedTasks.add(item.task.id);
        this.assignArm(item.arm, item.task, item.routeEval.route, "market", item.routeEval);
        if (this.features.lease) {
          item.task.state = "reserved";
          item.task.ownerId = item.arm.id;
          item.task.reservedAt = this.time;
          item.task.leaseExpireAt =
            this.time + item.routeEval.length / item.arm.speed * this.config.leaseSlack + item.task.dwell + 3;
        }
        winners.push({
          armId: item.arm.id,
          taskId: item.task.id,
          bid: item.bid,
          value: item.reward,
          cost: item.routeEval.cost,
          pose: poseAtPoint(item.arm, pointOf(item.task)),
        });
      }
      this.lastAuction = winners;
      if (winners.length > 0) this.metrics.auctions += 1;
    }

    parkUnassignedLoitering() {
      for (const arm of this.arms) {
        if (arm.state === "loitering" && arm.targetTaskId === null) {
          this.startReturnToPark(arm);
        }
      }
    }

    replanMarketRoutes() {
      for (const arm of this.arms) {
        if (arm.targetTaskId === null || arm.state === "dwelling") continue;
        if (this.time - arm.assignmentStartedAt < this.config.commitHorizon) continue;
        const task = this.tasks[arm.targetTaskId];
        if (!task || task.state === "done") continue;
        const current = this.routeCost(arm.route, arm.pos, arm).cost;
        const next = this.bestRoute(arm, task);
        if (next && next.cost + 5 < current) {
          arm.route = next.route.slice();
          arm.routeIndex = 0;
          this.metrics.routeReplans += 1;
        }
      }
    }

    replanReturnRoutes() {
      for (const arm of this.arms) {
        if (arm.state !== "returning") continue;
        const current = this.routeCost(arm.route.slice(arm.routeIndex), arm.pos, arm).cost;
        const next = this.bestRouteToPoint(arm, arm.home);
        if (next && Number.isFinite(next.cost) && next.cost + 2 < current) {
          arm.route = next.route.slice();
          arm.routeIndex = 0;
          this.metrics.routeReplans += 1;
        }
      }
    }

    assignArm(arm, task, route, reason, routeEval) {
      if (arm.targetTaskId !== null && arm.targetTaskId !== task.id) {
        this.metrics.taskSwitches += 1;
      }
      arm.targetTaskId = task.id;
      arm.route = route.slice();
      arm.routeIndex = 0;
      arm.state = "moving";
      arm.dwellRemaining = 0;
      arm.assignmentDistance = 0;
      arm.assignmentStartedAt = this.time;
      arm.waitUntil = 0;
      this.metrics.assignments += 1;
      if (reason === "market" && routeEval) {
        arm.budget -= routeEval.cost * 0.04;
      }
    }

    bestRoute(arm, task) {
      return this.bestRouteToPoint(arm, pointOf(task));
    }

    bestRouteToPoint(arm, target) {
      const options = this.routeOptions(arm.pos, target, arm);
      let best = null;
      for (const route of options) {
        const evaled = this.routeCost(route, arm.pos, arm);
        if (!best || evaled.cost < best.cost) {
          best = { route, cost: evaled.cost, length: evaled.length, priceCost: evaled.priceCost };
        }
      }
      return best;
    }

    routeOptions(start, target, arm) {
      const direct = [target];
      const routes = [direct];
      const dx = target.x - start.x;
      const dy = target.y - start.y;
      const len = Math.max(1, Math.sqrt(dx * dx + dy * dy));
      const nx = -dy / len;
      const ny = dx / len;
      const midpoint = lerp(start, target, 0.5);
      const offsets = [92, -92, 158, -158];
      for (const offset of offsets) {
        const via = {
          x: clamp(midpoint.x + nx * offset, 35, this.config.width - 35),
          y: clamp(midpoint.y + ny * offset, 35, this.config.height - 35),
        };
        if (!isReachable(arm, via)) continue;
        routes.push([via, target]);
      }
      for (const route of this.arcRoutesAroundBase(start, target, arm)) {
        routes.push(route);
      }
      return routes.filter((route) => route.every((p) => isReachable(arm, p)));
    }

    arcRoutesAroundBase(start, target, arm) {
      const base = arm.base;
      const radius = clamp(
        Math.max(dist(base, start), dist(base, target), arm.minReach + 95) * 0.82,
        arm.minReach + 75,
        arm.reach - 45
      );
      const startAngle = Math.atan2(start.y - base.y, start.x - base.x);
      const targetAngle = Math.atan2(target.y - base.y, target.x - base.x);
      const delta = angleDelta(startAngle, targetAngle);
      const routes = [];
      const signs = delta >= 0 ? [1, -1] : [-1, 1];
      for (const sign of signs) {
        const midAngle = startAngle + sign * Math.max(0.55, Math.abs(delta) / 2);
        const nearStart = polarPoint(base, radius, startAngle + sign * 0.42);
        const mid = polarPoint(base, radius, midAngle);
        const nearTarget = polarPoint(base, radius, targetAngle - sign * 0.42);
        routes.push([mid, target]);
        routes.push([nearStart, mid, nearTarget, target]);
      }
      return routes;
    }

    routeCost(route, start, arm) {
      let from = start;
      let length = 0;
      let priceCost = 0;
      let jointCost = 0;
      let singularityPenalty = 0;
      let lastAngles = arm.angles ? arm.angles.slice() : null;
      for (const to of route) {
        const segmentLength = dist(from, to);
        length += segmentLength;
        const samples = Math.max(3, Math.ceil(segmentLength / 20));
        for (let i = 1; i <= samples; i += 1) {
          const p = lerp(from, to, i / samples);
          const ik = solveIK(arm, p, lastAngles);
          if (!ik) {
            return {
              length: Infinity,
              priceCost: Infinity,
              jointCost: Infinity,
              cost: Infinity,
            };
          }
          jointCost += lastAngles ? jointDistance(lastAngles, ik.angles) : 0;
          singularityPenalty += 1 / (0.18 + Math.abs(Math.sin(ik.angles[1])));
          priceCost += this.sampleArmFootprintPrice(arm, p, ik.angles);
          lastAngles = ik.angles;
        }
        from = to;
      }
      return {
        length,
        priceCost,
        jointCost,
        cost:
          length * this.config.motionCost +
          jointCost * this.config.jointCost +
          (this.features.price ? priceCost * this.config.congestionWeight : 0) +
          singularityPenalty * this.config.singularityCost,
      };
    }

    sampleArmFootprintPrice(arm, point, angles) {
      const pose = poseForAngles(arm, angles, point);
      let total = 0;
      let count = 0;
      for (const segment of pose.segments) {
        const samples = Math.max(3, Math.ceil(dist(segment.a, segment.b) / 35));
        for (let i = 0; i <= samples; i += 1) {
          const p = lerp(segment.a, segment.b, i / samples);
          total += this.priceAt(p);
          count += 1;
        }
      }
      return total / Math.max(1, count);
    }

    computeSpeedScales(dt) {
      const scales = new Map();
      for (const arm of this.arms) scales.set(arm.id, 1);
      if (!this.features.hardSafety) return scales;

      for (let i = 0; i < this.arms.length; i += 1) {
        for (let j = i + 1; j < this.arms.length; j += 1) {
          const a = this.arms[i];
          const b = this.arms[j];
          if (!isActive(a) || !isActive(b)) continue;
          const clearance = armClearance(a, b);
          if (clearance.distance > this.config.linkSafeDistance) {
            if (clearance.distance <= this.config.linkSlowDistance) {
              this.bumpPrice(clearance.point, this.config.conflictPriceBump * 0.18, 1);
            }
            continue;
          }
          if (a.state === "returning" && b.state === "returning") {
            this.bumpPrice(clearance.point, this.config.conflictPriceBump * 0.25, 1);
            continue;
          }
          const loser = this.safetyLoser(a, b);
          scales.set(loser.id, 0);
          loser.waitUntil = Math.max(loser.waitUntil, this.time + dt);
          this.metrics.safetyStops += 1;
          this.bumpPrice(clearance.point, this.config.conflictPriceBump * 0.35, 1);
        }
      }
      return scales;
    }

    safetyLoser(a, b) {
      if (isActive(a) && !isActive(b)) return a;
      if (!isActive(a) && isActive(b)) return b;
      if (a.state === "returning" && b.state !== "returning") return a;
      if (b.state === "returning" && a.state !== "returning") return b;
      if (a.state === "moving" && b.state === "dwelling") return a;
      if (b.state === "moving" && a.state === "dwelling") return b;
      return this.priority(a) >= this.priority(b) ? b : a;
    }

    priority(arm) {
      if (arm.targetTaskId === null) return 0;
      const task = this.tasks[arm.targetTaskId];
      if (!task) return 0;
      const age = this.time - (task.reservedAt || task.openSince || 0);
      return this.taskValue(task) + age * 0.1 - arm.id * 0.01;
    }

    moveArms(dt, speedScale) {
      for (const arm of this.arms) {
        if (arm.state === "dwelling") {
          arm.dwellRemaining -= dt;
          if (arm.dwellRemaining <= 0) this.finishTask(arm);
          continue;
        }
        if (arm.state !== "moving" && arm.state !== "returning") continue;
        const scale = speedScale.get(arm.id) || 0;
        if (scale <= 0) {
          this.metrics.waitTime += dt;
          continue;
        }
        let budget = arm.speed * dt * scale;
        while (budget > 0 && arm.routeIndex < arm.route.length) {
          const target = arm.route[arm.routeIndex];
          const d = dist(arm.pos, target);
          if (d < 0.0001) {
            arm.routeIndex += 1;
            continue;
          }
          const step = Math.min(d, budget);
          const next = {
            x: arm.pos.x + ((target.x - arm.pos.x) / d) * step,
            y: arm.pos.y + ((target.y - arm.pos.y) / d) * step,
          };
          const ik = solveIK(arm, next, arm.angles);
          if (!ik) {
            this.metrics.ikFailures += 1;
            this.releaseArm(arm, "abandoned");
            break;
          }
          const pose = poseForAngles(arm, ik.angles, next);
          if (this.features.hardSafety && !this.canOccupyPose(arm, pose)) {
            this.metrics.safetyStops += 1;
            this.metrics.waitTime += dt;
            break;
          }
          const previousAngles = arm.angles.slice();
          setArmPose(arm, next, ik.angles);
          const movedJoint = jointDistance(previousAngles, arm.angles);
          budget -= step;
          if (arm.state === "returning") {
            this.metrics.parkingDistance += step;
          } else {
            arm.assignmentDistance += step;
          }
          this.metrics.totalDistance += step;
          this.metrics.jointTravel += movedJoint;
          if (step >= d - 0.0001) {
            arm.routeIndex += 1;
          }
        }
        if (arm.state === "returning" && arm.routeIndex >= arm.route.length) {
          if (dist(arm.pos, arm.home) < 1.5) {
            this.settleParkedArm(arm);
          } else {
            this.startReturnToPark(arm);
          }
        } else if (arm.state === "moving" && arm.routeIndex >= arm.route.length) {
          this.handleArrival(arm);
        }
      }
    }

    canOccupyPose(arm, pose) {
      for (const other of this.arms) {
        if (other.id === arm.id || !isBlocking(other)) continue;
        const clearance = segmentsClearance(pose.segments, other.segments);
        const current = armClearance(arm, other);
        const entersUnsafe = current.distance >= this.config.linkSafeDistance && clearance.distance < this.config.linkSafeDistance;
        const worsensUnsafe =
          current.distance < this.config.linkSafeDistance && clearance.distance < current.distance - 0.5;
        if (entersUnsafe || worsensUnsafe) {
          if (other.state === "loitering") this.startReturnToPark(other);
          if (arm.state === "returning") this.redirectReturningEscape(arm, other);
          this.bumpPrice(clearance.point, this.config.conflictPriceBump * 0.55, 2);
          return false;
        }
      }
      return true;
    }

    redirectReturningEscape(arm, other) {
      const away = unitVector(other.pos, arm.pos);
      const fromBase = unitVector(arm.base, arm.pos);
      const dirs = [
        away,
        { x: -away.y, y: away.x },
        { x: away.y, y: -away.x },
        fromBase,
      ];
      let best = null;
      for (const dir of dirs) {
        for (const radius of [54, 86, 122]) {
          const p = {
            x: clamp(arm.pos.x + dir.x * radius, 26, this.config.width - 26),
            y: clamp(arm.pos.y + dir.y * radius, 26, this.config.height - 26),
          };
          if (!isReachable(arm, p)) continue;
          const pose = poseAtPoint(arm, p);
          if (!pose) continue;
          const clearance = segmentsClearance(pose.segments, other.segments);
          const route = this.routeCost([p], arm.pos, arm);
          if (!Number.isFinite(route.cost)) continue;
          const score = clearance.distance - route.cost * 0.04;
          if (!best || score > best.score) best = { point: p, score };
        }
      }
      if (best) {
        arm.route = [best.point];
        arm.routeIndex = 0;
      }
    }

    handleArrival(arm) {
      const task = this.tasks[arm.targetTaskId];
      if (!task || task.state === "done") {
        this.releaseArm(arm, "wasted");
        return;
      }
      if (this.features.lease) {
        if (task.ownerId === arm.id && (task.state === "reserved" || task.state === "servicing")) {
          task.state = "servicing";
          task.startedAt = task.startedAt == null ? this.time : task.startedAt;
          arm.state = "dwelling";
          arm.dwellRemaining = task.dwell;
        } else {
          this.releaseArm(arm, "abandoned");
        }
        return;
      }

      if (task.state === "open") {
        task.state = "servicing";
        task.ownerId = arm.id;
        task.startedAt = this.time;
        arm.state = "dwelling";
        arm.dwellRemaining = task.dwell;
      } else if (task.state === "servicing" && task.ownerId !== arm.id) {
        this.metrics.duplicateContentions += 1;
        this.releaseArm(arm, "wasted");
      }
    }

    finishTask(arm) {
      const task = this.tasks[arm.targetTaskId];
      if (task && task.state !== "done") {
        task.state = "done";
        task.doneAt = this.time;
        task.ownerId = arm.id;
        this.metrics.completed += 1;
        const reward = this.taskValue(task);
        this.metrics.totalReward += reward;
        arm.budget += reward;
      }
      if (!this.features.parking) {
        this.settleFreeArm(arm);
        return;
      }
      arm.targetTaskId = null;
      arm.route = [];
      arm.routeIndex = 0;
      arm.state = "loitering";
      arm.dwellRemaining = 0;
      arm.assignmentDistance = 0;
      arm.assignmentStartedAt = this.time;
      arm.waitUntil = 0;
    }

    releaseArm(arm, reason) {
      const task = arm.targetTaskId == null ? null : this.tasks[arm.targetTaskId];
      if (reason === "wasted") {
        this.metrics.wastedDistance += arm.assignmentDistance;
      } else if (reason === "abandoned") {
        this.metrics.abandoned += 1;
        this.metrics.wastedDistance += arm.assignmentDistance;
        arm.budget -= this.config.abandonPenalty;
        if (task && task.ownerId === arm.id && task.state === "reserved") {
          task.state = "open";
          task.ownerId = null;
          task.reservedAt = null;
          task.leaseExpireAt = null;
          task.retries += 1;
          task.openSince = this.time;
          task.baseValue += this.config.retryBonus;
        }
      }
      if (this.features.parking) {
        this.startReturnToPark(arm);
      } else {
        this.settleFreeArm(arm);
      }
    }

    startReturnToPark(arm) {
      arm.targetTaskId = null;
      arm.dwellRemaining = 0;
      arm.assignmentDistance = 0;
      arm.assignmentStartedAt = this.time;
      arm.waitUntil = 0;
      if (dist(arm.pos, arm.home) < 1.5) {
        this.settleParkedArm(arm);
        return;
      }
      const routeEval = this.bestRouteToPoint(arm, arm.home);
      if (!routeEval || !Number.isFinite(routeEval.cost)) {
        this.metrics.ikFailures += 1;
        this.settleParkedArm(arm);
        return;
      }
      arm.route = routeEval.route.slice();
      arm.routeIndex = 0;
      arm.state = "returning";
      this.metrics.parkingReturns += 1;
    }

    settleParkedArm(arm) {
      setArmToPoint(arm, arm.home);
      this.settleFreeArm(arm);
    }

    settleFreeArm(arm) {
      arm.targetTaskId = null;
      arm.route = [];
      arm.routeIndex = 0;
      arm.state = "idle";
      arm.dwellRemaining = 0;
      arm.assignmentDistance = 0;
      arm.assignmentStartedAt = this.time;
      arm.waitUntil = 0;
    }

    releaseInvalidTargets() {
      for (const arm of this.arms) {
        if (arm.targetTaskId === null) continue;
        const task = this.tasks[arm.targetTaskId];
        if (!task || task.state !== "done") continue;
        if (arm.state !== "idle") this.releaseArm(arm, "wasted");
      }
    }

    expireLeases() {
      if (!this.features.lease) return;
      for (const task of this.tasks) {
        if (task.state !== "reserved") continue;
        if (task.leaseExpireAt == null || this.time <= task.leaseExpireAt) continue;
        const owner = this.arms.find((arm) => arm.id === task.ownerId);
        if (owner && owner.targetTaskId === task.id) {
          this.releaseArm(owner, "abandoned");
        }
        if (task.state !== "open") {
          task.state = "open";
          task.ownerId = null;
          task.reservedAt = null;
          task.leaseExpireAt = null;
          task.retries += 1;
          task.openSince = this.time;
          task.baseValue += this.config.retryBonus;
        }
        this.metrics.leaseExpired += 1;
      }
    }

    detectConflicts(dt) {
      const nextConflicts = new Set();
      this.lastConflicts = [];
      for (let i = 0; i < this.arms.length; i += 1) {
        for (let j = i + 1; j < this.arms.length; j += 1) {
          const a = this.arms[i];
          const b = this.arms[j];
          if (!isActive(a) || !isActive(b)) continue;
          const clearance = armClearance(a, b);
          const d = clearance.distance;
          if (d >= this.config.linkSafeDistance) continue;
          const key = a.id + "-" + b.id;
          nextConflicts.add(key);
          this.metrics.conflictTime += dt;
          this.metrics.linkConflictTime += dt;
          this.lastConflicts.push({
            a: a.id,
            b: b.id,
            distance: d,
            x: clearance.point.x,
            y: clearance.point.y,
          });
          if (!this.activeConflicts.has(key)) {
            this.metrics.conflictEvents += 1;
            this.metrics.linkConflictEvents += 1;
          }
          this.bumpPrice(clearance.point, this.config.conflictPriceBump, 2);
        }
      }
      this.activeConflicts = nextConflicts;
    }

    markDuplicateTargets() {
      const counts = new Map();
      for (const arm of this.arms) {
        if (arm.targetTaskId === null || arm.state === "idle") continue;
        counts.set(arm.targetTaskId, (counts.get(arm.targetTaskId) || 0) + 1);
      }
      for (const count of counts.values()) {
        if (count > 1) {
          this.metrics.duplicateTargetSteps += 1;
          break;
        }
      }
    }

    taskValue(task) {
      if (!task) return 0;
      if (task.state === "done") return task.baseValue;
      const since = task.openSince == null ? 0 : this.time - task.openSince;
      return task.baseValue + Math.max(0, since) * this.config.agingRate + task.retries * this.config.retryBonus;
    }

    localCrowdingCost(task) {
      const p = pointOf(task);
      return this.priceAt(p) * this.config.congestionWeight * 0.65;
    }

    targetLinkPenalty(arm, task, plannedWinners) {
      const candidate = poseAtPoint(arm, pointOf(task));
      if (!candidate) return Infinity;
      let penalty = 0;
      for (const other of this.arms) {
        if (other.id === arm.id || !isBlocking(other)) continue;
        const otherPose = this.targetPoseForArm(other);
        const clearance = segmentsClearance(candidate.segments, otherPose.segments);
        penalty += linkPenalty(clearance.distance, this.config);
      }
      for (const winner of plannedWinners) {
        if (!winner.pose) continue;
        const clearance = segmentsClearance(candidate.segments, winner.pose.segments);
        penalty += linkPenalty(clearance.distance, this.config) * 1.4;
      }
      return penalty;
    }

    targetPoseForArm(arm) {
      if (arm.targetTaskId !== null) {
        const task = this.tasks[arm.targetTaskId];
        const pose = task ? poseAtPoint(arm, pointOf(task)) : null;
        if (pose) return pose;
      }
      return { segments: arm.segments };
    }

    priceIndex(x, y) {
      const cx = clamp(Math.floor((x / this.config.width) * this.config.gridCols), 0, this.config.gridCols - 1);
      const cy = clamp(Math.floor((y / this.config.height) * this.config.gridRows), 0, this.config.gridRows - 1);
      return cy * this.config.gridCols + cx;
    }

    cellForPoint(p) {
      return {
        x: clamp(Math.floor((p.x / this.config.width) * this.config.gridCols), 0, this.config.gridCols - 1),
        y: clamp(Math.floor((p.y / this.config.height) * this.config.gridRows), 0, this.config.gridRows - 1),
      };
    }

    priceAt(p) {
      return this.price[this.priceIndex(p.x, p.y)] || 0;
    }

    bumpPrice(p, amount, radius) {
      const cell = this.cellForPoint(p);
      const r = radius || 1;
      for (let y = cell.y - r; y <= cell.y + r; y += 1) {
        if (y < 0 || y >= this.config.gridRows) continue;
        for (let x = cell.x - r; x <= cell.x + r; x += 1) {
          if (x < 0 || x >= this.config.gridCols) continue;
          const dd = Math.abs(x - cell.x) + Math.abs(y - cell.y);
          this.price[y * this.config.gridCols + x] += amount / (1 + dd);
        }
      }
    }

    decayPrices(dt) {
      const factor = Math.max(0, 1 - this.config.priceDecay * dt);
      for (let i = 0; i < this.price.length; i += 1) {
        this.price[i] *= factor;
        if (this.price[i] < 0.001) this.price[i] = 0;
      }
    }

    summary() {
      const score =
        this.metrics.completed * 100 +
        this.metrics.totalReward * 0.12 -
        this.metrics.totalDistance * 0.012 -
        this.metrics.jointTravel * 8 -
        this.metrics.wastedDistance * 0.028 -
        this.metrics.conflictTime * 16 -
        this.metrics.waitTime * 2.5 -
        this.metrics.duplicateTargetSteps * 1.6;
      return Object.assign({}, this.metrics, {
        strategy: this.strategy,
        seed: this.scenario.seed,
        time: this.time,
        tasks: this.tasks.length,
        completionRate: this.metrics.completed / Math.max(1, this.tasks.length),
        score,
      });
    }
  }

  function pointOf(task) {
    return { x: task.x, y: task.y };
  }

  function unitVector(from, to) {
    const d = Math.max(0.0001, dist(from, to));
    return { x: (to.x - from.x) / d, y: (to.y - from.y) / d };
  }

  function midpoint(a, b) {
    return { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 };
  }

  function polarPoint(origin, radius, angle) {
    return {
      x: origin.x + Math.cos(angle) * radius,
      y: origin.y + Math.sin(angle) * radius,
    };
  }

  function solveIK(arm, point, fromAngles) {
    const dx = point.x - arm.base.x;
    const dy = point.y - arm.base.y;
    const r2 = dx * dx + dy * dy;
    const r = Math.sqrt(r2);
    if (r > arm.reach + 0.001 || r < arm.minReach - 0.001) return null;

    const l1 = arm.link1;
    const l2 = arm.link2;
    const rawCos = (r2 - l1 * l1 - l2 * l2) / (2 * l1 * l2);
    if (rawCos < -1.0001 || rawCos > 1.0001) return null;
    const cos2 = clamp(rawCos, -1, 1);
    const baseAngle = Math.atan2(dy, dx);
    const signs = fromAngles ? [1, -1] : [arm.elbowSign, -arm.elbowSign];
    let best = null;
    for (const sign of signs) {
      const theta2 = sign * Math.acos(cos2);
      const k1 = l1 + l2 * Math.cos(theta2);
      const k2 = l2 * Math.sin(theta2);
      const theta1 = baseAngle - Math.atan2(k2, k1);
      const angles = [normalizeAngle(theta1), normalizeAngle(theta2)];
      const cost = fromAngles ? jointDistance(fromAngles, angles) : sign === arm.elbowSign ? 0 : 0.2;
      if (!best || cost < best.cost) best = { angles, cost };
    }
    return best;
  }

  function poseForAngles(arm, angles, endOverride) {
    const elbow = {
      x: arm.base.x + Math.cos(angles[0]) * arm.link1,
      y: arm.base.y + Math.sin(angles[0]) * arm.link1,
    };
    const end =
      endOverride || {
        x: elbow.x + Math.cos(angles[0] + angles[1]) * arm.link2,
        y: elbow.y + Math.sin(angles[0] + angles[1]) * arm.link2,
      };
    return {
      elbow,
      end,
      segments: [
        { a: arm.base, b: elbow },
        { a: elbow, b: end },
      ],
    };
  }

  function setArmPose(arm, point, angles) {
    const pose = poseForAngles(arm, angles, point);
    arm.angles = angles.slice();
    arm.pos = { x: pose.end.x, y: pose.end.y };
    arm.elbow = pose.elbow;
    arm.segments = pose.segments;
  }

  function setArmToPoint(arm, point) {
    const ik = solveIK(arm, point, arm.angles);
    if (!ik) return false;
    setArmPose(arm, point, ik.angles);
    return true;
  }

  function poseAtPoint(arm, point) {
    const ik = solveIK(arm, point, arm.angles);
    if (!ik) return null;
    return poseForAngles(arm, ik.angles, point);
  }

  function normalizeAngle(angle) {
    let a = angle;
    while (a <= -Math.PI) a += Math.PI * 2;
    while (a > Math.PI) a -= Math.PI * 2;
    return a;
  }

  function angleDelta(a, b) {
    return normalizeAngle(b - a);
  }

  function jointDistance(fromAngles, toAngles) {
    return Math.abs(angleDelta(fromAngles[0], toAngles[0])) + Math.abs(angleDelta(fromAngles[1], toAngles[1]));
  }

  function armClearance(a, b) {
    return segmentsClearance(a.segments, b.segments);
  }

  function segmentsClearance(segmentsA, segmentsB) {
    let best = null;
    for (const segA of segmentsA) {
      for (const segB of segmentsB) {
        const hit = segmentClearance(segA, segB);
        if (!best || hit.distance < best.distance) best = hit;
      }
    }
    return best || { distance: Infinity, point: { x: 0, y: 0 } };
  }

  function linkPenalty(clearance, config) {
    if (clearance < config.linkSafeDistance) {
      return 260 + (config.linkSafeDistance - clearance) * 8;
    }
    if (clearance < config.linkSlowDistance) {
      return (config.linkSlowDistance - clearance) * 3.5;
    }
    return 0;
  }

  function segmentClearance(a, b) {
    if (segmentsIntersect(a.a, a.b, b.a, b.b)) {
      return { distance: 0, point: midpoint(segmentMidpoint(a), segmentMidpoint(b)) };
    }
    const candidates = [
      pointToSegmentClearance(a.a, b),
      pointToSegmentClearance(a.b, b),
      pointToSegmentClearance(b.a, a),
      pointToSegmentClearance(b.b, a),
    ];
    let best = candidates[0];
    for (let i = 1; i < candidates.length; i += 1) {
      if (candidates[i].distance < best.distance) best = candidates[i];
    }
    return best;
  }

  function pointToSegmentClearance(point, segment) {
    const vx = segment.b.x - segment.a.x;
    const vy = segment.b.y - segment.a.y;
    const len2 = vx * vx + vy * vy;
    const t =
      len2 <= 0
        ? 0
        : clamp(((point.x - segment.a.x) * vx + (point.y - segment.a.y) * vy) / len2, 0, 1);
    const closest = {
      x: segment.a.x + vx * t,
      y: segment.a.y + vy * t,
    };
    return { distance: dist(point, closest), point: midpoint(point, closest) };
  }

  function segmentMidpoint(segment) {
    return midpoint(segment.a, segment.b);
  }

  function segmentsIntersect(a, b, c, d) {
    const o1 = orientation(a, b, c);
    const o2 = orientation(a, b, d);
    const o3 = orientation(c, d, a);
    const o4 = orientation(c, d, b);
    if (o1 !== o2 && o3 !== o4) return true;
    return (
      (o1 === 0 && onSegment(a, c, b)) ||
      (o2 === 0 && onSegment(a, d, b)) ||
      (o3 === 0 && onSegment(c, a, d)) ||
      (o4 === 0 && onSegment(c, b, d))
    );
  }

  function orientation(a, b, c) {
    const value = (b.y - a.y) * (c.x - b.x) - (b.x - a.x) * (c.y - b.y);
    if (Math.abs(value) < 0.000001) return 0;
    return value > 0 ? 1 : 2;
  }

  function onSegment(a, b, c) {
    return (
      b.x <= Math.max(a.x, c.x) + 0.000001 &&
      b.x + 0.000001 >= Math.min(a.x, c.x) &&
      b.y <= Math.max(a.y, c.y) + 0.000001 &&
      b.y + 0.000001 >= Math.min(a.y, c.y)
    );
  }

  function isActive(arm) {
    return arm.state === "moving" || arm.state === "dwelling" || arm.state === "returning";
  }

  function isBlocking(arm) {
    return arm.state === "moving" || arm.state === "dwelling" || arm.state === "returning" || arm.state === "loitering";
  }

  function isAvailableForTask(arm) {
    return (arm.state === "idle" || arm.state === "loitering") && arm.targetTaskId === null;
  }

  function runOnce(options) {
    const opts = options || {};
    const scenario = opts.scenario || createScenario(opts);
    const sim = new Simulation({
      scenario,
      strategy: opts.strategy || "market",
      config: opts.config || {},
    });
    const dt = sim.config.dt;
    while (!sim.done) sim.step(dt);
    return sim.summary();
  }

  function runPair(options) {
    const result = runStrategies(options);
    return {
      greedy: result.greedy,
      market: result.market,
    };
  }

  function runStrategies(options) {
    const scenario = createScenario(options || {});
    const result = {};
    for (const strategy of STRATEGY_ORDER) {
      result[strategy] = runOnce({ scenario, strategy, config: (options || {}).config });
    }
    return result;
  }

  function runBatch(options) {
    const opts = Object.assign({ seeds: 30, seedStart: 1 }, options || {});
    const rows = [];
    for (let k = 0; k < opts.seeds; k += 1) {
      const seed = opts.seedStart + k;
      const result = runStrategies(Object.assign({}, opts, { seed }));
      rows.push(Object.assign({ seed }, result));
    }
    return {
      rows,
      aggregate: aggregatePairs(rows),
    };
  }

  function aggregatePairs(rows) {
    const fields = [
      "completed",
      "completionRate",
      "time",
      "conflictEvents",
      "conflictTime",
      "linkConflictEvents",
      "linkConflictTime",
      "duplicateTargetSteps",
      "duplicateContentions",
      "wastedDistance",
      "totalDistance",
      "jointTravel",
      "waitTime",
      "ikFailures",
      "parkingReturns",
      "parkingDistance",
      "score",
    ];
    const result = {};
    for (const strategy of STRATEGY_ORDER) {
      result[strategy] = {};
      for (const field of fields) {
        const values = rows.map((row) => row[strategy][field]);
        result[strategy][field] = mean(values);
      }
    }
    result.delta = {};
    for (const field of fields) {
      result.delta[field] = result.market[field] - result.greedy[field];
    }
    return result;
  }

  function mean(values) {
    if (!values.length) return 0;
    return values.reduce((a, b) => a + b, 0) / values.length;
  }

  return {
    DEFAULTS,
    STRATEGIES,
    STRATEGY_ORDER,
    createScenario,
    Simulation,
    runOnce,
    runPair,
    runStrategies,
    runBatch,
    dist,
  };
});
