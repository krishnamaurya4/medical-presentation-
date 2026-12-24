"""Statistics for slides. Numbers on slides are computed here, never written by a model."""
from __future__ import annotations

import math
from dataclasses import dataclass

Z95 = 1.959963984540054


@dataclass
class Effect:
    label: str
    estimate: float  # ratio (HR, RR, OR) or difference
    lower: float
    upper: float
    ratio: bool = True
    weight: float | None = None

    @property
    def significant(self) -> bool:
        null = 1.0 if self.ratio else 0.0
        return not (self.lower <= null <= self.upper)


def se_from_ci(lower: float, upper: float, ratio: bool = True) -> float:
    if ratio:
        return (math.log(upper) - math.log(lower)) / (2 * Z95)
    return (upper - lower) / (2 * Z95)


def relative_reduction(ratio: float) -> float:
    """HR 0.62 -> 38.0 (% lower risk)."""
    return round((1 - ratio) * 100, 1)


def arr_nnt(event_rate_control: float, event_rate_treated: float) -> tuple[float, float | None]:
    """Absolute risk reduction (percentage points) and number needed to treat over the trial period."""
    arr = event_rate_control - event_rate_treated
    return round(arr * 100, 2), (round(1 / arr, 1) if arr > 0 else None)


def pool_fixed(effects: list[Effect]) -> dict:
    """Inverse-variance fixed-effect pooling on the log scale, with Cochran's Q and I squared."""
    if not effects:
        raise ValueError("No effects to pool")
    ratio = effects[0].ratio
    ys = [math.log(e.estimate) if ratio else e.estimate for e in effects]
    ses = [se_from_ci(e.lower, e.upper, ratio) for e in effects]
    ws = [1 / s ** 2 for s in ses]
    y = sum(w * v for w, v in zip(ws, ys)) / sum(ws)
    se = math.sqrt(1 / sum(ws))
    q = sum(w * (v - y) ** 2 for w, v in zip(ws, ys))
    df = len(effects) - 1
    i2 = max(0.0, (q - df) / q) * 100 if q > 0 and df > 0 else 0.0
    f = math.exp if ratio else (lambda v: v)
    return {"estimate": round(f(y), 3), "lower": round(f(y - Z95 * se), 3), "upper": round(f(y + Z95 * se), 3),
            "q": round(q, 3), "df": df, "i2": round(i2, 1),
            "weights": [round(w / sum(ws) * 100, 1) for w in ws], "model": "fixed effect, inverse variance"}


def forest_rows(effects: list[Effect]) -> dict:
    """Data for a forest plot slide: rows on a log axis with a sensible range."""
    lo = min(e.lower for e in effects)
    hi = max(e.upper for e in effects)
    if effects[0].ratio:
        lo, hi = min(lo, 1.0), max(hi, 1.0)
        span = (math.floor(math.log2(lo) * 2) / 2, math.ceil(math.log2(hi) * 2) / 2)
        axis = [round(2 ** span[0], 3), 1.0, round(2 ** span[1], 3)]
    else:
        axis = [min(lo, 0), 0, max(hi, 0)]
    return {"axis": axis, "log": effects[0].ratio,
            "rows": [{"label": e.label, "est": e.estimate, "lo": e.lower, "hi": e.upper, "sig": e.significant,
                      "text": f"{e.estimate:.2f} ({e.lower:.2f} to {e.upper:.2f})"} for e in effects]}
