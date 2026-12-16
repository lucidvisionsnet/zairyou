/*
 * Offline multi-stroke Japanese kanji handwriting recognizer backed by KanjiVG
 * SVG stroke paths stored in IndexedDB (`strokeDiagrams`).
 *
 * Inspired by the $P+ / $Q point-cloud family
 * (https://depts.washington.edu/acelab/proj/dollar/qdollar.html) combined with
 * visual HOG (Histogram of Oriented Gradients) + symmetric oriented Chamfer
 * matching:
 * - Resamples each kanji into `NUM_POINTS_PER_GESTURE` points while
 *   guaranteeing every stroke receives at least 2 points (so short dots like
 *   the four dots at the bottom of `黙` never vanish).
 * - Encodes unsigned stroke orientation (`cos 2*theta, sin 2*theta`), making
 *   recognition invariant to both stroke order and stroke direction (e.g.,
 *   drawing a horizontal line right-to-left scores identically to left-to-right).
 * - Uses a fast 2-stage coarse-to-fine search:
 *   1. Stage 1 scores all kanji templates with a 4x4x4 soft-binned orientation
 *      histogram cosine similarity.
 *   2. Stage 2 evaluates exact bidirectional oriented Chamfer distance on the
 *      top coarse candidates, with only a gentle stroke-count tie-breaker so
 *      merged or split strokes still match reliably.
 */

export interface Point {
  x: number;
  y: number;
  strokeId: number;
}

export interface RecognitionMatch {
  literal: string;
  distance: number;
}

interface OrientedPoint {
  x: number;
  y: number;
  // Unsigned stroke orientation encoded as (cos 2*theta, sin 2*theta).
  ox: number;
  oy: number;
}

interface KanjiTemplate {
  literal: string;
  strokeCount: number;
  points: OrientedPoint[];
  // L2-normalized 4x4 spatial x 4 orientation-bin coarse descriptor (64 floats).
  descriptor: Float32Array;
}

// Total number of resampled points across an entire multi-stroke kanji gesture.
const NUM_POINTS_PER_GESTURE = 64;
const CURVE_SAMPLE_STEPS = 6;
const GRID_SIZE = 4;
const ORIENT_BINS = 4;
const DESCRIPTOR_SIZE = GRID_SIZE * GRID_SIZE * ORIENT_BINS;
const COARSE_CANDIDATE_COUNT = 80;
const ORIENT_DISTANCE_WEIGHT = 0.06;
const COARSE_SCORE_WEIGHT = 0.15;
const STROKE_COUNT_PENALTY = 0.012;
const MAX_STROKE_COUNT_DIFF = 5;

/**
 * Parses all `<path d="...">` stroke elements from a KanjiVG SVG string into
 * an array of sampled stroke polylines.
 *
 * @param {string} svg - Raw KanjiVG SVG markup for a single kanji.
 * @return {Point[][]} Array of strokes, where each stroke is an array of
 * sampled `Point` coordinates in SVG user space.
 */
export function parseSvgStrokes(svg: string): Point[][] {
  const strokes: Point[][] = [];
  const pathRegex = /<path\b[^>]*\bd="([^"]+)"/g;
  let match: RegExpExecArray | null;
  let strokeId = 0;

  while ((match = pathRegex.exec(svg)) !== null) {
    const pathData = match[1];
    if (!pathData) {
      continue;
    }
    const sampled = sampleSvgPath(pathData, strokeId);
    if (sampled.length >= 2) {
      strokes.push(sampled);
      strokeId++;
    }
  }

  return strokes;
}

/**
 * Samples a single SVG path `d` attribute into a polyline of `Point`s.
 * Supports `M/m`, `L/l`, `H/h`, `V/v`, `C/c`, `S/s`, `Q/q`, `T/t`, and `Z/z`.
 *
 * @param {string} pathData - The SVG path `d` attribute string.
 * @param {number} strokeId - Zero-based stroke index to attach to each point.
 * @return {Point[]} Sampled points along the stroke path.
 */
