# Market Lease Multi-Arm Sandbox

This is a lightweight early experiment for market-based coordination of fixed-base reach-and-dwell arms.

The model is intentionally small enough to run on a MacBook Air M4 with 32 GB RAM:

- 2-link planar arms with inverse kinematics, not full robot dynamics.
- Tasks are points with dwell durations and rewards.
- `greedy` lets arms chase the best visible task without exclusive ownership.
- `lease-only` adds exclusive task leases without link-space prices or hard safety.
- `price-only` keeps non-exclusive greedy assignment but prices congested link-space and target poses.
- `market` combines leases, link-space prices, hard safety, and parking.
- Completed or abandoned arms return to a per-arm parking pose near the workspace edge instead of staying at the task point.
- The market strategy treats IK reachability and link clearance as hard execution gates. A command that would enter or worsen an unsafe link clearance is stopped; returning arms may take an escape waypoint before retrying their parking route.
- The same seeded scenarios are used for A/B comparison.

## Run the batch experiment

```bash
node experiments/run_batch.js --seeds 40 --arms 5 --tasks 34
```

Useful variants:

```bash
node experiments/run_batch.js --seeds 80 --arms 6 --tasks 48 --rows
node experiments/run_batch.js --seedStart 100 --seeds 30 --arms 4 --tasks 28
```

## Run the browser demo

From this directory:

```bash
python3 -m http.server 8787
```

Then open:

```text
http://localhost:8787/demo/
```

The demo can also run in many browsers directly from `demo/index.html`, but the local server is more reliable.

## What to look for

Good early signal:

- `lease-only` should sharply reduce duplicate target steps.
- `price-only` should reduce swept-link conflicts but may still chase duplicate tasks.
- `market` should keep completion rate high while reducing duplicates, wasted travel, and conflict time.
- Any wait time added by the safety layer is smaller than the travel/conflict savings.
- Parking distance is modest relative to saved wasted travel and conflict time.

Bad signal:

- Market completes much fewer tasks.
- Lease expirations rise sharply.
- Conflict heat makes arms oscillate instead of routing around congestion.
- Safety waits dominate total time.
- Arms deadlock while returning to parking poses.

## Next extensions

- Upgrade from 2-link to 3-link planar arms with redundant IK choices.
- Add task bundles so each arm bids on short sequences, not single tasks.
- Learn the congestion price update from rollouts instead of hand tuning it.
- Add real robot constraints: joint limits, velocity limits, torque costs, and singularity penalties.
- Move from 2D cells to 3D voxel-time tubes once the 2D signal is convincing.
