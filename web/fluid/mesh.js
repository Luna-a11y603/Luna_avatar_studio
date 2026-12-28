// Luna Avatar Studio (c) 2026 Luna-a11y603 | PolyForm Noncommercial 1.0.0 | https://github.com/Luna-a11y603/Luna_avatar_studio
// FLUID v4: soft-body motion for a painted area of the picture.
import { evaluateMaskWeight } from './mask.js';
const clamp01 = (value)=>Math.max(0, Math.min(1, value));
const smoothstep = (value)=>value * value * (3 - 2 * value);
export function createGridMesh(columns = 32, rows = 32, aspectX = 1, aspectY = 1) {
    if (!Number.isInteger(columns) || !Number.isInteger(rows) || columns < 2 || rows < 2) {
        throw new RangeError('Mesh columns and rows must be integers greater than one.');
    }
    const vertexCount = (columns + 1) * (rows + 1);
    if (vertexCount > 65_535) throw new RangeError('Mesh exceeds the Uint16 index limit.');
    const restPositions = new Float32Array(vertexCount * 2);
    const uvs = new Float32Array(vertexCount * 2);
    const weights = new Float32Array(vertexCount);
    let vertex = 0;
    for(let row = 0; row <= rows; row += 1){
        for(let column = 0; column <= columns; column += 1){
            const x = column / columns;
            const y = row / rows;
            restPositions[vertex * 2] = x;
            restPositions[vertex * 2 + 1] = y;
            uvs[vertex * 2] = x;
            uvs[vertex * 2 + 1] = y;
            vertex += 1;
        }
    }
    const indices = new Uint16Array(columns * rows * 6);
    let index = 0;
    for(let row = 0; row < rows; row += 1){
        for(let column = 0; column < columns; column += 1){
            const topLeft = row * (columns + 1) + column;
            const topRight = topLeft + 1;
            const bottomLeft = topLeft + columns + 1;
            const bottomRight = bottomLeft + 1;
            indices.set([
                topLeft,
                bottomLeft,
                topRight,
                topRight,
                bottomLeft,
                bottomRight
            ], index);
            index += 6;
        }
    }
    return {
        columns,
        rows,
        restPositions,
        uvs,
        indices,
        weights,
        aspectX,
        aspectY
    };
}
export function createAspectGridMesh(width, height, longestAxisCells = 64) {
    if (!(width > 0) || !(height > 0)) throw new RangeError('Image dimensions must be positive.');
    const ratio = width / height;
    const columns = width >= height ? longestAxisCells : Math.max(2, Math.round(longestAxisCells * ratio));
    const rows = height >= width ? longestAxisCells : Math.max(2, Math.round(longestAxisCells / ratio));
    return createGridMesh(columns, rows, width / Math.min(width, height), height / Math.min(width, height));
}
export function meshCellsForViewport(viewportWidth, hardwareConcurrency = 8) {
    return viewportWidth <= 600 || hardwareConcurrency <= 6 ? 48 : 64;
}
export function weightsFromRegion(mesh, region) {
    const weights = new Float32Array(mesh.weights.length);
    for(let vertex = 0; vertex < weights.length; vertex += 1){
        weights[vertex] = evaluateMaskWeight(region, {
            x: mesh.uvs[vertex * 2],
            y: mesh.uvs[vertex * 2 + 1]
        }, mesh.aspectX, mesh.aspectY);
    }
    return weights;
}
function blurHorizontal(source, width, height, radius) {
    const output = new Float32Array(source.length);
    const prefix = new Float32Array(width + 1);
    for(let y = 0; y < height; y += 1){
        prefix[0] = 0;
        for(let x = 0; x < width; x += 1)prefix[x + 1] = prefix[x] + source[y * width + x];
        for(let x = 0; x < width; x += 1){
            const left = Math.max(0, x - radius);
            const right = Math.min(width - 1, x + radius);
            output[y * width + x] = (prefix[right + 1] - prefix[left]) / (right - left + 1);
        }
    }
    return output;
}
function blurVertical(source, width, height, radius) {
    const output = new Float32Array(source.length);
    const prefix = new Float32Array(height + 1);
    for(let x = 0; x < width; x += 1){
        prefix[0] = 0;
        for(let y = 0; y < height; y += 1)prefix[y + 1] = prefix[y] + source[y * width + x];
        for(let y = 0; y < height; y += 1){
            const top = Math.max(0, y - radius);
            const bottom = Math.min(height - 1, y + radius);
            output[y * width + x] = (prefix[bottom + 1] - prefix[top]) / (bottom - top + 1);
        }
    }
    return output;
}
export function softenMaskAlpha(rgba, width, height, radius = Math.max(1, Math.min(24, Math.round(Math.min(width, height) * 0.014)))) {
    if (rgba.length !== width * height * 4) throw new RangeError('Mask data dimensions do not match.');
    let alpha = new Float32Array(width * height);
    for(let index = 0; index < alpha.length; index += 1)alpha[index] = rgba[index * 4 + 3] / 255;
    if (radius <= 0) return alpha;
    alpha = blurHorizontal(alpha, width, height, radius);
    alpha = blurVertical(alpha, width, height, radius);
    const finishRadius = Math.max(1, Math.round(radius * 0.55));
    alpha = blurHorizontal(alpha, width, height, finishRadius);
    return blurVertical(alpha, width, height, finishRadius);
}
function bilinearSample(values, width, height, u, v) {
    const fx = clamp01(u) * (width - 1);
    const fy = clamp01(v) * (height - 1);
    const x0 = Math.floor(fx);
    const y0 = Math.floor(fy);
    const x1 = Math.min(width - 1, x0 + 1);
    const y1 = Math.min(height - 1, y0 + 1);
    const tx = fx - x0;
    const ty = fy - y0;
    const top = values[y0 * width + x0] * (1 - tx) + values[y0 * width + x1] * tx;
    const bottom = values[y1 * width + x0] * (1 - tx) + values[y1 * width + x1] * tx;
    return top * (1 - ty) + bottom * ty;
}
export function sampleMaskWeights(mesh, rgba, width, height, featherRadius) {
    const alpha = softenMaskAlpha(rgba, width, height, featherRadius);
    const weights = new Float32Array(mesh.weights.length);
    for(let vertex = 0; vertex < weights.length; vertex += 1){
        weights[vertex] = smoothstep(clamp01(bilinearSample(alpha, width, height, mesh.uvs[vertex * 2], mesh.uvs[vertex * 2 + 1])));
    }
    return weights;
}
export function pinMeshEdges(mesh, edgeWidth = 0.04) {
    for(let vertex = 0; vertex < mesh.weights.length; vertex += 1){
        const x = mesh.restPositions[vertex * 2];
        const y = mesh.restPositions[vertex * 2 + 1];
        const distance = Math.min(x, y, 1 - x, 1 - y);
        const edgeBlend = edgeWidth <= 0 ? 1 : smoothstep(clamp01(distance / edgeWidth));
        mesh.weights[vertex] *= edgeBlend;
    }
}
