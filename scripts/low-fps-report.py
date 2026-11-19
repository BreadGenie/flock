#!/usr/bin/env python3
"""Reduce low-fps Playwright logs to per-run counts and paired exact tests."""
import argparse
from collections import Counter, defaultdict
import itertools
import json
from math import comb
from pathlib import Path
from statistics import median


def payload(lines, tag):
    prefix = tag + " "
    return [json.loads(line.split(prefix, 1)[1]) for line in lines if line.startswith(prefix)]


def counters(row):
    return row.get("framesSent", row.get("framesEncoded", 0)), row.get("packets", 0)


def read_steady(lines, data):
    start, end, fps = (data[k] for k in ("start", "end", "fps"))
    by_stream = defaultdict(list)
    for sample in data["samples"]:
        for stream in sample["streams"]:
            by_stream[stream["ssrc"]].append((sample["at"], stream))
    senders = []
    stops = []
    stop_ms = max(500, 3000 / fps)
    for ssrc, rows in by_stream.items():
        observed = [(at, row) for at, row in rows if start <= at <= end]
        if len(observed) < 2:
            continue
        first, last = observed[0], observed[-1]
        width = max((row.get("width", 0) for _, row in observed), default=0)
        sent = counters(last[1])[0] - counters(first[1])[0]
        last_progress, reference = first
        run_stops = []
        worst = 0
        for at, row in observed[1:]:
            if counters(row) == counters(reference):
                continue
            worst = max(worst, at - last_progress)
            if at - last_progress >= stop_ms:
                run_stops.append((last_progress, at))
            last_progress, reference = at, row
        worst = max(worst, end - last_progress)
        if end - last_progress >= stop_ms:
            run_stops.append((last_progress, end))
        stops.extend((lo, hi, ssrc) for lo, hi in run_stops)
        senders.append({
            "ssrc": ssrc, "width": width, "rid": first[1].get("rid"),
            "first": counters(first[1]), "last": counters(last[1]), "fps": round(sent * 1000 / (last[0] - first[0]), 2),
            "worst_progress_ms": round(worst, 1), "stops": len(run_stops),
        })
    senders.sort(key=lambda s: s["width"])
    known = {row["id"]: (row["currentLayers"]["spatialLayer"],
                         row["currentLayers"]["temporalLayer"]) for row in data["initial"]}
    changes = Counter()
    for row in data["layers"]:
        consumer = row["consumer"]
        previous = known.get(consumer)
        next_layer = (row["spatial"], row["temporal"])
        known[consumer] = next_layer
        if previous is None or previous == next_layer or not start <= row["at"] <= end:
            continue
        changes["all_layer_changes"] += 1
        if previous[0] == next_layer[0]:
            continue
        changes["spatial_changes"] += 1
        if any(lo - 100 <= row["at"] <= hi + 500 for lo, hi, _ in stops):
            changes["spatial_near_sender_stall"] += 1
    feedback = Counter(row["type"] for row in payload(lines, "LAYER_FEEDBACK")
                       if start <= row["at"] <= end and row["producer"] == data["producer"])
    ready = any(row["producer"] == data["producer"] for row in payload(lines, "LAYER_FEEDBACK_READY"))
    frames = [[at for at in track if start <= at <= end] for track in data["frames"]]
    gaps = [b - a for track in frames for a, b in itertools.pairwise(track)]
    margins = [gap for gap in gaps if gap > 300]
    paints = [s for s in data["samples"] if "painted" in s and start <= s["at"] <= end]
    painted_fps = None
    if len(paints) >= 2:
        a, b = paints[0], paints[-1]
        painted_fps = round((b["painted"] - a["painted"]) * 1000 / (b["at"] - a["at"]), 2)
    return dict(
        fps=fps, camera=data["camera"], duration_ms=end - start, senders=senders, painted_fps=painted_fps,
        all_layer_changes=changes["all_layer_changes"], spatial_changes=changes["spatial_changes"],
        spatial_near_sender_stall=changes["spatial_near_sender_stall"],
        spatial_away_from_sender_stall=changes["spatial_changes"] - changes["spatial_near_sender_stall"],
        pli=feedback["pli"] if ready else None, fir=feedback["fir"] if ready else None,
        frames=[len(track) for track in frames], gaps_over_300=len(margins),
        worst_gap_ms=round(max(gaps), 1) if gaps else None,
        receiver_changes=sum(start <= row["at"] <= end for row in data["receiverChanges"]),
        demand_changes=[row for row in data["demands"] if start <= row["at"] <= end],
    )


