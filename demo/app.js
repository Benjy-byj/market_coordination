(function () {
  "use strict";

  const Sim = window.MonetarySim;
  const canvas = document.getElementById("canvas");
  const ctx = canvas.getContext("2d");
  const strategyEl = document.getElementById("strategy");
  const seedEl = document.getElementById("seed");
  const armsEl = document.getElementById("arms");
  const tasksEl = document.getElementById("tasks");
  const speedEl = document.getElementById("speed");
  const heatmapEl = document.getElementById("heatmap");
  const playEl = document.getElementById("play");
  const stepEl = document.getElementById("step");
  const resetEl = document.getElementById("reset");
  const abEl = document.getElementById("ab");
  const metricsEl = document.getElementById("metrics");
  const auctionEl = document.getElementById("auction");
  const abResultEl = document.getElementById("abResult");

  let scenario = null;
  let sim = null;
  let playing = true;
  let lastFrame = performance.now();
  let accumulator = 0;

  function currentOptions() {
    return {
      seed: Number(seedEl.value) || 1,
      arms: clampInt(Number(armsEl.value) || 5, 2, 8),
      tasks: clampInt(Number(tasksEl.value) || 34, 8, 80),
    };
  }

  function reset() {
    const options = currentOptions();
    scenario = Sim.createScenario(options);
    sim = new Sim.Simulation({
      scenario,
      strategy: strategyEl.value,
    });
    accumulator = 0;
    resizeCanvas();
    draw();
    updatePanels();
  }

  function resizeCanvas() {
    const rect = canvas.getBoundingClientRect();
    const dpr = Math.max(1, Math.min(2, window.devicePixelRatio || 1));
    canvas.width = Math.round(rect.width * dpr);
    canvas.height = Math.round((rect.width * sim.config.height / sim.config.width) * dpr);
    canvas.style.height = rect.width * sim.config.height / sim.config.width + "px";
    ctx.setTransform(
      canvas.width / sim.config.width,
      0,
      0,
      canvas.height / sim.config.height,
      0,
      0
    );
  }

  function frame(now) {
    const elapsed = Math.min(0.08, (now - lastFrame) / 1000);
    lastFrame = now;
    if (playing && sim && !sim.done) {
      const speed = Number(speedEl.value) || 1;
      accumulator += elapsed * speed;
      let guard = 0;
      while (accumulator >= sim.config.dt && guard < 80) {
        sim.step(sim.config.dt);
        accumulator -= sim.config.dt;
        guard += 1;
      }
    }
    draw();
    updatePanels();
    requestAnimationFrame(frame);
  }

  function draw() {
    if (!sim) return;
    const w = sim.config.width;
    const h = sim.config.height;
    ctx.clearRect(0, 0, w, h);
    drawBackground(w, h);
    if (heatmapEl.checked) drawHeatmap();
    drawReach();
    drawRoutes();
    drawTasks();
    drawArms();
    drawConflicts();
    drawFooter();
  }

  function drawBackground(w, h) {
    ctx.fillStyle = "#f8fafc";
    ctx.fillRect(0, 0, w, h);
    ctx.strokeStyle = "#e6ebf2";
    ctx.lineWidth = 1;
    for (let x = 0; x <= w; x += 50) {
      ctx.beginPath();
      ctx.moveTo(x, 0);
      ctx.lineTo(x, h);
      ctx.stroke();
    }
    for (let y = 0; y <= h; y += 50) {
      ctx.beginPath();
      ctx.moveTo(0, y);
      ctx.lineTo(w, y);
      ctx.stroke();
    }
  }

  function drawHeatmap() {
    const cols = sim.config.gridCols;
    const rows = sim.config.gridRows;
    const cw = sim.config.width / cols;
    const ch = sim.config.height / rows;
    for (let y = 0; y < rows; y += 1) {
      for (let x = 0; x < cols; x += 1) {
        const value = sim.price[y * cols + x];
        if (value <= 0.01) continue;
        const alpha = Math.min(0.5, value / 55);
        ctx.fillStyle = "rgba(220, 38, 38, " + alpha.toFixed(3) + ")";
        ctx.fillRect(x * cw, y * ch, cw, ch);
      }
    }
  }

  function drawReach() {
    ctx.save();
    ctx.setLineDash([7, 9]);
    for (const arm of sim.arms) {
      ctx.strokeStyle = hexToRgba(arm.color, 0.22);
      ctx.lineWidth = 1.2;
      ctx.beginPath();
      ctx.arc(arm.base.x, arm.base.y, arm.reach, 0, Math.PI * 2);
      ctx.stroke();
    }
    ctx.restore();
  }

  function drawRoutes() {
    ctx.save();
    ctx.lineWidth = 2.2;
    ctx.setLineDash([8, 7]);
    for (const arm of sim.arms) {
      if (!arm.route.length || arm.state === "idle") continue;
      ctx.strokeStyle = hexToRgba(arm.color, 0.55);
      ctx.beginPath();
      ctx.moveTo(arm.pos.x, arm.pos.y);
      for (let i = arm.routeIndex; i < arm.route.length; i += 1) {
        ctx.lineTo(arm.route[i].x, arm.route[i].y);
      }
      ctx.stroke();
    }
    ctx.restore();
  }

  function drawTasks() {
    for (const task of sim.tasks) {
      const x = task.x;
      const y = task.y;
      let fill = "#f59e0b";
      let stroke = "#92400e";
      let alpha = 1;
      if (task.state === "reserved") {
        fill = "#60a5fa";
        stroke = "#1d4ed8";
      } else if (task.state === "servicing") {
        fill = "#34d399";
        stroke = "#047857";
      } else if (task.state === "done") {
        fill = "#cbd5e1";
        stroke = "#64748b";
        alpha = 0.62;
      }

      ctx.save();
      ctx.globalAlpha = alpha;
      ctx.fillStyle = fill;
      ctx.strokeStyle = stroke;
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.arc(x, y, 8 + Math.min(8, task.dwell), 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
      ctx.restore();

      if (task.state === "servicing") {
        const owner = sim.arms.find((arm) => arm.id === task.ownerId);
        const dwellLeft = owner ? Math.max(0, owner.dwellRemaining) : 0;
        const pct = 1 - dwellLeft / Math.max(0.001, task.dwell);
        ctx.strokeStyle = "#047857";
        ctx.lineWidth = 3;
        ctx.beginPath();
        ctx.arc(x, y, 20, -Math.PI / 2, -Math.PI / 2 + pct * Math.PI * 2);
        ctx.stroke();
      }
    }
  }

  function drawArms() {
    for (const arm of sim.arms) {
      ctx.lineCap = "round";
      ctx.lineJoin = "round";
      const activeAlpha = arm.state === "idle" ? 0.5 : 0.95;
      ctx.lineWidth = arm.linkRadius * 1.9;
      ctx.strokeStyle = hexToRgba(arm.color, activeAlpha * 0.23);
      for (const segment of arm.segments) {
        ctx.beginPath();
        ctx.moveTo(segment.a.x, segment.a.y);
        ctx.lineTo(segment.b.x, segment.b.y);
        ctx.stroke();
      }

      ctx.lineWidth = 4;
      ctx.strokeStyle = hexToRgba(arm.color, activeAlpha);
      for (const segment of arm.segments) {
        ctx.beginPath();
        ctx.moveTo(segment.a.x, segment.a.y);
        ctx.lineTo(segment.b.x, segment.b.y);
        ctx.stroke();
      }

      ctx.fillStyle = "#ffffff";
      ctx.strokeStyle = arm.color;
      ctx.lineWidth = 3;
      ctx.beginPath();
      ctx.arc(arm.base.x, arm.base.y, 11, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();

      if (arm.elbow) {
        ctx.fillStyle = "#ffffff";
        ctx.strokeStyle = arm.color;
        ctx.lineWidth = 2;
        ctx.beginPath();
        ctx.arc(arm.elbow.x, arm.elbow.y, 7, 0, Math.PI * 2);
        ctx.fill();
        ctx.stroke();
      }

      ctx.fillStyle = arm.color;
      ctx.beginPath();
      ctx.arc(arm.pos.x, arm.pos.y, arm.state === "dwelling" ? 10 : 7, 0, Math.PI * 2);
      ctx.fill();

      if (arm.targetTaskId !== null) {
        ctx.fillStyle = "#0f172a";
        ctx.font = "bold 11px Inter, system-ui, sans-serif";
        ctx.fillText("A" + arm.id + " T" + arm.targetTaskId, arm.pos.x + 10, arm.pos.y - 10);
      } else if (arm.state === "returning") {
        ctx.fillStyle = "#475569";
        ctx.font = "bold 11px Inter, system-ui, sans-serif";
        ctx.fillText("A" + arm.id + " park", arm.pos.x + 10, arm.pos.y - 10);
      }
    }
  }

  function drawConflicts() {
    for (const c of sim.lastConflicts) {
      ctx.strokeStyle = "rgba(220, 38, 38, 0.92)";
      ctx.lineWidth = 3;
      ctx.beginPath();
      ctx.arc(c.x, c.y, 24, 0, Math.PI * 2);
      ctx.stroke();
    }
  }

  function drawFooter() {
    ctx.fillStyle = "rgba(15, 23, 42, 0.76)";
    ctx.font = "bold 12px Inter, system-ui, sans-serif";
    ctx.fillText(
      sim.strategy + " | t=" + sim.time.toFixed(1) + "s | " + sim.metrics.completed + "/" + sim.tasks.length,
      16,
      sim.config.height - 16
    );
  }

  function updatePanels() {
    if (!sim) return;
    const summary = sim.summary();
    const metrics = [
      ["Time", summary.time.toFixed(1) + "s"],
      ["Done", summary.completed + "/" + summary.tasks],
      ["Conflicts", summary.conflictEvents],
      ["Conflict sec", summary.conflictTime.toFixed(1)],
      ["Duplicate", summary.duplicateTargetSteps],
      ["Wasted px", Math.round(summary.wastedDistance)],
      ["Joint rad", summary.jointTravel.toFixed(1)],
      ["Park px", Math.round(summary.parkingDistance)],
      ["Score", Math.round(summary.score)],
    ];
    metricsEl.innerHTML = metrics
      .map((item) => '<div class="metric"><span>' + item[0] + "</span><strong>" + item[1] + "</strong></div>")
      .join("");

    if (!sim.lastAuction.length) {
      auctionEl.innerHTML = '<div class="row"><span>No active bids</span><span>-</span></div>';
    } else {
      auctionEl.innerHTML = sim.lastAuction
        .slice(0, 7)
        .map(function (item) {
          const score = item.bid == null ? item.score : item.bid;
          return (
            '<div class="row"><span>A' +
            item.armId +
            " -> T" +
            item.taskId +
            '</span><span>' +
            score.toFixed(1) +
            "</span></div>"
          );
        })
        .join("");
    }
  }

  function runAB() {
    const opts = currentOptions();
    abResultEl.textContent = "Running...";
    setTimeout(function () {
      const result = Sim.runBatch({
        seedStart: opts.seed,
        seeds: 24,
        arms: opts.arms,
        tasks: opts.tasks,
      }).aggregate;
      const rows = [
        ["Done", "completed"],
        ["Link sec", "linkConflictTime"],
        ["Duplicate", "duplicateTargetSteps"],
        ["Wasted px", "wastedDistance"],
        ["Wait", "waitTime"],
        ["Park px", "parkingDistance"],
        ["Score", "score"],
      ];
      abResultEl.innerHTML = rows
        .map(function (row) {
          const field = row[1];
          const values = Sim.STRATEGY_ORDER.map(function (strategy) {
            return '<b>' + shortName(strategy) + "</b> " + fmt(result[strategy][field]);
          }).join(" | ");
          return (
            '<div class="row"><span>' +
            row[0] +
            "</span><span>" +
            values +
            "</span></div>"
          );
        })
        .join("");
    }, 20);
  }

  function fmt(value) {
    return Math.abs(value) >= 100 ? Math.round(value) : value.toFixed(1);
  }

  function signed(value) {
    const s = Math.abs(value) >= 100 ? Math.round(value) : value.toFixed(1);
    return (value >= 0 ? "+" : "") + s;
  }

  function shortName(strategy) {
    return {
      greedy: "G",
      "lease-only": "L",
      "price-only": "P",
      market: "M",
    }[strategy];
  }

  function hexToRgba(hex, alpha) {
    const value = hex.replace("#", "");
    const r = parseInt(value.slice(0, 2), 16);
    const g = parseInt(value.slice(2, 4), 16);
    const b = parseInt(value.slice(4, 6), 16);
    return "rgba(" + r + ", " + g + ", " + b + ", " + alpha + ")";
  }

  function clampInt(value, min, max) {
    return Math.max(min, Math.min(max, Math.round(value)));
  }

  playEl.addEventListener("click", function () {
    playing = !playing;
    playEl.textContent = playing ? "Pause" : "Play";
  });

  stepEl.addEventListener("click", function () {
    if (!sim.done) {
      for (let i = 0; i < 8; i += 1) sim.step(sim.config.dt);
      draw();
      updatePanels();
    }
  });

  resetEl.addEventListener("click", reset);
  abEl.addEventListener("click", runAB);
  strategyEl.addEventListener("change", reset);
  seedEl.addEventListener("change", reset);
  armsEl.addEventListener("change", reset);
  tasksEl.addEventListener("change", reset);
  window.addEventListener("resize", resizeCanvas);

  reset();
  requestAnimationFrame(frame);
})();
