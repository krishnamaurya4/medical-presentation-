"""Deck spec -> editable PowerPoint, with native text, tables and charts, speaker notes and a draft mark.

All layout is computed here in code, so the same deck always exports the same way.
"""
from __future__ import annotations

import base64
import io
import math
import re

from pptx import Presentation
from pptx.chart.data import CategoryChartData
from pptx.dml.color import RGBColor
from pptx.enum.chart import XL_CHART_TYPE, XL_LEGEND_POSITION, XL_LABEL_POSITION
from pptx.enum.dml import MSO_LINE_DASH_STYLE
from pptx.enum.shapes import MSO_CONNECTOR, MSO_SHAPE
from pptx.enum.text import MSO_ANCHOR, PP_ALIGN
from pptx.util import Emu, Inches, Pt

from ..citations import number_by_first_use
from .spec import Block, Deck, Element, Slide

W, H = 13.333, 7.5
MX = 0.75  # side margin
CITE = re.compile(r"\[\[([\w:.\-/]+)\]\]")


def rgb(h: str) -> RGBColor:
    h = h.lstrip("#")
    if len(h) == 3:
        h = "".join(c * 2 for c in h)
    return RGBColor.from_string(h[:6].upper())


def mix(h: str, other: str, p: float) -> str:
    a, b = rgb(h), rgb(other)
    return "#" + "".join(f"{round(a[i] * (1 - p) + b[i] * p):02x}" for i in range(3))


class Ctx:
    def __init__(self, deck: Deck, order: dict[str, int]):
        self.d, self.t, self.order = deck, deck.theme, order

    def dark(self, s: Slide) -> bool:
        return s.layout in ("cover", "section") and s.background in ("white", "dark") or s.background in ("dark", "grad")


def _runs(text: str, order: dict[str, int]):
    """Split text with [[key]] markers into (text, superscript) runs, merging adjacent citations."""
    out, nums = [], []
    for i, part in enumerate(CITE.split(text)):
        if i % 2:
            n = order.get(part)
            if n:
                nums.append(n)
            continue
        if nums and part == "":
            continue
        if nums:
            out.append((",".join(str(n) for n in sorted(set(nums))), True))
            nums = []
        if part:
            out.append((part, False))
    if nums:
        out.append((",".join(str(n) for n in sorted(set(nums))), True))
    return out


def add_text(c: Ctx, sl, x, y, w, h, paras, *, size=16, color=None, bold=False, font=None, align=PP_ALIGN.LEFT,
             anchor=MSO_ANCHOR.TOP, spacing=1.15, italic_runs=False):
    """paras: list of strings (with [[cite]] markers) or lists of (text, italic) runs."""
    tb = sl.shapes.add_textbox(Inches(x), Inches(y), Inches(w), Inches(h))
    tf = tb.text_frame
    tf.word_wrap = True
    tf.vertical_anchor = anchor
    tf.margin_left = tf.margin_right = tf.margin_top = tf.margin_bottom = 0
    for i, p in enumerate(paras):
        para = tf.paragraphs[0] if i == 0 else tf.add_paragraph()
        para.alignment = align
        para.line_spacing = spacing
        if i:
            para.space_before = Pt(size * 0.35)
        runs = [(t, False, it) for t, it in p] if isinstance(p, list) else [(t, sup, False) for t, sup in _runs(p, c.order)]
        for t, sup, it in runs:
            r = para.add_run()
            r.text = t
            f = r.font
            f.size = Pt(size)
            f.bold = bold
            f.italic = it
            f.name = font or c.t.body_font
            f.color.rgb = rgb(color or c.t.ink)
            if sup:
                r.font._element.set("baseline", "30000")
                f.color.rgb = rgb(c.t.main if not color or color == c.t.ink else color)
                f.bold = True
    return tb