function sampleSvgPath(pathData: string, strokeId: number): Point[] {
  const tokens = pathData.match(/[a-zA-Z]|[-+]?(?:\d*\.\d+|\d+)(?:[eE][-+]?\d+)?/g);
  if (!tokens) {
    return [];
  }

  const points: Point[] = [];
  let index = 0;
  let command = "";
  let currentX = 0;
  let currentY = 0;
  let startX = 0;
  let startY = 0;
  let lastControlX = 0;
  let lastControlY = 0;
  let lastCommand = "";

  const isCommandToken = (token: string): boolean => /^[a-zA-Z]$/.test(token);
  const nextNumber = (): number => {
    const raw = tokens[index++];
    return raw !== undefined ? parseFloat(raw) : 0;
  };

  while (index < tokens.length) {
    const token = tokens[index]!;
    if (isCommandToken(token)) {
      command = token;
      index++;
    } else if (command === "M") {
      command = "L";
    } else if (command === "m") {
      command = "l";
    }

    switch (command) {
      case "M":
      case "m": {
        const x = nextNumber();
        const y = nextNumber();
        currentX = command === "m" ? currentX + x : x;
        currentY = command === "m" ? currentY + y : y;
        startX = currentX;
        startY = currentY;
        points.push({ x: currentX, y: currentY, strokeId });
        break;
      }
      case "L":
      case "l": {
        const x = nextNumber();
        const y = nextNumber();
        currentX = command === "l" ? currentX + x : x;
        currentY = command === "l" ? currentY + y : y;
        points.push({ x: currentX, y: currentY, strokeId });
        break;
      }
      case "H":
      case "h": {
        const x = nextNumber();
        currentX = command === "h" ? currentX + x : x;
        points.push({ x: currentX, y: currentY, strokeId });
        break;
      }
      case "V":
      case "v": {
        const y = nextNumber();
        currentY = command === "v" ? currentY + y : y;
        points.push({ x: currentX, y: currentY, strokeId });
        break;
      }
      case "C":
      case "c": {
        const x1 = nextNumber();
        const y1 = nextNumber();
        const x2 = nextNumber();
        const y2 = nextNumber();
        const x = nextNumber();
        const y = nextNumber();
        const cx1 = command === "c" ? currentX + x1 : x1;
        const cy1 = command === "c" ? currentY + y1 : y1;
        const cx2 = command === "c" ? currentX + x2 : x2;
        const cy2 = command === "c" ? currentY + y2 : y2;
        const endX = command === "c" ? currentX + x : x;
        const endY = command === "c" ? currentY + y : y;
        sampleCubicBezier(points, currentX, currentY, cx1, cy1, cx2, cy2, endX, endY, strokeId);
        lastControlX = cx2;
        lastControlY = cy2;
        currentX = endX;
        currentY = endY;
        break;
      }
      case "S":
      case "s": {
        const x2 = nextNumber();
        const y2 = nextNumber();
        const x = nextNumber();
        const y = nextNumber();
        const reflected = lastCommand === "C" || lastCommand === "c" || lastCommand === "S" || lastCommand === "s";
        const cx1 = reflected ? 2 * currentX - lastControlX : currentX;
        const cy1 = reflected ? 2 * currentY - lastControlY : currentY;
        const cx2 = command === "s" ? currentX + x2 : x2;
        const cy2 = command === "s" ? currentY + y2 : y2;
        const endX = command === "s" ? currentX + x : x;
        const endY = command === "s" ? currentY + y : y;
        sampleCubicBezier(points, currentX, currentY, cx1, cy1, cx2, cy2, endX, endY, strokeId);
        lastControlX = cx2;
        lastControlY = cy2;
        currentX = endX;
        currentY = endY;
        break;
      }
      case "Q":
      case "q": {
        const x1 = nextNumber();
        const y1 = nextNumber();
        const x = nextNumber();
        const y = nextNumber();
        const cx = command === "q" ? currentX + x1 : x1;
        const cy = command === "q" ? currentY + y1 : y1;
        const endX = command === "q" ? currentX + x : x;
        const endY = command === "q" ? currentY + y : y;
        sampleQuadraticBezier(points, currentX, currentY, cx, cy, endX, endY, strokeId);
        lastControlX = cx;
        lastControlY = cy;
        currentX = endX;
        currentY = endY;
        break;
      }
      case "T":
      case "t": {
        const x = nextNumber();
        const y = nextNumber();
        const reflected = lastCommand === "Q" || lastCommand === "q" || lastCommand === "T" || lastCommand === "t";
        const cx = reflected ? 2 * currentX - lastControlX : currentX;
        const cy = reflected ? 2 * currentY - lastControlY : currentY;
        const endX = command === "t" ? currentX + x : x;
        const endY = command === "t" ? currentY + y : y;
        sampleQuadraticBezier(points, currentX, currentY, cx, cy, endX, endY, strokeId);
        lastControlX = cx;
        lastControlY = cy;
        currentX = endX;
        currentY = endY;
        break;
      }
      case "Z":
      case "z": {
        currentX = startX;
        currentY = startY;
        points.push({ x: currentX, y: currentY, strokeId });
        break;
      }
      default: {
        index++;
        break;
      }
    }

    lastCommand = command;
  }

  return points;
}

