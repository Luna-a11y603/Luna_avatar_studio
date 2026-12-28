// Luna Avatar Studio (c) 2026 Luna-a11y603 | PolyForm Noncommercial 1.0.0 | https://github.com/Luna-a11y603/Luna_avatar_studio
// FLUID v4: soft-body motion for a painted area of the picture.
export const PHYSICS_DT = 1 / 120;
const CONSTRAINT_ITERATIONS = 3;
const clamp = (value, min, max)=>Math.max(min, Math.min(max, value));
const mix = (a, b, amount)=>a + (b - a) * amount;
function scaledDistance(mesh, positions, a, b) {
    const dx = (positions[b * 2] - positions[a * 2]) * mesh.aspectX;
    const dy = (positions[b * 2 + 1] - positions[a * 2 + 1]) * mesh.aspectY;
    return Math.hypot(dx, dy);
}
function signedArea(mesh, positions, a, b, c) {
    const ax = positions[a * 2] * mesh.aspectX;
    const ay = positions[a * 2 + 1] * mesh.aspectY;
    const bx = positions[b * 2] * mesh.aspectX;
    const by = positions[b * 2 + 1] * mesh.aspectY;
    const cx = positions[c * 2] * mesh.aspectX;
    const cy = positions[c * 2 + 1] * mesh.aspectY;
    return 0.5 * ((bx - ax) * (cy - ay) - (by - ay) * (cx - ax));
}
function buildEdges(mesh) {
    const edgeKeys = new Set();
    const edges = [];
    const add = (a, b)=>{
        const first = Math.min(a, b);
        const second = Math.max(a, b);
        const key = `${first}:${second}`;
        if (edgeKeys.has(key)) return;
        edgeKeys.add(key);
        edges.push({
            a: first,
            b: second,
            rest: scaledDistance(mesh, mesh.restPositions, first, second),
            lambda: 0
        });
    };
    for(let row = 0; row <= mesh.rows; row += 1){
        for(let column = 0; column <= mesh.columns; column += 1){
            const vertex = row * (mesh.columns + 1) + column;
            if (column < mesh.columns) add(vertex, vertex + 1);
            if (row < mesh.rows) add(vertex, vertex + mesh.columns + 1);
            if (column < mesh.columns && row < mesh.rows) {
                add(vertex, vertex + mesh.columns + 2);
                add(vertex + 1, vertex + mesh.columns + 1);
            }
        }
    }
    return edges;
}
function buildAreas(mesh) {
    const areas = [];
    for(let index = 0; index < mesh.indices.length; index += 3){
        const a = mesh.indices[index];
        const b = mesh.indices[index + 1];
        const c = mesh.indices[index + 2];
        const restArea = signedArea(mesh, mesh.restPositions, a, b, c);
        areas.push({
            a,
            b,
            c,
            minimum: Math.abs(restArea) * 0.18,
            restSign: Math.sign(restArea) || 1
        });
    }
    return areas;
}
function buildShapeComponents(mesh) {
    const visited = new Uint8Array(mesh.weights.length);
    const components = [];
    const stride = mesh.columns + 1;
    for(let start = 0; start < mesh.weights.length; start += 1){
        if (visited[start] || mesh.weights[start] <= 0.001) continue;
        const queue = [
            start
        ];
        const vertices = [];
        visited[start] = 1;
        while(queue.length > 0){
            const vertex = queue.pop();
            vertices.push(vertex);
            const row = Math.floor(vertex / stride);
            const column = vertex % stride;
            const neighbors = [
                column > 0 ? vertex - 1 : -1,
                column < mesh.columns ? vertex + 1 : -1,
                row > 0 ? vertex - stride : -1,
                row < mesh.rows ? vertex + stride : -1
            ];
            for (const neighbor of neighbors){
                if (neighbor >= 0 && !visited[neighbor] && mesh.weights[neighbor] > 0.001) {
                    visited[neighbor] = 1;
                    queue.push(neighbor);
                }
            }
        }
        let restCenterX = 0;
        let restCenterY = 0;
        let totalWeight = 0;
        for (const vertex of vertices){
            const weight = mesh.weights[vertex];
            restCenterX += mesh.restPositions[vertex * 2] * mesh.aspectX * weight;
            restCenterY += mesh.restPositions[vertex * 2 + 1] * mesh.aspectY * weight;
            totalWeight += weight;
        }
        components.push({
            vertices,
            restCenterX: restCenterX / totalWeight,
            restCenterY: restCenterY / totalWeight
        });
    }
    return components;
}
export class FluidConstraintBody {
    mesh;
    positions;
    velocities;
    renderPositions;
    frame = {
        x: 0,
        y: 0
    };
    frameVelocity = {
        x: 0,
        y: 0
    };
    frameAcceleration = {
        x: 0,
        y: 0
    };
    previous;
    edges;
    areas;
    components;
    drag = null;
    constructor(mesh){
        this.mesh = mesh;
        this.positions = new Float64Array(mesh.restPositions);
        this.previous = new Float64Array(mesh.restPositions);
        this.velocities = new Float64Array(mesh.restPositions.length);
        this.renderPositions = new Float32Array(mesh.restPositions);
        this.edges = buildEdges(mesh);
        this.areas = buildAreas(mesh);
        this.components = buildShapeComponents(mesh);
    }
    reset() {
        this.positions.set(this.mesh.restPositions);
        this.previous.set(this.mesh.restPositions);
        this.velocities.fill(0);
        this.renderPositions.set(this.mesh.restPositions);
        this.frame.x = 0;
        this.frame.y = 0;
        this.frameVelocity.x = 0;
        this.frameVelocity.y = 0;
        this.frameAcceleration.x = 0;
        this.frameAcceleration.y = 0;
        this.drag = null;
    }
    beginDrag(point, mode = 'whole') {
        if (!this.mesh.weights.some((weight)=>weight > 0.01)) return false;
        let influence = null;
        if (mode === 'local') {
            let nearest = -1;
            let nearestDistance = Number.POSITIVE_INFINITY;
            for(let vertex = 0; vertex < this.mesh.weights.length; vertex += 1){
                if (this.mesh.weights[vertex] <= 0.01) continue;
                const dx = (this.positions[vertex * 2] - point.x) * this.mesh.aspectX;
                const dy = (this.positions[vertex * 2 + 1] - point.y) * this.mesh.aspectY;
                const distance = Math.hypot(dx, dy);
                if (distance < nearestDistance) {
                    nearest = vertex;
                    nearestDistance = distance;
                }
            }
            if (nearest < 0 || nearestDistance > 0.2) return false;
            influence = new Float32Array(this.mesh.weights.length);
            const centerX = this.mesh.restPositions[nearest * 2];
            const centerY = this.mesh.restPositions[nearest * 2 + 1];
            for(let vertex = 0; vertex < influence.length; vertex += 1){
                const dx = (this.mesh.restPositions[vertex * 2] - centerX) * this.mesh.aspectX;
                const dy = (this.mesh.restPositions[vertex * 2 + 1] - centerY) * this.mesh.aspectY;
                const radial = clamp(1 - Math.hypot(dx, dy) / 0.26, 0, 1);
                influence[vertex] = radial * radial * this.mesh.weights[vertex];
            }
        }
        this.drag = {
            mode,
            origin: {
                ...point
            },
            current: {
                ...point
            },
            frameOrigin: {
                ...this.frame
            },
            influence,
            velocity: {
                x: 0,
                y: 0
            }
        };
        return true;
    }
    updateDrag(point, elapsedSeconds) {
        if (!this.drag) return;
        const dt = clamp(elapsedSeconds, 1 / 240, 0.25);
        const bounded = {
            x: clamp(point.x, -0.25, 1.25),
            y: clamp(point.y, -0.25, 1.25)
        };
        let velocityX = (bounded.x - this.drag.current.x) / dt;
        let velocityY = (bounded.y - this.drag.current.y) / dt;
        const speed = Math.hypot(velocityX, velocityY);
        if (speed > 3.5) {
            velocityX *= 3.5 / speed;
            velocityY *= 3.5 / speed;
        }
        this.drag.velocity.x = velocityX;
        this.drag.velocity.y = velocityY;
        this.drag.current = bounded;
    }
    endDrag(releaseDelaySeconds = 0) {
        if (!this.drag) return;
        if (this.drag.mode === 'local' && this.drag.influence) {
            const freshness = clamp(1 - releaseDelaySeconds / 0.12, 0, 1);
            for(let vertex = 0; vertex < this.mesh.weights.length; vertex += 1){
                const influence = this.drag.influence[vertex];
                this.velocities[vertex * 2] += this.drag.velocity.x * influence * freshness * 0.3;
                this.velocities[vertex * 2 + 1] += this.drag.velocity.y * influence * freshness * 0.3;
            }
        }
        this.drag = null;
    }
    isDragging() {
        return this.drag !== null;
    }
    step(settings, timeSeconds, autoFrameTarget) {
        const parameters = this.parameters(settings);
        this.updateFrame(settings, timeSeconds, autoFrameTarget);
        this.previous.set(this.positions);
        let localDx = this.drag?.mode === 'local' ? this.drag.current.x - this.drag.origin.x : 0;
        let localDy = this.drag?.mode === 'local' ? this.drag.current.y - this.drag.origin.y : 0;
        const localDistance = Math.hypot(localDx * this.mesh.aspectX, localDy * this.mesh.aspectY);
        if (localDistance > 0.14) {
            localDx *= 0.14 / localDistance;
            localDy *= 0.14 / localDistance;
        }
        for(let vertex = 0; vertex < this.mesh.weights.length; vertex += 1){
            const weight = this.mesh.weights[vertex];
            const offset = vertex * 2;
            if (weight <= 0.001) {
                this.positions[offset] = this.mesh.restPositions[offset];
                this.positions[offset + 1] = this.mesh.restPositions[offset + 1];
                this.velocities[offset] = 0;
                this.velocities[offset + 1] = 0;
                continue;
            }
            let accelerationX = -this.frameAcceleration.x * parameters.inputGain * weight;
            let accelerationY = -this.frameAcceleration.y * parameters.inputGain * weight;
            if (this.drag?.mode === 'local' && this.drag.influence) {
                const influence = this.drag.influence[vertex];
                const currentOffsetX = this.positions[offset] - this.mesh.restPositions[offset];
                const currentOffsetY = this.positions[offset + 1] - this.mesh.restPositions[offset + 1];
                accelerationX += (localDx - currentOffsetX) * 190 * influence;
                accelerationY += (localDy - currentOffsetY) * 190 * influence;
            }
            this.velocities[offset] += accelerationX * PHYSICS_DT;
            this.velocities[offset + 1] += accelerationY * PHYSICS_DT;
            this.positions[offset] += this.velocities[offset] * PHYSICS_DT;
            this.positions[offset + 1] += this.velocities[offset + 1] * PHYSICS_DT;
        }
        for (const edge of this.edges)edge.lambda = 0;
        for(let iteration = 0; iteration < CONSTRAINT_ITERATIONS; iteration += 1){
            this.solveTethers(parameters.tetherCompliance);
            for (const edge of this.edges)this.solveDistance(edge, parameters.distanceCompliance, false, parameters.maxStretchRatio);
            this.solveShapeMatching(parameters.shapeStrength / CONSTRAINT_ITERATIONS);
            for(let vertex = 0; vertex < this.mesh.weights.length; vertex += 1){
                if (this.mesh.weights[vertex] > 0.001) this.limitDisplacement(vertex, parameters.maxDisplacement);
            }
            for (const area of this.areas)this.solveArea(area);
            for (const edge of this.edges)this.solveDistance(edge, 0, true, parameters.maxStretchRatio);
        }
        for(let hardPass = 0; hardPass < 1; hardPass += 1){
            for (const area of this.areas)this.solveArea(area);
            for (const edge of this.edges)this.solveDistance(edge, 0, true, parameters.maxStretchRatio);
        }
        const damping = Math.exp(-parameters.dampingRate * PHYSICS_DT);
        for(let vertex = 0; vertex < this.mesh.weights.length; vertex += 1){
            const offset = vertex * 2;
            if (this.mesh.weights[vertex] <= 0.001) continue;
            let velocityX = (this.positions[offset] - this.previous[offset]) / PHYSICS_DT * damping;
            let velocityY = (this.positions[offset + 1] - this.previous[offset + 1]) / PHYSICS_DT * damping;
            const speed = Math.hypot(velocityX * this.mesh.aspectX, velocityY * this.mesh.aspectY);
            if (speed > parameters.maxSpeed) {
                const scale = parameters.maxSpeed / speed;
                velocityX *= scale;
                velocityY *= scale;
            }
            this.velocities[offset] = velocityX;
            this.velocities[offset + 1] = velocityY;
            this.renderPositions[offset] = this.positions[offset];
            this.renderPositions[offset + 1] = this.positions[offset + 1];
        }
    }
    parameters(settings) {
        const intensity = clamp(settings.intensity / 100, 0, 1);
        const elasticity = clamp(settings.elasticity / 100, 0, 1);
        const settling = clamp(settings.settling / 100, 0, 1);
        const cohesion = clamp(settings.cohesion / 100, 0, 1);
        return {
            inputGain: mix(0.5, 2.8, intensity * intensity),
            tetherCompliance: mix(0.00035, 0.0045, elasticity * elasticity),
            distanceCompliance: mix(0.000004, 0.00032, elasticity * elasticity),
            shapeStrength: mix(0.003, 0.32, cohesion * cohesion),
            dampingRate: mix(0.7, 10, settling * settling),
            maxStretchRatio: mix(1.08, 1.3, elasticity),
            maxDisplacement: mix(0.025, 0.2, intensity),
            maxSpeed: mix(0.8, 4.2, intensity)
        };
    }
    updateFrame(settings, timeSeconds, autoFrameTarget) {
        const intensity = clamp(settings.intensity / 100, 0, 1);
        let target = autoFrameTarget ?? this.autoFrameTarget(settings, timeSeconds, intensity);
        const wholeDrag = this.drag?.mode === 'whole' ? this.drag : null;
        if (wholeDrag) {
            const dx = (wholeDrag.current.x - wholeDrag.origin.x) * 0.32;
            const dy = (wholeDrag.current.y - wholeDrag.origin.y) * 0.32;
            const distance = Math.hypot(dx, dy);
            const scale = distance > 0.08 ? 0.08 / distance : 1;
            target = {
                x: wholeDrag.frameOrigin.x + dx * scale,
                y: wholeDrag.frameOrigin.y + dy * scale
            };
        }
        const stiffness = wholeDrag ? 220 : 78;
        const damping = wholeDrag ? 25 : 13.8;
        this.frameAcceleration.x = (target.x - this.frame.x) * stiffness - this.frameVelocity.x * damping;
        this.frameAcceleration.y = (target.y - this.frame.y) * stiffness - this.frameVelocity.y * damping;
        this.frameVelocity.x += this.frameAcceleration.x * PHYSICS_DT;
        this.frameVelocity.y += this.frameAcceleration.y * PHYSICS_DT;
        this.frame.x += this.frameVelocity.x * PHYSICS_DT;
        this.frame.y += this.frameVelocity.y * PHYSICS_DT;
    }
    autoFrameTarget(settings, timeSeconds, intensity) {
        if (settings.autoMotion === 'still' || intensity <= 0) return {
            x: 0,
            y: 0
        };
        const cyclesPerSecond = mix(0.32, 1.25, clamp(settings.speed / 100, 0, 1));
        const phase = timeSeconds * cyclesPerSecond * Math.PI * 2;
        if (settings.autoMotion === 'bounce') return {
            x: Math.sin(phase) * 0.012 * intensity,
            y: -Math.abs(Math.sin(phase)) * 0.055 * intensity
        };
        if (settings.autoMotion === 'orbit') return {
            x: Math.sin(phase) * 0.04 * intensity,
            y: Math.cos(phase) * 0.028 * intensity
        };
        return {
            x: Math.sin(phase) * 0.052 * intensity,
            y: Math.sin(phase * 2 + 0.7) * 0.012 * intensity
        };
    }
    inverseMass(vertex) {
        return this.mesh.weights[vertex] <= 0.001 ? 0 : Math.max(0.05, this.mesh.weights[vertex]);
    }
    solveTethers(compliance) {
        const alpha = compliance / (PHYSICS_DT * PHYSICS_DT);
        for(let vertex = 0; vertex < this.mesh.weights.length; vertex += 1){
            const inverseMass = this.inverseMass(vertex);
            if (inverseMass === 0) continue;
            const offset = vertex * 2;
            const dx = (this.positions[offset] - this.mesh.restPositions[offset]) * this.mesh.aspectX;
            const dy = (this.positions[offset + 1] - this.mesh.restPositions[offset + 1]) * this.mesh.aspectY;
            const distance = Math.hypot(dx, dy);
            if (distance <= 1e-9) continue;
            const correction = distance / (inverseMass + alpha) * inverseMass;
            this.positions[offset] -= dx / distance * correction / this.mesh.aspectX;
            this.positions[offset + 1] -= dy / distance * correction / this.mesh.aspectY;
        }
    }
    solveDistance(edge, compliance, maximumOnly, maximumRatio) {
        const weightA = this.inverseMass(edge.a);
        const weightB = this.inverseMass(edge.b);
        const totalWeight = weightA + weightB;
        if (totalWeight === 0) return;
        const ax = this.positions[edge.a * 2] * this.mesh.aspectX;
        const ay = this.positions[edge.a * 2 + 1] * this.mesh.aspectY;
        const bx = this.positions[edge.b * 2] * this.mesh.aspectX;
        const by = this.positions[edge.b * 2 + 1] * this.mesh.aspectY;
        const dx = bx - ax;
        const dy = by - ay;
        const distance = Math.hypot(dx, dy);
        if (distance <= 1e-9) return;
        const target = maximumOnly ? edge.rest * maximumRatio : edge.rest;
        const constraint = distance - target;
        if (maximumOnly && constraint <= 0) return;
        const alpha = compliance / (PHYSICS_DT * PHYSICS_DT);
        const previousLambda = maximumOnly ? 0 : edge.lambda;
        const deltaLambda = (-constraint - alpha * previousLambda) / (totalWeight + alpha);
        if (!maximumOnly) edge.lambda += deltaLambda;
        const correctionX = dx / distance * deltaLambda;
        const correctionY = dy / distance * deltaLambda;
        this.positions[edge.a * 2] -= correctionX * weightA / this.mesh.aspectX;
        this.positions[edge.a * 2 + 1] -= correctionY * weightA / this.mesh.aspectY;
        this.positions[edge.b * 2] += correctionX * weightB / this.mesh.aspectX;
        this.positions[edge.b * 2 + 1] += correctionY * weightB / this.mesh.aspectY;
    }
    solveArea(area) {
        const orientedArea = signedArea(this.mesh, this.positions, area.a, area.b, area.c) * area.restSign;
        if (orientedArea >= area.minimum) return;
        const ax = this.positions[area.a * 2] * this.mesh.aspectX;
        const ay = this.positions[area.a * 2 + 1] * this.mesh.aspectY;
        const bx = this.positions[area.b * 2] * this.mesh.aspectX;
        const by = this.positions[area.b * 2 + 1] * this.mesh.aspectY;
        const cx = this.positions[area.c * 2] * this.mesh.aspectX;
        const cy = this.positions[area.c * 2 + 1] * this.mesh.aspectY;
        const gradientAx = (by - cy) * 0.5 * area.restSign;
        const gradientAy = (cx - bx) * 0.5 * area.restSign;
        const gradientBx = (cy - ay) * 0.5 * area.restSign;
        const gradientBy = (ax - cx) * 0.5 * area.restSign;
        const gradientCx = (ay - by) * 0.5 * area.restSign;
        const gradientCy = (bx - ax) * 0.5 * area.restSign;
        const weightA = this.inverseMass(area.a);
        const weightB = this.inverseMass(area.b);
        const weightC = this.inverseMass(area.c);
        const denominator = weightA * (gradientAx ** 2 + gradientAy ** 2) + weightB * (gradientBx ** 2 + gradientBy ** 2) + weightC * (gradientCx ** 2 + gradientCy ** 2);
        if (denominator <= 1e-12) return;
        const deltaLambda = (area.minimum - orientedArea) / denominator;
        this.positions[area.a * 2] += gradientAx * deltaLambda * weightA / this.mesh.aspectX;
        this.positions[area.a * 2 + 1] += gradientAy * deltaLambda * weightA / this.mesh.aspectY;
        this.positions[area.b * 2] += gradientBx * deltaLambda * weightB / this.mesh.aspectX;
        this.positions[area.b * 2 + 1] += gradientBy * deltaLambda * weightB / this.mesh.aspectY;
        this.positions[area.c * 2] += gradientCx * deltaLambda * weightC / this.mesh.aspectX;
        this.positions[area.c * 2 + 1] += gradientCy * deltaLambda * weightC / this.mesh.aspectY;
    }
    solveShapeMatching(strength) {
        if (strength <= 0) return;
        for (const component of this.components){
            let centerX = 0;
            let centerY = 0;
            let totalWeight = 0;
            for (const vertex of component.vertices){
                const weight = this.mesh.weights[vertex];
                centerX += this.positions[vertex * 2] * this.mesh.aspectX * weight;
                centerY += this.positions[vertex * 2 + 1] * this.mesh.aspectY * weight;
                totalWeight += weight;
            }
            if (totalWeight <= 0) continue;
            centerX /= totalWeight;
            centerY /= totalWeight;
            let cosineTerm = 0;
            let sineTerm = 0;
            for (const vertex of component.vertices){
                const weight = this.mesh.weights[vertex];
                const restX = this.mesh.restPositions[vertex * 2] * this.mesh.aspectX - component.restCenterX;
                const restY = this.mesh.restPositions[vertex * 2 + 1] * this.mesh.aspectY - component.restCenterY;
                const currentX = this.positions[vertex * 2] * this.mesh.aspectX - centerX;
                const currentY = this.positions[vertex * 2 + 1] * this.mesh.aspectY - centerY;
                cosineTerm += (restX * currentX + restY * currentY) * weight;
                sineTerm += (restX * currentY - restY * currentX) * weight;
            }
            const length = Math.hypot(cosineTerm, sineTerm);
            const cosine = length > 1e-9 ? cosineTerm / length : 1;
            const sine = length > 1e-9 ? sineTerm / length : 0;
            for (const vertex of component.vertices){
                const restX = this.mesh.restPositions[vertex * 2] * this.mesh.aspectX - component.restCenterX;
                const restY = this.mesh.restPositions[vertex * 2 + 1] * this.mesh.aspectY - component.restCenterY;
                const targetX = centerX + restX * cosine - restY * sine;
                const targetY = centerY + restX * sine + restY * cosine;
                const blend = strength * this.mesh.weights[vertex];
                this.positions[vertex * 2] += (targetX - this.positions[vertex * 2] * this.mesh.aspectX) * blend / this.mesh.aspectX;
                this.positions[vertex * 2 + 1] += (targetY - this.positions[vertex * 2 + 1] * this.mesh.aspectY) * blend / this.mesh.aspectY;
            }
        }
    }
    limitDisplacement(vertex, maximum) {
        const offset = vertex * 2;
        const dx = (this.positions[offset] - this.mesh.restPositions[offset]) * this.mesh.aspectX;
        const dy = (this.positions[offset + 1] - this.mesh.restPositions[offset + 1]) * this.mesh.aspectY;
        const distance = Math.hypot(dx, dy);
        if (distance <= maximum) return;
        const scale = maximum / distance;
        this.positions[offset] = this.mesh.restPositions[offset] + dx * scale / this.mesh.aspectX;
        this.positions[offset + 1] = this.mesh.restPositions[offset + 1] + dy * scale / this.mesh.aspectY;
    }
}