def read_renewal(traces):
    stops = []
    coverage = []
    for peer, rows in enumerate(traces):
        groups = defaultdict(list)
        demand = []
        parameters = []
        for row in rows:
            if row["event"] == "senderDemand":
                demand.append(row)
            elif row["event"] == "cameraEncodings":
                parameters.append(row)
            elif row["event"] == "outbound" and row.get("source") == "camera" and row.get("rid"):
                groups[row["rid"]].append(row)
        layers = sorted(groups.values(), key=lambda items: max(row.get("width", 0) for row in items))
        coverage.append({layer[0]["rid"]: len(layer) for layer in layers})
        if len(layers) < 2:
            continue
        top = layers[-1]
        lower = layers[:-1]
        last = top[0]
        plateau = []

        def classify(end, resumed):
            if end["at"] - last["at"] < 500:
                return
            lower_progress = any(len({row.get("packets") for row in layer
                                      if last["at"] <= row["at"] <= end["at"]}) > 1 for layer in lower)
            if not lower_progress:
                return
            reasons = Counter(row.get("qualityLimitationReason", "unreported") for row in plateau)
            producer = last.get("producerId")
            relevant_demand = [row for row in demand if row["at"] <= end["at"]]
            before = [row for row in relevant_demand if row["at"] <= last["at"] - 500]
            nearby_demand = before[-1:] + [row for row in relevant_demand if row["at"] > last["at"] - 500]
            top_disabled = any(any(pid == producer and value["layer"] < len(layers) - 1
                                   for pid, value in row["demand"]) for row in nearby_demand)
            relevant_parameters = [row for row in parameters
                                   if row["producerId"] == producer and row["at"] <= end["at"]]
            before = [row for row in relevant_parameters if row["at"] <= last["at"] - 500]
            nearby_parameters = before[-1:] + [row for row in relevant_parameters if row["at"] > last["at"] - 500]
            cause = ("Jetbridge demand" if top_disabled else
                     "CPU" if reasons["cpu"] > sum(reasons.values()) / 2 else
                     "bandwidth" if reasons["bandwidth"] > sum(reasons.values()) / 2 else "unknown")
            stops.append({
                "peer": peer, "rid": last["rid"], "ssrc": last["ssrc"], "at": round(last["at"], 1),
                "ms": round(end["at"] - last["at"], 1), "resumed": resumed,
                "frames": last.get("framesSent", last.get("frames")), "packets": last.get("packets"),
                "reasons": dict(reasons), "cause": cause, "demand": nearby_demand, "parameters": nearby_parameters,
            })

        for row in top[1:]:
            if (row.get("frames"), row.get("packets")) == (last.get("frames"), last.get("packets")):
                plateau.append(row)
                continue
            if plateau:
                classify(plateau[-1], True)
            last = row
            plateau = []
        if plateau:
            classify(plateau[-1], False)
    return dict(coverage=coverage, stops=stops)


def sign(a, b):
    faster = sum(x < y for x, y in zip(a, b))
    slower = sum(x > y for x, y in zip(a, b))
    n = faster + slower
    p = min(1, 2 * sum(comb(n, k) for k in range(min(faster, slower) + 1)) / 2**n)
    return {"less": faster, "greater": slower, "ties": len(a) - n, "p": p}


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("logs", nargs="+", type=Path)
    args = parser.parse_args()
    groups = defaultdict(dict)
    for directory in args.logs:
        for path in sorted(directory.glob("*.log")):
            parts = path.stem.split("-")
            if len(parts) != 5 or parts[1] not in ("steady", "fallback", "scheduled"):
                continue
            browser, case, fps, repeat, arm = parts
            lines = path.read_text().splitlines()
            result = {"type": "run", "run": path.stem,
                      "host": next((row.removeprefix("HOST: ") for row in lines if row.startswith("HOST: ")), None),
                      "sha": next((row.removeprefix("SHA: ") for row in lines if row.startswith("SHA: ")), None),
                      "command": next((row.removeprefix("COMMAND: ") for row in lines if row.startswith("COMMAND: ")), None),
                      "exit": next((int(row.split()[-1]) for row in lines if row.startswith("EXIT: ")), None),
                      "launch_cpu": next((row for row in lines[lines.index(next(
                          (item for item in lines if item.startswith("HOST_LOAD browser-launch")), lines[0])):]
                                          if row.startswith("/proc/pressure/cpu")), None)}
            if case == "steady":
                data = payload(lines, "LOW_FPS_DATA")
                if data:
                    result.update(read_steady(lines, data[0]))
            elif case == "fallback":
                proof = payload(lines, "SIMULCAST_FALLBACK_PROOF")
                if proof:
                    result["worst_gap_ms"] = round(proof[0]["worst"], 1)
            else:
                trace = payload(lines, "SEAMLESS_RENEWAL_TRACE")
                if trace:
                    result.update(read_renewal(trace[0]))
            print(json.dumps(result))
            groups[browser, case, fps][repeat, arm] = result

    for (browser, case, fps), samples in sorted(groups.items()):
        metrics = (("spatial_away_from_sender_stall", "pli", "gaps_over_300", "worst_gap_ms")
                   if case == "steady" else ("worst_gap_ms",))
        for first, second in itertools.combinations("ABC", 2):
            for metric in metrics:
                pairs = []
                for repeat, arm in samples:
                    if arm != first or (repeat, second) not in samples:
                        continue
                    a, b = (samples[repeat, arm].get(metric) for arm in (first, second))
                    if a is not None and b is not None:
                        pairs.append((a, b))
                if not pairs:
                    continue
                a, b = zip(*pairs)
                print(json.dumps({
                    "type": "paired_sign", "browser": browser, "case": case, "fps": fps,
                    "arms": first + second, "metric": metric,
                    "median_first_minus_second": round(median(x - y for x, y in pairs), 2),
                    **sign(a, b),
                }))


if __name__ == "__main__":
    main()
