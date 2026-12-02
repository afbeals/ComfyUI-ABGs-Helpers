// LiteGraph LinkRenderType / LinkDirection use the same values in both node renderers.
const STRAIGHT = 0;
const LINEAR = 1;
const vectors = { 1: [0, -1], 2: [0, 1], 3: [-1, 0], 4: [1, 0] };

function extend(point, direction, length) {
  const [dx, dy] = vectors[direction] ?? [0, 0];
  return [point[0] + dx * length, point[1] + dy * length];
}

function angle(from, to) {
  return Math.atan2(to[1] - from[1], to[0] - from[0]);
}

export function styledSegment(start, end, startDirection, endDirection, mode) {
  if (mode === STRAIGHT || mode === LINEAR) {
    const length = mode === STRAIGHT ? 10 : 15;
    const a = extend(start, startDirection, length);
    const b = extend(end, endDirection, length);
    const center = [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2];
    if (mode === LINEAR) {
      return { points: [start, a, b, end], center, angle: angle(a, b) };
    }
    const top = [center[0], a[1]];
    const bottom = [center[0], b[1]];
    return {
      points: [start, a, top, bottom, b, end],
      center,
      angle: angle(...(a[1] === b[1] ? [a, b] : [top, bottom])),
    };
  }

  const length = Math.hypot(end[0] - start[0], end[1] - start[1]) / 4;
  const a = extend(start, startDirection, length);
  const b = extend(end, endDirection, length);
  return {
    curve: [a, b, end],
    center: [0, 1].map((axis) => (start[axis] + 3 * a[axis] + 3 * b[axis] + end[axis]) / 8),
    angle: Math.atan2(end[1] + b[1] - a[1] - start[1], end[0] + b[0] - a[0] - start[0]),
  };
}

export function drawMarker(ctx, marker, shape, size, color) {
  const circle = shape === 1 || shape === 'circle';
  const arrow = shape === 2 || shape === 'arrow';
  if ((!circle && !arrow) || !marker?.center?.every(Number.isFinite)) return;
  ctx.save();
  ctx.translate(...marker.center);
  ctx.rotate(marker.angle || 0);
  ctx.fillStyle = color;
  ctx.beginPath();
  if (arrow) {
    ctx.moveTo(size * 1.35, 0);
    ctx.lineTo(-size * 0.75, -size);
    ctx.lineTo(-size * 0.75, size);
    ctx.closePath();
  } else {
    ctx.arc(0, 0, size, 0, 2 * Math.PI);
  }
  ctx.fill();
  ctx.restore();
}
