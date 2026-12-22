export function clock(seconds: number) {
  const total = Math.floor(seconds);
  return Math.floor(total / 60) + ":" + String(total % 60).padStart(2, "0");
}
export function reading(message: string, elapsed: number) {
  const [units, scale, label] = message.split("|");
  const done = Number(units),
    total = Number(scale);
  if (!label || !total)
    return { stage: message, percent: 0, eta: "Estimating time…" };
  const percent = Math.min(100, Math.floor((100 * done) / total));
  // Blend observed throughput with the measured stage weights. An early
  // startup cost or a single large model otherwise destabilizes the ETA.
  const ratio = Math.max(0.5, Math.min(4, (elapsed + 1) / (done + 1)));
  const left = Math.ceil((total - done) * ratio);
  const eta =
    percent === 100
      ? "Complete"
      : total === 100 && done < 30
        ? "Checking cache…"
        : total === 100
          ? "Finishing…"
          : left <= 3
            ? "Finishing…"
            : "About " + (left < 60 ? left + "s" : clock(left)) + " left";
  return { stage: label, percent, eta };
}