def box(sl, x, y, w, h, fill, *, radius=0.12, shape=MSO_SHAPE.ROUNDED_RECTANGLE, line=None):
    s = sl.shapes.add_shape(shape, Inches(x), Inches(y), Inches(w), Inches(h))
    s.fill.solid()
    s.fill.fore_color.rgb = rgb(fill)
    if line:
        s.line.color.rgb = rgb(line)
        s.line.width = Pt(1)
    else:
        s.line.fill.background()
    s.shadow.inherit = False
    if shape == MSO_SHAPE.ROUNDED_RECTANGLE:
        s.adjustments[0] = min(0.5, radius / max(0.01, min(w, h)))
    return s


def background(c: Ctx, sl, s: Slide):
    t = c.t
    bg = {"white": "#ffffff", "warm": "#f6f2ec", "tint": mix(t.main, "#ffffff", 0.93), "dark": t.dark, "grad": t.dark}[s.background]
    if s.layout in ("cover", "section") and s.background == "white":
        bg = t.dark
    sl.background.fill.solid()
    sl.background.fill.fore_color.rgb = rgb(bg)
    if s.background == "grad":
        steps = 24
        for i in range(steps):
            b = box(sl, W * i / steps, 0, W / steps + 0.02, H, mix(t.dark, t.main, i / (steps - 1)), shape=MSO_SHAPE.RECTANGLE)
            b.name = "gradient band"


def header(c: Ctx, sl, s: Slide, dark: bool):
    t = c.t
    box(sl, MX, 0, 1.05, 0.07, t.accent, shape=MSO_SHAPE.RECTANGLE)
    y = 0.55
    if s.kicker:
        add_text(c, sl, MX, y, W - 2 * MX, 0.3, [s.kicker.upper()], size=11, bold=True,
                 color=mix(t.main, "#ffffff", 0.55) if dark else "#5a6b6b")
        y += 0.36
    add_text(c, sl, MX, y, W - 2 * MX, 1.15, [s.title], size=28, bold=True, font=t.heading_font,
             color="#ffffff" if dark else t.dark, spacing=1.05)
    return y + 1.25


def footer(c: Ctx, sl, n: int, dark: bool):
    col = "#c9d6d5" if dark else "#7a8a8a"
    add_text(c, sl, MX, H - 0.42, 8, 0.25, [f"{c.d.client} · {c.d.footer}"], size=9, color=col)
    add_text(c, sl, W - MX - 1, H - 0.42, 1, 0.25, [str(n)], size=9, color=col, align=PP_ALIGN.RIGHT)


def watermark(c: Ctx, sl):
    tb = add_text(c, sl, 1.2, 3.0, W - 2.4, 1.3, ["DRAFT · NOT MLR APPROVED"], size=round(54 * W / 13.333), bold=True, color="#f3cdc7",
                  align=PP_ALIGN.CENTER, anchor=MSO_ANCHOR.MIDDLE, font="Arial")
    tb.rotation = -18
    tb.name = "Draft mark"


# ---------- blocks ----------

def b_text(c, sl, b: Block, x, y, w, h, dark):
    add_text(c, sl, x, y, w, h, [p for p in b.text.split("\n") if p.strip()], size=17, color="#eef6f5" if dark else None)


def b_bullets(c, sl, b: Block, x, y, w, h, dark):
    add_text(c, sl, x, y, w, h, ["•  " + str(i) for i in b.items], size=17, color="#eef6f5" if dark else None, spacing=1.2)


def b_stat(c, sl, b: Block, x, y, w, h, dark, alt=False):
    t = c.t
    box(sl, x, y, w, h, mix(t.accent if alt else t.main, "#ffffff", 0.89), radius=0.2)
    add_text(c, sl, x + 0.3, y + 0.25, w - 0.6, 1.1, [b.value], size=54, bold=True, font=t.heading_font,
             color=mix(t.accent, "#000000", 0.2) if alt else t.main, spacing=1.0)
    add_text(c, sl, x + 0.3, y + 1.4, w - 0.6, 0.6, [b.label], size=15, bold=True)
    if b.detail:
        add_text(c, sl, x + 0.3, y + 2.0, w - 0.6, max(0.4, h - 2.2), [b.detail], size=13, color="#46595a")


