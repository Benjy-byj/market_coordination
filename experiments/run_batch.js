#!/usr/bin/env node
"use strict";

const Sim = require("../market_sim_core.js");

const args = parseArgs(process.argv.slice(2));
const seeds = Number(args.seeds || 40);
const seedStart = Number(args.seedStart || args.seed || 1);
const arms = Number(args.arms || 5);
const tasks = Number(args.tasks || 34);
const maxTime = Number(args.maxTime || Sim.DEFAULTS.maxTime);

const result = Sim.runBatch({
  seeds,
  seedStart,
  arms,
  tasks,
  maxTime,
});

printConfig({ seeds, seedStart, arms, tasks, maxTime });
printAggregate(result.aggregate);

if (args.rows) {
  console.log("\nPer-seed rows");
  const header = ["seed"];
  for (const strategy of Sim.STRATEGY_ORDER) {
    header.push(strategy + "_done", strategy + "_conf", strategy + "_dup", strategy + "_score");
  }
  console.log(header.join("\t"));
  for (const row of result.rows) {
    const values = [row.seed];
    for (const strategy of Sim.STRATEGY_ORDER) {
      values.push(
        row[strategy].completed,
        row[strategy].conflictEvents,
        row[strategy].duplicateTargetSteps,
        row[strategy].score.toFixed(1)
      );
    }
    console.log(values.join("\t"));
  }
}

function printConfig(config) {
  console.log("Market lease multi-arm batch");
  console.log(
    "seeds=" +
      config.seeds +
      " seedStart=" +
      config.seedStart +
      " arms=" +
      config.arms +
      " tasks=" +
      config.tasks +
      " maxTime=" +
      config.maxTime
  );
}

function printAggregate(agg) {
  const rows = [
    ["completed", true],
    ["completionRate", true],
    ["time", false],
    ["conflictEvents", false],
    ["conflictTime", false],
    ["linkConflictEvents", false],
    ["linkConflictTime", false],
    ["duplicateTargetSteps", false],
    ["duplicateContentions", false],
    ["wastedDistance", false],
    ["totalDistance", false],
    ["jointTravel", false],
    ["waitTime", false],
    ["ikFailures", false],
    ["parkingReturns", false],
    ["parkingDistance", false],
    ["score", true],
  ];

  console.log("\nmetric                 " + Sim.STRATEGY_ORDER.map((name) => pad(name, 13)).join("") + "best");
  console.log("-".repeat(22 + Sim.STRATEGY_ORDER.length * 13 + 8));
  for (const row of rows) {
    const [name, higherIsBetter] = row;
    const values = Sim.STRATEGY_ORDER.map((strategy) => agg[strategy][name]);
    const bestIndex = bestValueIndex(values, higherIsBetter);
    console.log(pad(name, 22) + values.map((value) => pad(format(value), 13)).join("") + Sim.STRATEGY_ORDER[bestIndex]);
  }
}

function parseArgs(argv) {
  const parsed = {};
  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    if (!arg.startsWith("--")) continue;
    const key = arg.slice(2);
    const next = argv[i + 1];
    if (!next || next.startsWith("--")) {
      parsed[key] = true;
    } else {
      parsed[key] = next;
      i += 1;
    }
  }
  return parsed;
}

function pad(value, width) {
  const text = String(value);
  return text + " ".repeat(Math.max(1, width - text.length));
}

function format(value) {
  if (Math.abs(value) >= 100) return Math.round(value).toString();
  return value.toFixed(3).replace(/\.?0+$/, "");
}

function formatSigned(value) {
  return (value >= 0 ? "+" : "") + format(value);
}

function bestValueIndex(values, higherIsBetter) {
  let best = 0;
  for (let i = 1; i < values.length; i += 1) {
    if (higherIsBetter ? values[i] > values[best] : values[i] < values[best]) best = i;
  }
  return best;
}