/** Appends sampled points along a cubic Bezier curve segment to `out`. */
function sampleCubicBezier(
  out: Point[],
  x0: number, y0: number,
  x1: number, y1: number,
  x2: number, y2: number,
  x3: number, y3: number,
  strokeId: number
): void {
  for (let step = 1; step <= CURVE_SAMPLE_STEPS; step++) {
    const t = step / CURVE_SAMPLE_STEPS;
    const u = 1 - t;
    const x = u * u * u * x0 + 3 * u * u * t * x1 + 3 * u * t * t * x2 + t * t * t * x3;
    const y = u * u * u * y0 + 3 * u * u * t * y1 + 3 * u * t * t * y2 + t * t * t * y3;
    out.push({ x, y, strokeId });
  }
}

/** Appends sampled points along a quadratic Bezier curve segment to `out`. */
function sampleQuadraticBezier(
  out: Point[],
  x0: number, y0: number,
  x1: number, y1: number,
  x2: number, y2: number,
  strokeId: number
): void {
  for (let step = 1; step <= CURVE_SAMPLE_STEPS; step++) {
    const t = step / CURVE_SAMPLE_STEPS;
    const u = 1 - t;
    const x = u * u * x0 + 2 * u * t * x1 + t * t * x2;
    const y = u * u * y0 + 2 * u * t * y1 + t * t * y2;
    out.push({ x, y, strokeId });
  }
}

/**
 * Computes the total polyline length of a single stroke.
 */
function strokeLength(stroke: Point[]): number {
  let length = 0;
  for (let i = 1; i < stroke.length; i++) {
    const prev = stroke[i - 1]!;
    const curr = stroke[i]!;
    length += Math.hypot(curr.x - prev.x, curr.y - prev.y);
  }
  return length;
}

/**
 * Resamples a single stroke into `count` evenly spaced points and attaches
 * unsigned orientation `(cos 2*theta, sin 2*theta)` to each point.
 */
function resampleSingleStroke(stroke: Point[], count: number): OrientedPoint[] {
  const first = stroke[0]!;
  if (count <= 1 || stroke.length <= 1) {
    return [{ x: first.x, y: first.y, ox: 0, oy: 0 }];
  }

  const len = strokeLength(stroke);
  if (len < 1e-6) {
    return Array.from({ length: count }, () => ({ x: first.x, y: first.y, ox: 0, oy: 0 }));
  }

  const sampledXY: Array<{ x: number; y: number }> = [{ x: first.x, y: first.y }];
  const interval = len / (count - 1);
  let accumulated = 0;
  let prevX = first.x;
  let prevY = first.y;

  for (let i = 1; i < stroke.length; i++) {
    const curr = stroke[i]!;
    let segLen = Math.hypot(curr.x - prevX, curr.y - prevY);
    while (accumulated + segLen >= interval && sampledXY.length < count) {
      const ratio = (interval - accumulated) / segLen;
      const newX = prevX + ratio * (curr.x - prevX);
      const newY = prevY + ratio * (curr.y - prevY);
      sampledXY.push({ x: newX, y: newY });
      prevX = newX;
      prevY = newY;
      segLen = Math.hypot(curr.x - prevX, curr.y - prevY);
      accumulated = 0;
    }
    accumulated += segLen;
    prevX = curr.x;
    prevY = curr.y;
  }

  const last = stroke[stroke.length - 1]!;
  while (sampledXY.length < count) {
    sampledXY.push({ x: last.x, y: last.y });
  }

  // Compute unsigned local tangent orientation (cos 2*theta, sin 2*theta).
  const result: OrientedPoint[] = [];
  for (let i = 0; i < sampledXY.length; i++) {
    const pPrev = sampledXY[Math.max(0, i - 1)]!;
    const pNext = sampledXY[Math.min(sampledXY.length - 1, i + 1)]!;
    const dx = pNext.x - pPrev.x;
    const dy = pNext.y - pPrev.y;
    const mag = Math.hypot(dx, dy);
    let ox = 0;
    let oy = 0;
    if (mag > 1e-6) {
      const ux = dx / mag;
      const uy = dy / mag;
      // Double-angle formula maps theta and theta + pi to the same vector.
      ox = ux * ux - uy * uy;
      oy = 2 * ux * uy;
    }
    const p = sampledXY[i]!;
    result.push({ x: p.x, y: p.y, ox, oy });
  }

  return result;
}