def b_table(c, sl, b: Block, x, y, w, h, dark):
    t = c.t
    rows = [r for r in b.rows if r]
    if not rows:
        return
    ncol = max(len(r) for r in rows)
    rh = min(0.6, h / len(rows))
    shp = sl.shapes.add_table(len(rows), ncol, Inches(x), Inches(y), Inches(w), Inches(rh * len(rows)))
    tbl = shp.table
    tbl.first_row = b.header
    first = 1.35
    for j in range(ncol):
        tbl.columns[j].width = Inches(w * (first if j == 0 else 1) / (first + ncol - 1))
    for i, r in enumerate(rows):
        for j in range(ncol):
            cell = tbl.cell(i, j)
            head = b.header and i == 0
            hl = b.highlight is not None and j == b.highlight
            cell.fill.solid()
            cell.fill.fore_color.rgb = rgb(t.main if head and not hl else mix(t.accent, "#000000", 0.25) if head else
                                           mix(t.accent, "#ffffff", 0.85) if hl else ("#ffffff" if i % 2 else "#f3f6f6"))
            cell.margin_left = cell.margin_right = Inches(0.12)
            cell.margin_top = cell.margin_bottom = Inches(0.05)
            cell.vertical_anchor = MSO_ANCHOR.MIDDLE
            tf = cell.text_frame
            tf.word_wrap = True
            p = tf.paragraphs[0]
            for txt, sup in _runs(str(r[j]) if j < len(r) else "", c.order):
                run = p.add_run()
                run.text = txt
                run.font.size = Pt(13 if len(rows) < 7 else 11)
                run.font.name = t.body_font
                run.font.bold = head or (j == 0)
                run.font.color.rgb = rgb("#ffffff" if head else t.dark if j == 0 else t.ink)
                if sup:
                    run.font._element.set("baseline", "30000")


CHART_TYPES = {"column": XL_CHART_TYPE.COLUMN_CLUSTERED, "bar": XL_CHART_TYPE.BAR_CLUSTERED, "line": XL_CHART_TYPE.LINE_MARKERS,
               "pie": XL_CHART_TYPE.PIE, "donut": XL_CHART_TYPE.DOUGHNUT}


def b_chart(c, sl, b: Block, x, y, w, h, dark):
    t = c.t
    cols = [t.main, t.accent, t.dark, "#9aa9a9", "#7fb7be", "#e9c46a"]
    if b.title:
        add_text(c, sl, x, y, w, 0.35, [b.title], size=14, bold=True, color="#ffffff" if dark else t.dark)
        y, h = y + 0.4, h - 0.4
    cd = CategoryChartData()
    cd.categories = b.labels
    pie = b.kind in ("pie", "donut")
    for s in (b.series[:1] if pie else b.series):
        cd.add_series(s.name, [float(v) for v in s.values])
    gf = sl.shapes.add_chart(CHART_TYPES.get(b.kind, CHART_TYPES["column"]), Inches(x), Inches(y), Inches(w), Inches(h), cd)
    ch = gf.chart
    ch.font.size = Pt(11)
    ch.font.name = t.body_font
    ch.font.color.rgb = rgb("#e6eeee" if dark else "#46595a")
    ch.has_legend = pie or len(b.series) > 1
    if ch.has_legend:
        ch.legend.position = XL_LEGEND_POSITION.RIGHT if pie else XL_LEGEND_POSITION.TOP
        ch.legend.include_in_layout = False
    plot = ch.plots[0]
    if b.show_values:
        plot.has_data_labels = True
        dl = plot.data_labels
        dl.font.size = Pt(11)
        dl.font.bold = True
        if pie:
            dl.show_percentage, dl.show_value = True, False
            dl.number_format, dl.number_format_is_linked = "0%", False
        else:
            dl.number_format, dl.number_format_is_linked = "General" + ("\"" + b.unit + "\"" if b.unit else ""), False
            if b.kind in ("column", "bar"):
                dl.position = XL_LABEL_POSITION.OUTSIDE_END
    if pie:
        for i, pt in enumerate(plot.series[0].points):
            pt.format.fill.solid()
            pt.format.fill.fore_color.rgb = rgb(cols[i % len(cols)])
    else:
        if b.kind in ("column", "bar"):
            plot.gap_width = 70
        for i, s in enumerate(plot.series):
            if b.kind == "line":
                s.format.line.color.rgb = rgb(cols[i % len(cols)])
                s.format.line.width = Pt(3)
                s.smooth = False
            else:
                s.format.fill.solid()
                s.format.fill.fore_color.rgb = rgb(cols[i % len(cols)])
        va = ch.value_axis
        va.has_major_gridlines = True
        va.major_gridlines.format.line.color.rgb = rgb("#e3eaea")
        va.format.line.fill.background()
        va.tick_labels.font.size = Pt(10)
        ch.category_axis.tick_labels.font.size = Pt(11)
        ch.category_axis.format.line.color.rgb = rgb("#9aa9a9")
        if b.kind == "bar":
            ch.category_axis.reverse_order = True


