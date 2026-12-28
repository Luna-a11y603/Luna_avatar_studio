// Luna Avatar Studio (c) 2026 Luna-a11y603 | PolyForm Noncommercial 1.0.0 | https://github.com/Luna-a11y603/Luna_avatar_studio
// FLUID v4: soft-body motion for a painted area of the picture.
const clamp01 = (value)=>Math.max(0, Math.min(1, value));
const smoothstep = (value)=>{
    const t = clamp01(value);
    return t * t * (3 - 2 * t);
};
export function emptyMaskRegion() {
    return {
        baseFill: 0,
        operations: []
    };
}
export function cloneMaskRegion(region) {
    return {
        baseFill: region.baseFill,
        operations: region.operations.map((operation)=>({
                ...operation,
                points: operation.points.map((point)=>({
                        ...point
                    }))
            }))
    };
}
export function hasMaskContent(region) {
    const candidates = [];
    if (region.baseFill === 1) {
        for(let y = 0; y <= 8; y += 1)for(let x = 0; x <= 8; x += 1)candidates.push({
            x: x / 8,
            y: y / 8
        });
    }
    for (const operation of region.operations){
        if (operation.operation !== 'add') continue;
        candidates.push(...operation.points);
        for(let index = 1; index < operation.points.length; index += 1){
            candidates.push({
                x: (operation.points[index - 1].x + operation.points[index].x) * 0.5,
                y: (operation.points[index - 1].y + operation.points[index].y) * 0.5
            });
        }
        if (operation.kind === 'polygon' && operation.points.length > 0) {
            candidates.push({
                x: operation.points.reduce((sum, point)=>sum + point.x, 0) / operation.points.length,
                y: operation.points.reduce((sum, point)=>sum + point.y, 0) / operation.points.length
            });
        }
    }
    return candidates.some((point)=>evaluateMaskWeight(region, point) > 0.01);
}
function pointToSegmentDistance(point, start, end, aspectX, aspectY) {
    const px = point.x * aspectX;
    const py = point.y * aspectY;
    const ax = start.x * aspectX;
    const ay = start.y * aspectY;
    const bx = end.x * aspectX;
    const by = end.y * aspectY;
    const dx = bx - ax;
    const dy = by - ay;
    const lengthSquared = dx * dx + dy * dy;
    const t = lengthSquared <= 1e-12 ? 0 : clamp01(((px - ax) * dx + (py - ay) * dy) / lengthSquared);
    return Math.hypot(px - (ax + dx * t), py - (ay + dy * t));
}
function distanceToPath(point, points, aspectX, aspectY, closed = false) {
    if (points.length === 0) return Number.POSITIVE_INFINITY;
    if (points.length === 1) return pointToSegmentDistance(point, points[0], points[0], aspectX, aspectY);
    let distance = Number.POSITIVE_INFINITY;
    const segmentCount = closed ? points.length : points.length - 1;
    for(let index = 0; index < segmentCount; index += 1){
        distance = Math.min(distance, pointToSegmentDistance(point, points[index], points[(index + 1) % points.length], aspectX, aspectY));
    }
    return distance;
}
function insidePolygon(point, polygon) {
    let inside = false;
    for(let current = 0, previous = polygon.length - 1; current < polygon.length; previous = current, current += 1){
        const a = polygon[current];
        const b = polygon[previous];
        if (a.y > point.y !== b.y > point.y && point.x < (b.x - a.x) * (point.y - a.y) / (b.y - a.y) + a.x) inside = !inside;
    }
    return inside;
}
function operationInfluence(operation, point, aspectX, aspectY) {
    if (operation.kind === 'stroke') {
        const distance = distanceToPath(point, operation.points, aspectX, aspectY);
        const softStart = operation.radius * 0.68;
        return 1 - smoothstep((distance - softStart) / Math.max(1e-6, operation.radius - softStart));
    }
    if (operation.points.length < 3) return 0;
    const inside = insidePolygon(point, operation.points);
    const edgeDistance = distanceToPath(point, operation.points, aspectX, aspectY, true);
    if (inside) return 1;
    return 1 - smoothstep(edgeDistance / Math.max(1e-6, operation.feather));
}
export function evaluateMaskWeight(region, point, aspectX = 1, aspectY = 1) {
    let weight = region.baseFill;
    for (const operation of region.operations){
        const influence = operationInfluence(operation, point, aspectX, aspectY);
        weight = operation.operation === 'add' ? Math.max(weight, influence) : weight * (1 - influence);
    }
    return smoothstep(clamp01(weight));
}
export function renderMaskRegion(context, region, width, height, color = '#ff8a3c') {
    context.clearRect(0, 0, width, height);
    if (region.baseFill === 1) {
        context.fillStyle = color;
        context.fillRect(0, 0, width, height);
    }
    const minimumEdge = Math.min(width, height);
    for (const operation of region.operations){
        if (operation.points.length === 0) continue;
        context.save();
        context.globalCompositeOperation = operation.operation === 'add' ? 'source-over' : 'destination-out';
        context.fillStyle = color;
        context.strokeStyle = color;
        context.lineCap = 'round';
        context.lineJoin = 'round';
        context.beginPath();
        context.moveTo(operation.points[0].x * width, operation.points[0].y * height);
        for (const point of operation.points.slice(1))context.lineTo(point.x * width, point.y * height);
        if (operation.kind === 'polygon') {
            context.closePath();
            context.fill();
        } else if (operation.points.length === 1) {
            const point = operation.points[0];
            context.arc(point.x * width, point.y * height, operation.radius * minimumEdge, 0, Math.PI * 2);
            context.fill();
        } else {
            context.lineWidth = operation.radius * minimumEdge * 2;
            context.stroke();
        }
        context.restore();
    }
}