/**
 * Resamples a multi-stroke gesture into `NUM_POINTS_PER_GESTURE` oriented
 * points, guaranteeing every stroke receives at least 2 points (when possible)
 * so short dots are never dropped.
 */
function resampleAllStrokes(strokes: Point[][], targetTotal: number): OrientedPoint[] {
  const nonEmpty = strokes.filter((s) => s.length > 0);
  if (nonEmpty.length === 0) {
    return [];
  }

  const lengths = nonEmpty.map((s) => strokeLength(s));
  const totalLength = lengths.reduce((acc, l) => acc + l, 0);

  const minPerStroke = nonEmpty.length * 2 <= targetTotal ? 2 : 1;
  const counts = new Array<number>(nonEmpty.length).fill(minPerStroke);
  let remaining = Math.max(0, targetTotal - minPerStroke * nonEmpty.length);

  if (remaining > 0 && totalLength > 1e-6) {
    const fractions: Array<{ idx: number; frac: number }> = [];
    for (let i = 0; i < nonEmpty.length; i++) {
      const exactExtra = (lengths[i]! / totalLength) * remaining;
      const wholeExtra = Math.floor(exactExtra);
      counts[i]! += wholeExtra;
      fractions.push({ idx: i, frac: exactExtra - wholeExtra });
    }
    let allocated = counts.reduce((acc, c) => acc + c, 0);
    fractions.sort((a, b) => b.frac - a.frac);
    for (let i = 0; allocated < targetTotal && i < fractions.length; i++) {
      counts[fractions[i]!.idx]! += 1;
      allocated++;
    }
  } else if (remaining > 0) {
    counts[0]! += remaining;
  }

  const points: OrientedPoint[] = [];
  for (let i = 0; i < nonEmpty.length; i++) {
    points.push(...resampleSingleStroke(nonEmpty[i]!, counts[i]!));
  }
  return points;
}

/**
 * Normalizes a multi-stroke gesture into `[0, 1] x [0, 1]` oriented points and
 * builds its 4x4x4 soft-binned orientation histogram descriptor.
 */
function normalizeGesture(
  strokes: Point[][]
): { points: OrientedPoint[]; descriptor: Float32Array } | null {
  const rawPoints = resampleAllStrokes(strokes, NUM_POINTS_PER_GESTURE);
  if (rawPoints.length === 0) {
    return null;
  }

  let minX = Infinity;
  let maxX = -Infinity;
  let minY = Infinity;
  let maxY = -Infinity;
  for (const p of rawPoints) {
    if (p.x < minX) minX = p.x;
    if (p.x > maxX) maxX = p.x;
    if (p.y < minY) minY = p.y;
    if (p.y > maxY) maxY = p.y;
  }

  const width = maxX - minX;
  const height = maxY - minY;
  const maxDim = Math.max(width, height);

  if (maxDim < 1e-6) {
    const centered = rawPoints.map((p) => ({ x: 0.5, y: 0.5, ox: p.ox, oy: p.oy }));
    return { points: centered, descriptor: buildDescriptor(centered) };
  }

  // Blend uniform scaling with gentle per-axis normalization for 2D kanji so
  // slightly squashed/stretched handwriting still aligns well, while keeping
  // narrow/flat shapes (like `一` or `丨`) strictly aspect-preserved.
  const minDim = Math.min(width, height);
  const aspectBlend = minDim / maxDim >= 0.45 ? 0.55 : 0.0;
  const scaleX = (1 - aspectBlend) * maxDim + aspectBlend * width;
  const scaleY = (1 - aspectBlend) * maxDim + aspectBlend * height;
  const offsetX = (scaleX - width) / 2;
  const offsetY = (scaleY - height) / 2;

  const normalized: OrientedPoint[] = rawPoints.map((p) => ({
    x: (p.x - minX + offsetX) / scaleX,
    y: (p.y - minY + offsetY) / scaleY,
    ox: p.ox,
    oy: p.oy,
  }));

  return {
    points: normalized,
    descriptor: buildDescriptor(normalized),
  };
}