def b_steps(c, sl, b: Block, x, y, w, h, dark):
    t = c.t
    n = max(1, len(b.items))
    gap = 0.3
    cw = (w - gap * (n - 1)) / n
    for i, it in enumerate(b.items):
        it = it if isinstance(it, dict) else {"title": str(it)}
        cx = x + i * (cw + gap)
        box(sl, cx, y, cw, 0.08, t.main if i % 2 == 0 else t.accent, shape=MSO_SHAPE.RECTANGLE)
        add_text(c, sl, cx, y + 0.2, cw, 0.5, [f"{i + 1:02d}"], size=22, bold=True, color=t.accent, font=t.heading_font)
        add_text(c, sl, cx, y + 0.75, cw, 0.6, [it.get("title", "")], size=15, bold=True, color="#ffffff" if dark else t.dark)
        if it.get("detail"):
            add_text(c, sl, cx, y + 1.35, cw, max(0.5, h - 1.4), [it["detail"]], size=12.5, color="#c9d6d5" if dark else "#46595a")


def b_info(c, sl, b: Block, x, y, w, h, dark):
    """Infographic tiles: value, heading and detail, in the theme colours. Editable text boxes on rounded cards."""
    t = c.t
    if b.kind == "steps":
        return b_steps(c, sl, Block(type="steps", items=[{"title": i.get("t", ""), "detail": i.get("d", "")} for i in b.items if isinstance(i, dict)]), x, y, w, h, dark)
    items = [i for i in b.items if isinstance(i, dict)] or [{"t": str(i)} for i in b.items]
    n = max(1, len(items))
    top = y
    if b.title:
        add_text(c, sl, x, y, w, 0.45, [b.title], size=15, bold=True, color="#ffffff" if dark else t.dark)
        top += 0.55
    gap = 0.25
    cw, ch = (w - gap * (n - 1)) / n, h - (top - y)
    kpi = b.kind == "kpi"
    for i, it in enumerate(items):
        cx = x + i * (cw + gap)
        fill = mix(t.main if i % 2 == 0 else t.accent, "#ffffff", 0.89)
        box(sl, cx, top, cw, ch, fill)
        yy = top + 0.25
        if it.get("v"):
            add_text(c, sl, cx + 0.2, yy, cw - 0.4, 0.9, [it["v"]], size=34 if kpi else 26, bold=True, color=t.main if i % 2 == 0 else t.accent,
                     font=t.heading_font, align=PP_ALIGN.CENTER if kpi else PP_ALIGN.LEFT)
            yy += 0.95
        add_text(c, sl, cx + 0.2, yy, cw - 0.4, 0.6, [it.get("t", "")], size=15, bold=True, color=t.dark, align=PP_ALIGN.CENTER if kpi else PP_ALIGN.LEFT)
        if it.get("d"):
            add_text(c, sl, cx + 0.2, yy + 0.6, cw - 0.4, max(0.4, ch - (yy - top) - 0.8), [it["d"]], size=12.5, color="#46595a", align=PP_ALIGN.CENTER if kpi else PP_ALIGN.LEFT)