/**
 * Builds an L2-normalized 4x4 spatial x 4 unsigned-orientation-bin histogram
 * descriptor using bilinear spatial soft-binning.
 */
function buildDescriptor(points: OrientedPoint[]): Float32Array {
  const hist = new Float32Array(DESCRIPTOR_SIZE);

  for (const p of points) {
    // Map [0, 1] onto continuous grid coordinates [-0.5, GRID_SIZE - 0.5]
    // for bilinear interpolation across neighboring cells.
    const gx = Math.max(0, Math.min(GRID_SIZE - 1e-4, p.x * GRID_SIZE)) - 0.5;
    const gy = Math.max(0, Math.min(GRID_SIZE - 1e-4, p.y * GRID_SIZE)) - 0.5;

    const x0 = Math.floor(gx);
    const y0 = Math.floor(gy);
    const fx = gx - x0;
    const fy = gy - y0;

    // Project unsigned orientation (ox, oy) into 4 soft bins:
    // 0: horizontal (ox > 0), 1: '\' diag (oy > 0), 2: vertical (ox < 0), 3: '/' diag (oy < 0).
    const w0 = Math.max(0, p.ox);
    const w1 = Math.max(0, p.oy);
    const w2 = Math.max(0, -p.ox);
    const w3 = Math.max(0, -p.oy);
    const oSum = w0 + w1 + w2 + w3;
    const b0 = oSum > 1e-6 ? w0 / oSum : 0.25;
    const b1 = oSum > 1e-6 ? w1 / oSum : 0.25;
    const b2 = oSum > 1e-6 ? w2 / oSum : 0.25;
    const b3 = oSum > 1e-6 ? w3 / oSum : 0.25;

    for (let dy = 0; dy <= 1; dy++) {
      const cy = y0 + dy;
      if (cy < 0 || cy >= GRID_SIZE) continue;
      const wy = dy === 0 ? 1 - fy : fy;

      for (let dx = 0; dx <= 1; dx++) {
        const cx = x0 + dx;
        if (cx < 0 || cx >= GRID_SIZE) continue;
        const weight = wy * (dx === 0 ? 1 - fx : fx);
        const base = (cy * GRID_SIZE + cx) * ORIENT_BINS;
        hist[base]! += weight * b0;
        hist[base + 1]! += weight * b1;
        hist[base + 2]! += weight * b2;
        hist[base + 3]! += weight * b3;
      }
    }
  }

  let normSq = 0;
  for (let i = 0; i < DESCRIPTOR_SIZE; i++) {
    const v = hist[i]!;
    normSq += v * v;
  }
  if (normSq > 1e-12) {
    const invNorm = 1 / Math.sqrt(normSq);
    for (let i = 0; i < DESCRIPTOR_SIZE; i++) {
      hist[i]! *= invNorm;
    }
  }

  return hist;
}

/** Computes cosine similarity between two L2-normalized coarse descriptors. */
function descriptorCosineSimilarity(a: Float32Array, b: Float32Array): number {
  let dot = 0;
  for (let i = 0; i < DESCRIPTOR_SIZE; i++) {
    dot += a[i]! * b[i]!;
  }
  return dot;
}

/**
 * Computes the symmetric oriented Chamfer distance between two normalized
 * point clouds (average nearest-neighbor distance from `a` to `b` plus from
 * `b` to `a`, incorporating unsigned stroke orientation).
 */