def b_forest(c, sl, b: Block, x, y, w, h, dark):
    """Forest plot from rows [label, estimate, lower, upper] on a log scale, drawn with shapes."""
    t = c.t
    rows = [(str(r[0]), float(r[1]), float(r[2]), float(r[3])) for r in b.rows]
    lo = min(min(r[2] for r in rows), 0.5)
    hi = max(max(r[3] for r in rows), 1.5)
    lw, rw = 3.2, 2.2
    ax, aw = x + lw, w - lw - rw
    to_x = lambda v: ax + aw * (math.log(v) - math.log(lo)) / (math.log(hi) - math.log(lo))
    rh = min(0.7, (h - 0.6) / len(rows))
    one = sl.shapes.add_connector(MSO_CONNECTOR.STRAIGHT, Inches(to_x(1)), Inches(y - 0.1), Inches(to_x(1)), Inches(y + rh * len(rows)))
    one.line.color.rgb = rgb(t.accent)
    one.line.dash_style = MSO_LINE_DASH_STYLE.DASH
    one.line.width = Pt(1.5)
    for i, (lab, est, l, u) in enumerate(rows):
        cy = y + rh * i + rh / 2
        sig = not (l <= 1 <= u)
        col = t.main if sig else "#9aa9a9"
        add_text(c, sl, x, cy - 0.17, lw - 0.2, 0.35, [lab], size=13, bold=True, anchor=MSO_ANCHOR.MIDDLE)
        ln = sl.shapes.add_connector(MSO_CONNECTOR.STRAIGHT, Inches(to_x(l)), Inches(cy), Inches(to_x(u)), Inches(cy))
        ln.line.color.rgb = rgb(col)
        ln.line.width = Pt(3)
        d = 0.22
        box(sl, to_x(est) - d / 2, cy - d / 2, d, d, col, shape=MSO_SHAPE.DIAMOND)
        add_text(c, sl, x + w - rw + 0.2, cy - 0.17, rw - 0.2, 0.35, [f"{est:.2f} ({l:.2f} to {u:.2f})"], size=12, anchor=MSO_ANCHOR.MIDDLE)
    yb = y + rh * len(rows) + 0.1
    for v in (lo, 1.0, hi):
        add_text(c, sl, to_x(v) - 0.5, yb, 1.0, 0.3, [f"{v:g}"], size=10, color="#7a8a8a", align=PP_ALIGN.CENTER)
    add_text(c, sl, ax, yb + 0.28, aw, 0.3, ["Favours treatment  ·  Favours control"], size=10, color="#7a8a8a", align=PP_ALIGN.CENTER)


def b_evidence(c, sl, b: Block, x, y, w, h, dark):
    t = c.t
    lw = w * 0.56
    box(sl, x, y, 0.1, h, t.accent, shape=MSO_SHAPE.RECTANGLE)
    add_text(c, sl, x + 0.4, y, lw - 0.6, 1.4, [b.value], size=72, bold=True, font=t.heading_font, color=t.main, spacing=1.0)
    add_text(c, sl, x + 0.4, y + 1.5, lw - 0.6, h - 1.5, [b.text], size=16)
    box(sl, x + lw, y, w - lw, h, "#f3f6f6", radius=0.2)
    add_text(c, sl, x + lw + 0.3, y + 0.3, w - lw - 0.6, h - 0.6,
             [[(f"{k}  ", False), (v, False)] for k, v in b.meta], size=13, spacing=1.2)