function symmetricOrientedChamfer(a: OrientedPoint[], b: OrientedPoint[]): number {
  let sumAB = 0;
  for (let i = 0; i < a.length; i++) {
    const pa = a[i]!;
    let minDistSq = Infinity;
    for (let j = 0; j < b.length; j++) {
      const pb = b[j]!;
      const dx = pa.x - pb.x;
      const dy = pa.y - pb.y;
      const dox = pa.ox - pb.ox;
      const doy = pa.oy - pb.oy;
      const distSq = dx * dx + dy * dy + ORIENT_DISTANCE_WEIGHT * (dox * dox + doy * doy);
      if (distSq < minDistSq) {
        minDistSq = distSq;
      }
    }
    sumAB += Math.sqrt(minDistSq);
  }

  let sumBA = 0;
  for (let j = 0; j < b.length; j++) {
    const pb = b[j]!;
    let minDistSq = Infinity;
    for (let i = 0; i < a.length; i++) {
      const pa = a[i]!;
      const dx = pb.x - pa.x;
      const dy = pb.y - pa.y;
      const dox = pb.ox - pa.ox;
      const doy = pb.oy - pa.oy;
      const distSq = dx * dx + dy * dy + ORIENT_DISTANCE_WEIGHT * (dox * dox + doy * doy);
      if (distSq < minDistSq) {
        minDistSq = distSq;
      }
    }
    sumBA += Math.sqrt(minDistSq);
  }

  return (sumAB / a.length + sumBA / b.length) * 0.5;
}

/**
 * Multi-stroke Japanese kanji handwriting recognizer using unsigned-orientation
 * coarse histogram prefiltering and symmetric oriented Chamfer matching.
 */
export class ChamferRecognizer {
  private templates: KanjiTemplate[] = [];

  /**
   * Registers a kanji template from its sampled stroke polylines.
   *
   * @param {string} literal - The kanji character represented by `strokes`.
   * @param {Point[][]} strokes - Ordered stroke polylines for `literal`.
   */
  addTemplate(literal: string, strokes: Point[][]): void {
    const normalized = normalizeGesture(strokes);
    if (!normalized) {
      return;
    }

    this.templates.push({
      literal,
      strokeCount: strokes.length,
      points: normalized.points,
      descriptor: normalized.descriptor,
    });
  }

  /**
   * Returns the total number of registered kanji templates.
   *
   * @return {number} Count of loaded templates.
   */
  getTemplateCount(): number {
    return this.templates.length;
  }

  /**
   * Recognizes a multi-stroke handwriting input and returns the top `k` most
   * similar kanji templates ordered from best (lowest distance) to worst.
   *
   * @param {Point[][]} strokes - User-drawn strokes on the canvas.
   * @param {number} [k=5] - Maximum number of top matches to return.
   * @return {RecognitionMatch[]} Top `k` matching kanji sorted by ascending
   * distance.
   */
  recognizeTopK(strokes: Point[][], k: number = 5): RecognitionMatch[] {
    const nonEmptyStrokes = strokes.filter((s) => s.length > 0);
    if (nonEmptyStrokes.length === 0 || this.templates.length === 0) {
      return [];
    }

    const normalized = normalizeGesture(nonEmptyStrokes);
    if (!normalized) {
      return [];
    }

    const userStrokeCount = nonEmptyStrokes.length;

    // Stage 1: Fast coarse score across all templates using the 4x4x4
    // orientation histogram + gentle stroke-count preference.
    const coarseScored: Array<{ template: KanjiTemplate; sim: number; coarseScore: number }> = [];
    for (const template of this.templates) {
      const sim = descriptorCosineSimilarity(normalized.descriptor, template.descriptor);
      const strokeDiff = Math.min(MAX_STROKE_COUNT_DIFF, Math.abs(template.strokeCount - userStrokeCount));
      const coarseScore = sim - strokeDiff * 0.025;
      coarseScored.push({ template, sim, coarseScore });
    }

    coarseScored.sort((a, b) => b.coarseScore - a.coarseScore);
    const shortlist = coarseScored.slice(0, COARSE_CANDIDATE_COUNT);

    // Stage 2: Exact symmetric oriented Chamfer distance on the top coarse
    // candidates.
    const matches: RecognitionMatch[] = shortlist.map(({ template, sim }) => {
      const chamfer = symmetricOrientedChamfer(normalized.points, template.points);
      const strokeDiff = Math.min(MAX_STROKE_COUNT_DIFF, Math.abs(template.strokeCount - userStrokeCount));
      const distance =
        chamfer +
        COARSE_SCORE_WEIGHT * (1 - sim) +
        STROKE_COUNT_PENALTY * strokeDiff;
      return { literal: template.literal, distance };
    });

    matches.sort((a, b) => a.distance - b.distance);
    return matches.slice(0, k);
  }
}