def b_image(c, sl, b: Block, x, y, w, h, dark):
    data = b.png if (b.png.startswith("data:image/png") and "svg" in b.image.split(",", 1)[0]) else b.image
    if data.startswith("data:"):
        head, body = data.split(",", 1)
        if "svg" in head:
            from urllib.parse import unquote
            from ..svg import sanitize_svg, svg_to_png
            svg = sanitize_svg(base64.b64decode(body).decode("utf-8", "ignore") if ";base64" in head else unquote(body))
            if not svg:
                add_text(c, sl, x, y, w, h, ["Image could not be used safely"], size=12, color="#7a8a8a")
                return
            try:
                stream = io.BytesIO(svg_to_png(svg))
            except Exception:  # no Cairo library on this server
                add_text(c, sl, x, y, w, h, ["Open and save this slide in the editor once to include the diagram"], size=12, color="#7a8a8a")
                return
        else:
            stream = io.BytesIO(base64.b64decode(body))
    else:
        return  # only embedded images; never read paths from a request
    pic = sl.shapes.add_picture(stream, Inches(x), Inches(y))
    r = min(Inches(w) / pic.width, Inches(h - (0.3 if b.caption else 0)) / pic.height)
    pic.width, pic.height = int(pic.width * r), int(pic.height * r)
    pic.left = Inches(x) + (Inches(w) - pic.width) // 2
    if b.caption:
        add_text(c, sl, x, y + h - 0.25, w, 0.25, [b.caption], size=9, color="#7a8a8a")


RENDER = {"info": b_info, "text": b_text, "bullets": b_bullets, "stat": b_stat, "table": b_table, "chart": b_chart, "steps": b_steps,
          "forest": b_forest, "evidence": b_evidence, "image": b_image}


def place_blocks(c, sl, blocks: list[Block], x, y, w, h, dark):
    """Stack blocks top to bottom; a run of stat blocks sits side by side."""
    groups: list[list[Block]] = []
    for b in blocks:
        if b.type == "stat" and groups and groups[-1][0].type == "stat":
            groups[-1].append(b)
        else:
            groups.append([b])
    weight = {"text": 0.6, "bullets": 1.0, "stat": 1.6, "steps": 1.4, "info": 1.6}
    ws = [max(weight.get(g[0].type, 2.5), 0.4 * len(g[0].items) if g[0].type == "bullets" else 0) for g in groups]
    gap = 0.25
    avail = h - gap * (len(groups) - 1)
    cy = y
    for g, wt in zip(groups, ws):
        gh = avail * wt / sum(ws)
        if len(g) > 1:
            cw = (w - 0.35 * (len(g) - 1)) / len(g)
            for i, b in enumerate(g):
                b_stat(c, sl, b, x + i * (cw + 0.35), cy, cw, gh, dark, alt=i % 2 == 1)
        else:
            RENDER[g[0].type](c, sl, g[0], x, cy, w, gh, dark)
        cy += gh + gap


def element(c, sl, e: Element, dark):
    RENDER[e.type](c, sl, e, W * e.x / 100, H * e.y / 100, W * e.w / 100, H * e.h / 100, dark)


def slide_cover(c, sl, s: Slide):
    t = c.t
    o = sl.shapes.add_shape(MSO_SHAPE.OVAL, Inches(W - 4.6), Inches(-1.3), Inches(6.1), Inches(6.1))
    o.fill.solid(); o.fill.fore_color.rgb = rgb(t.main); o.line.fill.background()
    o2 = sl.shapes.add_shape(MSO_SHAPE.OVAL, Inches(W - 5.6), Inches(5.6), Inches(3.4), Inches(3.4))
    o2.fill.solid(); o2.fill.fore_color.rgb = rgb(t.accent); o2.line.fill.background()
    y = 2.0
    if s.kicker:
        add_text(c, sl, MX, y - 0.5, 8, 0.4, [s.kicker.upper()], size=13, bold=True, color=mix(t.main, "#ffffff", 0.6))
    add_text(c, sl, MX, y, 8.8, 2.4, [s.title], size=40 if s.layout == "cover" else 36, bold=True, font=t.heading_font, color="#ffffff", spacing=1.02)
    box(sl, MX, y + 2.55, 1.6, 0.09, t.accent, shape=MSO_SHAPE.RECTANGLE)
    if s.subtitle:
        add_text(c, sl, MX, y + 2.85, 7.5, 1.0, [s.subtitle], size=17, color="#dfe9e8")
    if s.layout == "cover":
        add_text(c, sl, MX, H - 0.9, 6, 0.4, [c.d.client], size=14, bold=True, color="#ffffff", font=t.heading_font)


def slide_refs(c, sl, s: Slide, y):
    keys = sorted(c.order, key=c.order.get)
    paras = [[(f"{c.order[k]}. ", False)] + [tuple(r) for r in c.d.references.get(k, [(k, False)])] for k in keys]
    size = 13 if len(paras) <= 8 else 11 if len(paras) <= 14 else 9
    add_text(c, sl, MX, y, W - 2 * MX, H - y - 0.7, paras, size=size, spacing=1.1)


def fill_placeholder(c: Ctx, ph, text: str):
    """Put text with citation superscripts into a template's own placeholder, keeping its fonts and colours."""
    tf = ph.text_frame
    tf.clear()
    para = tf.paragraphs[0]
    for t, sup in _runs(text, c.order):
        r = para.add_run()
        r.text = t
        if sup:
            r.font._element.set("baseline", "30000")


def _template_slide(c: Ctx, prs, lm: dict, s: Slide, n: int):
    """One slide on the company's own layouts: their title boxes, master, logo and footer; our blocks in the body area."""
    from pptx.enum.shapes import PP_PLACEHOLDER as P
    kind = "cover" if s.layout == "cover" else "section" if s.layout == "section" else "content"
    sl = prs.slides.add_slide(prs.slide_layouts[lm[kind]])
    title_ph = sub_ph = None
    for ph in list(sl.placeholders):
        t = ph.placeholder_format.type
        if t in (P.TITLE, P.CENTER_TITLE) and title_ph is None:
            title_ph = ph
        elif t == P.SUBTITLE and sub_ph is None and kind != "content":
            sub_ph = ph
        elif t in (P.DATE, P.FOOTER, P.SLIDE_NUMBER):
            continue  # the master's own footer, date and number stay as the company set them
        else:
            ph._element.getparent().remove(ph._element)
    if title_ph is not None:
        fill_placeholder(c, title_ph, s.title)
    if sub_ph is not None:
        fill_placeholder(c, sub_ph, s.subtitle or (c.d.client if kind == "cover" else s.kicker))
    elif kind != "content" and s.subtitle and title_ph is not None:
        y = (title_ph.top + title_ph.height) / 914400 + 0.2
        add_text(c, sl, title_ph.left / 914400, y, title_ph.width / 914400, 0.9, [s.subtitle], size=18)
    if kind != "content":
        return sl
    if title_ph is None:
        y = header(c, sl, s, False)
        x, w = MX, W - 2 * MX
    else:
        x, w = title_ph.left / 914400, title_ph.width / 914400
        y = (title_ph.top + title_ph.height) / 914400 + 0.2
        if s.kicker:
            add_text(c, sl, x, y, w, 0.3, [s.kicker.upper()], size=11, bold=True, color=mix(c.t.ink, "#ffffff", 0.4))
            y += 0.38
    bottom = H - 0.6
    if s.layout == "references":
        slide_refs(c, sl, s, y)
    elif s.layout == "two_column" and len(s.blocks) > 1:
        half = (w - 0.5) / 2
        mid = math.ceil(len(s.blocks) / 2)
        place_blocks(c, sl, s.blocks[:mid], x, y, half, bottom - y, False)
        place_blocks(c, sl, s.blocks[mid:], x + half + 0.5, y, half, bottom - y, False)
    elif s.blocks:
        place_blocks(c, sl, s.blocks, x, y, w, bottom - y, False)
    return sl


def build_pptx(deck: Deck, template: bytes | None = None, use_layouts: bool = False) -> bytes:
    """Build the file. With a template, slides take its size; with use_layouts they are built on its own layouts
    (title slide, section header, title only), so its master, logo, fonts and footer stay. Without, its blank layout."""
    global W, H
    saved = (W, H)
    try:
        return _build(deck, template, use_layouts)
    finally:
        W, H = saved


def _build(deck: Deck, template: bytes | None, use_layouts: bool) -> bytes:
    global W, H
    slides = [s for s in deck.slides if not s.skip]
    texts = []
    for s in slides:
        keys = CITE.findall(" ".join([s.title, s.subtitle] + [json_text(b) for b in s.blocks + list(s.elements)]))
        texts.append(keys)
    order = number_by_first_use(texts)
    c = Ctx(deck, order)
    prs = Presentation(io.BytesIO(template)) if template else Presentation()
    if not template:
        prs.slide_width, prs.slide_height = Inches(W), Inches(H)
    else:
        for sid in list(prs.slides._sldIdLst):
            prs.part.drop_rel(sid.rId)
            prs.slides._sldIdLst.remove(sid)
        W, H = prs.slide_width / 914400, prs.slide_height / 914400
    blank = next((l for l in prs.slide_layouts if "blank" in l.name.lower()), prs.slide_layouts[len(prs.slide_layouts) - 1])
    lm = None
    if template and use_layouts:
        from .template import layout_map
        lm = layout_map(prs)
    for n, s in enumerate(slides, 1):
        if lm is not None:
            sl = _template_slide(c, prs, lm, s, n)
            for e in s.elements:
                element(c, sl, e, False)
            if deck.draft:
                watermark(c, sl)
            if s.notes:
                sl.notes_slide.notes_text_frame.text = s.notes
            continue
        sl = prs.slides.add_slide(blank)
        for ph in list(sl.placeholders):
            ph._element.getparent().remove(ph._element)
        background(c, sl, s)
        dark = s.layout in ("cover", "section") or s.background in ("dark", "grad")
        if s.layout in ("cover", "section"):
            slide_cover(c, sl, s)
        else:
            y = header(c, sl, s, dark)
            if s.layout == "references":
                slide_refs(c, sl, s, y)
            elif s.layout == "two_column" and len(s.blocks) > 1:
                half = (W - 2 * MX - 0.5) / 2
                mid = math.ceil(len(s.blocks) / 2)
                place_blocks(c, sl, s.blocks[:mid], MX, y, half, H - y - 0.75, dark)
                place_blocks(c, sl, s.blocks[mid:], MX + half + 0.5, y, half, H - y - 0.75, dark)
            elif s.blocks:
                place_blocks(c, sl, s.blocks, MX, y, W - 2 * MX, H - y - 0.75, dark)
            footer(c, sl, n, dark)
        for e in s.elements:
            element(c, sl, e, dark)
        if deck.draft:
            watermark(c, sl)
        if s.notes:
            sl.notes_slide.notes_text_frame.text = s.notes
    prs.core_properties.title = deck.title
    prs.core_properties.author = deck.client
    prs.core_properties.subject = "Made with LuminaMed AI"
    out = io.BytesIO()
    prs.save(out)
    return out.getvalue()


def json_text(b: Block) -> str:
    return " ".join([b.text, b.value, b.label, b.detail, b.title, " ".join(map(str, b.items)),
                     " ".join(" ".join(map(str, r)) for r in b.rows), " ".join(" ".join(m) for m in b.meta)])
