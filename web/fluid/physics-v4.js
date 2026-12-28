// Luna Avatar Studio (c) 2026 Luna-a11y603 | PolyForm Noncommercial 1.0.0 | https://github.com/Luna-a11y603/Luna_avatar_studio
// FLUID v4: soft-body motion for a painted area of the picture.
import { FluidConstraintBody, PHYSICS_DT } from './fluidBase.js';
const MAX_FLUID_CATCH_UP_STEPS = 4;
const MAX_FLUID_DEBT_SECONDS = 0.25;
const clamp = (value, minimum, maximum)=>Math.max(minimum, Math.min(maximum, value));
const mix = (from, to, amount)=>from + (to - from) * amount;
const smoothstep = (value)=>value * value * (3 - 2 * value);
function scaledDistance(mesh, positions, a, b) {
    const dx = (positions[b * 2] - positions[a * 2]) * mesh.aspectX;
    const dy = (positions[b * 2 + 1] - positions[a * 2 + 1]) * mesh.aspectY;
    return Math.hypot(dx, dy);
}
function signedDoubleArea(mesh, positions, a, b, c) {
    const ax = positions[a * 2] * mesh.aspectX;
    const ay = positions[a * 2 + 1] * mesh.aspectY;
    const bx = positions[b * 2] * mesh.aspectX;
    const by = positions[b * 2 + 1] * mesh.aspectY;
    const cx = positions[c * 2] * mesh.aspectX;
    const cy = positions[c * 2 + 1] * mesh.aspectY;
    return (bx - ax) * (cy - ay) - (by - ay) * (cx - ax);
}
function buildPresentationEdges(mesh) {
    const edges = [];
    const add = (a, b)=>edges.push({
            a,
            b,
            rest: scaledDistance(mesh, mesh.restPositions, a, b)
        });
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
function buildPresentationAreas(mesh) {
    const areas = [];
    for(let index = 0; index < mesh.indices.length; index += 3){
        const a = mesh.indices[index];
        const b = mesh.indices[index + 1];
        const c = mesh.indices[index + 2];
        const restArea = signedDoubleArea(mesh, mesh.restPositions, a, b, c);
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
export function advanceFluidTime(accumulator, elapsedSeconds, advance, maxSteps = MAX_FLUID_CATCH_UP_STEPS) {
    const requested = Math.max(0, accumulator) + clamp(elapsedSeconds, 0, MAX_FLUID_DEBT_SECONDS);
    let remaining = requested;
    let steps = 0;
    while(remaining + 1e-12 >= PHYSICS_DT && steps < maxSteps){
        advance();
        remaining -= PHYSICS_DT;
        steps += 1;
    }
    let droppedSeconds = Math.max(0, elapsedSeconds - MAX_FLUID_DEBT_SECONDS);
    if (remaining >= PHYSICS_DT) {
        const preservedFraction = remaining % PHYSICS_DT;
        droppedSeconds += remaining - preservedFraction;
        remaining = preservedFraction;
    }
    return {
        accumulator: Math.max(0, remaining),
        steps,
        droppedSeconds,
        alpha: clamp(remaining / PHYSICS_DT, 0, 1)
    };
}
function fluidMaskWeight(weight) {
    const bounded = clamp(weight, 0, 1);
    if (bounded <= 0 || bounded >= 0.82) return bounded;
    const edge = smoothstep(bounded / 0.82);
    return bounded * (0.28 + edge * 0.72);
}
function fluidSettings(settings) {
    return {
        ...settings,
        intensity: clamp(settings.inputStrength ?? settings.intensity, 0, 100),
        elasticity: clamp(settings.elasticity, 0, 100),
        settling: clamp(settings.settling, 0, 100),
        cohesion: clamp(settings.cohesion, 0, 100),
        autoMotion: 'still'
    };
}
function activeMaskCoverage(weights) {
    let total = 0;
    let active = 0;
    for (const rawWeight of weights){
        const weight = fluidMaskWeight(rawWeight);
        if (weight <= 0) continue;
        total += weight;
        active += 1;
    }
    return active > 0 ? total / active : 0;
}
function gravityDirection(settings) {
    const strength = clamp(settings.gravityStrength ?? 0, 0, 2);
    switch(settings.gravityDirection ?? 'none'){
        case 'down':
            return {
                x: 0,
                y: strength
            };
        case 'up':
            return {
                x: 0,
                y: -strength
            };
        case 'left':
            return {
                x: -strength,
                y: 0
            };
        case 'right':
            return {
                x: strength,
                y: 0
            };
        default:
            return {
                x: 0,
                y: 0
            };
    }
}
export class FluidBodySimulation {
    base;
    mesh;
    renderPositions;
    renderFrame = {
        x: 0,
        y: 0
    };
    previousPresentation;
    currentPresentation;
    presentationEdges;
    presentationAreas;
    secondaryOffsets;
    secondaryVelocities;
    phaseX;
    phaseY;
    axisX;
    axisY;
    previousFrame = {
        x: 0,
        y: 0
    };
    presentationMaxStretchRatio = 1.3;
    maskCoverage;
    hasStepped = false;
    constructor(mesh){
        this.mesh = mesh;
        this.base = new FluidConstraintBody(mesh);
        this.renderPositions = new Float32Array(mesh.restPositions);
        this.previousPresentation = new Float64Array(mesh.restPositions);
        this.currentPresentation = new Float64Array(mesh.restPositions);
        this.presentationEdges = buildPresentationEdges(mesh);
        this.presentationAreas = buildPresentationAreas(mesh);
        this.secondaryOffsets = new Float64Array(mesh.restPositions.length);
        this.secondaryVelocities = new Float64Array(mesh.restPositions.length);
        this.phaseX = new Float64Array(mesh.weights.length);
        this.phaseY = new Float64Array(mesh.weights.length);
        this.axisX = new Float64Array(mesh.weights.length);
        this.axisY = new Float64Array(mesh.weights.length);
        this.maskCoverage = activeMaskCoverage(mesh.weights);
        this.initializeSpatialField();
    }
    get positions() {
        return this.base.positions;
    }
    get velocities() {
        return this.base.velocities;
    }
    get frame() {
        return this.base.frame;
    }
    get frameVelocity() {
        return this.base.frameVelocity;
    }
    get frameAcceleration() {
        return this.base.frameAcceleration;
    }
    reset() {
        this.base.reset();
        this.previousPresentation.set(this.mesh.restPositions);
        this.currentPresentation.set(this.mesh.restPositions);
        this.renderPositions.set(this.mesh.restPositions);
        this.secondaryOffsets.fill(0);
        this.secondaryVelocities.fill(0);
        this.previousFrame = {
            x: 0,
            y: 0
        };
        this.renderFrame.x = 0;
        this.renderFrame.y = 0;
        this.hasStepped = false;
    }
    beginDrag(point, mode = 'whole') {
        return this.base.beginDrag(point, mode);
    }
    updateDrag(point, elapsedSeconds) {
        this.base.updateDrag(point, elapsedSeconds);
    }
    endDrag(releaseDelaySeconds = 0) {
        this.base.endDrag(releaseDelaySeconds);
    }
    isDragging() {
        return this.base.isDragging();
    }
    step(settings, timeSeconds) {
        this.previousPresentation.set(this.currentPresentation);
        this.previousFrame = {
            ...this.base.frame
        };
        const constrainedSettings = fluidSettings(settings);
        const stretchControl = clamp((settings.maxStretch ?? settings.elasticity) / 100, 0, 1);
        this.presentationMaxStretchRatio = mix(1.08, 1.3, stretchControl);
        this.base.step(constrainedSettings, timeSeconds, this.autoFrameTarget(settings, timeSeconds));
        this.stabilizeBasePose();
        this.updateSecondaryField(settings, timeSeconds);
        this.commitCurrentPresentation();
        this.normalizePreviousPresentation();
        this.hasStepped = true;
    }
    prepareRender(alpha) {
        const requestedInterpolation = this.hasStepped ? clamp(alpha, 0, 1) : 1;
        this.writeInterpolatedPresentation(requestedInterpolation);
        const interpolation = this.isPresentationSafe(this.renderPositions) ? requestedInterpolation : this.findSafeInterpolation(requestedInterpolation);
        if (interpolation !== requestedInterpolation) this.writeInterpolatedPresentation(interpolation);
        this.renderFrame.x = mix(this.previousFrame.x, this.base.frame.x, interpolation);
        this.renderFrame.y = mix(this.previousFrame.y, this.base.frame.y, interpolation);
    }
    writeInterpolatedPresentation(interpolation) {
        for(let index = 0; index < this.renderPositions.length; index += 1){
            this.renderPositions[index] = mix(this.previousPresentation[index], this.currentPresentation[index], interpolation);
        }
    }
    findSafeInterpolation(requested) {
        let safe = requested < 0.5 ? 0 : 1;
        let unsafe = requested;
        for(let iteration = 0; iteration < 14; iteration += 1){
            const candidate = (safe + unsafe) * 0.5;
            this.writeInterpolatedPresentation(candidate);
            if (this.isPresentationSafe(this.renderPositions)) safe = candidate;
            else unsafe = candidate;
        }
        return safe;
    }
    isPresentationSafe(positions) {
        for (const edge of this.presentationEdges){
            if (scaledDistance(this.mesh, positions, edge.a, edge.b) > edge.rest * this.presentationMaxStretchRatio + 1e-7) return false;
        }
        for (const area of this.presentationAreas){
            if (signedDoubleArea(this.mesh, positions, area.a, area.b, area.c) * area.restSign < area.minimum - 1e-9) return false;
        }
        return true;
    }
    isCompositeSafe(base, secondary, scale) {
        const positionX = (vertex)=>base[vertex * 2] + secondary[vertex * 2] * scale;
        const positionY = (vertex)=>base[vertex * 2 + 1] + secondary[vertex * 2 + 1] * scale;
        for (const edge of this.presentationEdges){
            const dx = (positionX(edge.b) - positionX(edge.a)) * this.mesh.aspectX;
            const dy = (positionY(edge.b) - positionY(edge.a)) * this.mesh.aspectY;
            if (Math.hypot(dx, dy) > edge.rest * this.presentationMaxStretchRatio + 1e-7) return false;
        }
        for (const area of this.presentationAreas){
            const abx = (positionX(area.b) - positionX(area.a)) * this.mesh.aspectX;
            const aby = (positionY(area.b) - positionY(area.a)) * this.mesh.aspectY;
            const acx = (positionX(area.c) - positionX(area.a)) * this.mesh.aspectX;
            const acy = (positionY(area.c) - positionY(area.a)) * this.mesh.aspectY;
            if ((abx * acy - aby * acx) * area.restSign < area.minimum - 1e-9) return false;
        }
        return true;
    }
    findSafeSecondaryScale(base, secondary) {
        let scale = 1;
        for (const edge of this.presentationEdges){
            const baseDx = (base[edge.b * 2] - base[edge.a * 2]) * this.mesh.aspectX;
            const baseDy = (base[edge.b * 2 + 1] - base[edge.a * 2 + 1]) * this.mesh.aspectY;
            const secondaryDx = (secondary[edge.b * 2] - secondary[edge.a * 2]) * this.mesh.aspectX;
            const secondaryDy = (secondary[edge.b * 2 + 1] - secondary[edge.a * 2 + 1]) * this.mesh.aspectY;
            const maximum = edge.rest * this.presentationMaxStretchRatio;
            const candidateDx = baseDx + secondaryDx * scale;
            const candidateDy = baseDy + secondaryDy * scale;
            if (candidateDx * candidateDx + candidateDy * candidateDy <= maximum * maximum) continue;
            const quadratic = secondaryDx * secondaryDx + secondaryDy * secondaryDy;
            if (quadratic <= 1e-18) {
                scale = 0;
                break;
            }
            const linear = 2 * (baseDx * secondaryDx + baseDy * secondaryDy);
            const constant = baseDx * baseDx + baseDy * baseDy - maximum * maximum;
            const discriminant = Math.max(0, linear * linear - 4 * quadratic * constant);
            const boundary = (-linear + Math.sqrt(discriminant)) / (2 * quadratic);
            scale = Math.min(scale, clamp(boundary * 0.998, 0, 1));
        }
        if (this.isCompositeSafe(base, secondary, scale)) return scale;
        let safe = 0;
        let unsafe = scale;
        for(let iteration = 0; iteration < 14; iteration += 1){
            const candidate = (safe + unsafe) * 0.5;
            if (this.isCompositeSafe(base, secondary, candidate)) safe = candidate;
            else unsafe = candidate;
        }
        return safe * 0.998;
    }
    stabilizeBasePose() {
        if (this.isPresentationSafe(this.base.positions)) return;
        let safe = 0;
        let unsafe = 1;
        for(let iteration = 0; iteration < 16; iteration += 1){
            const candidate = (safe + unsafe) * 0.5;
            for(let index = 0; index < this.currentPresentation.length; index += 1){
                const rest = this.mesh.restPositions[index];
                this.currentPresentation[index] = rest + (this.base.positions[index] - rest) * candidate;
            }
            if (this.isPresentationSafe(this.currentPresentation)) safe = candidate;
            else unsafe = candidate;
        }
        const stableScale = safe * 0.998;
        for(let index = 0; index < this.base.positions.length; index += 1){
            const rest = this.mesh.restPositions[index];
            this.base.positions[index] = rest + (this.base.positions[index] - rest) * stableScale;
            this.base.velocities[index] *= stableScale;
            this.base.renderPositions[index] = this.base.positions[index];
        }
    }
    commitCurrentPresentation() {
        const base = this.isPresentationSafe(this.base.positions) ? this.base.positions : this.mesh.restPositions;
        const secondaryScale = this.findSafeSecondaryScale(base, this.secondaryOffsets);
        for(let index = 0; index < this.currentPresentation.length; index += 1){
            this.currentPresentation[index] = base[index] + this.secondaryOffsets[index] * secondaryScale;
        }
        if (!this.isPresentationSafe(this.currentPresentation)) this.currentPresentation.set(base);
    }
    normalizePreviousPresentation() {
        if (this.isPresentationSafe(this.previousPresentation)) return;
        if (!this.isPresentationSafe(this.currentPresentation)) {
            this.previousPresentation.set(this.mesh.restPositions);
            return;
        }
        let unsafe = 0;
        let safe = 1;
        for(let iteration = 0; iteration < 14; iteration += 1){
            const candidate = (unsafe + safe) * 0.5;
            this.writeInterpolatedPresentation(candidate);
            if (this.isPresentationSafe(this.renderPositions)) safe = candidate;
            else unsafe = candidate;
        }
        this.writeInterpolatedPresentation(safe);
        this.previousPresentation.set(this.renderPositions);
    }
    initializeSpatialField() {
        let centerX = 0;
        let centerY = 0;
        let totalWeight = 0;
        for(let vertex = 0; vertex < this.mesh.weights.length; vertex += 1){
            const weight = fluidMaskWeight(this.mesh.weights[vertex]);
            centerX += this.mesh.restPositions[vertex * 2] * weight;
            centerY += this.mesh.restPositions[vertex * 2 + 1] * weight;
            totalWeight += weight;
        }
        centerX /= Math.max(totalWeight, 1e-9);
        centerY /= Math.max(totalWeight, 1e-9);
        let axisEnergyX = 0;
        let axisEnergyY = 0;
        for(let vertex = 0; vertex < this.mesh.weights.length; vertex += 1){
            const x = this.mesh.restPositions[vertex * 2] - centerX;
            const y = this.mesh.restPositions[vertex * 2 + 1] - centerY;
            const weight = fluidMaskWeight(this.mesh.weights[vertex]);
            this.axisX[vertex] = x;
            this.axisY[vertex] = y;
            axisEnergyX += x * x * weight;
            axisEnergyY += y * y * weight;
            this.phaseX[vertex] = x * 11.3 + y * 4.7;
            this.phaseY[vertex] = y * 9.1 - x * 3.9;
        }
        const scaleX = Math.sqrt(axisEnergyX / Math.max(totalWeight, 1e-9)) || 1;
        const scaleY = Math.sqrt(axisEnergyY / Math.max(totalWeight, 1e-9)) || 1;
        for(let vertex = 0; vertex < this.mesh.weights.length; vertex += 1){
            this.axisX[vertex] /= scaleX;
            this.axisY[vertex] /= scaleY;
        }
    }
    autoFrameTarget(settings, timeSeconds) {
        if (settings.autoMotion === 'still' || settings.intensity <= 0 || this.maskCoverage <= 0) return {
            x: 0,
            y: 0
        };
        const period = clamp(settings.autoPeriodMs ?? 1000 / mix(0.32, 1.25, clamp(settings.speed / 100, 0, 1)), 200, 1800) / 1000;
        const phase = timeSeconds / period * Math.PI * 2;
        const strength = Math.pow(clamp(settings.intensity / 100, 0, 1), 0.82);
        const travel = 0.102 * strength * this.maskCoverage;
        if (settings.autoMotion === 'bounce') {
            const lift = Math.max(0, Math.sin(phase));
            return {
                x: Math.sin(phase * 2) * travel * 0.08,
                y: -(lift ** 1.45) * travel
            };
        }
        if (settings.autoMotion === 'orbit') {
            return {
                x: Math.cos(phase) * travel * 0.86,
                y: Math.sin(phase) * travel * 0.66
            };
        }
        return {
            x: Math.sin(phase) * travel,
            y: 0
        };
    }
    updateSecondaryField(settings, timeSeconds) {
        const softness = clamp(settings.elasticity / 100, 0, 1);
        const dampingControl = clamp(settings.settling / 100, 0, 1);
        const cohesion = clamp(settings.cohesion / 100, 0, 1);
        const inputStrength = clamp((settings.inputStrength ?? settings.intensity) / 100, 0, 1);
        const bounce = clamp((settings.bounce ?? 35) / 100, 0, 1);
        const variation = clamp((settings.variation ?? 0) / 100, 0, 1);
        const gravity = gravityDirection(settings);
        const frequency = mix(1.45, 2.25, bounce);
        const omega = Math.PI * 2 * frequency;
        const dampingRatio = mix(0.07, 0.46, dampingControl * 0.72 + cohesion * 0.28);
        const phaseSpread = mix(0.018, 0.12, bounce * (1 - cohesion * 0.55));
        const driverX = Math.tanh(-this.base.frameAcceleration.x / 20);
        const driverY = Math.tanh(-this.base.frameAcceleration.y / 20);
        const driverEnergy = clamp(Math.hypot(driverX, driverY), 0, 1);
        const secondaryStrength = mix(0.0012, 0.0095, softness * softness) * mix(0.45, 1, inputStrength);
        const elongationStrength = softness * (1 - cohesion * 0.72) * inputStrength * 0.0062;
        const tremorStrength = variation * variation * (1 - softness * 0.78) * 0.0024;
        const tremorOmega = Math.PI * 2 * mix(5.4, 8.2, bounce);
        for(let vertex = 0; vertex < this.mesh.weights.length; vertex += 1){
            const weight = fluidMaskWeight(this.mesh.weights[vertex]);
            const offset = vertex * 2;
            if (weight <= 0.001) {
                this.secondaryOffsets[offset] = 0;
                this.secondaryOffsets[offset + 1] = 0;
                this.secondaryVelocities[offset] = 0;
                this.secondaryVelocities[offset + 1] = 0;
                continue;
            }
            const spatialPhase = Math.sin(this.phaseX[vertex] * 0.74 + this.phaseY[vertex] * 0.31);
            const localOmega = omega * (1 + spatialPhase * phaseSpread);
            const directionalX = driverX * (0.7 + 0.3 * Math.tanh(Math.abs(this.axisX[vertex])));
            const directionalY = driverY * (0.7 + 0.3 * Math.tanh(Math.abs(this.axisY[vertex])));
            const elongationX = driverX * this.axisX[vertex] * elongationStrength;
            const elongationY = driverY * this.axisY[vertex] * elongationStrength;
            const gravityWeight = 0.0028 * softness * weight;
            const tremorPhase = timeSeconds * tremorOmega + this.phaseX[vertex] * 0.43 + this.phaseY[vertex] * 0.27;
            const tremorX = Math.sin(tremorPhase) * tremorStrength;
            const tremorY = Math.cos(tremorPhase * 0.93) * tremorStrength * 0.68;
            const crossLag = driverX * spatialPhase * secondaryStrength * 0.18;
            const targetX = clamp((directionalX * secondaryStrength + elongationX) * driverEnergy + gravity.x * gravityWeight + tremorX, -0.02, 0.02) * weight;
            const targetY = clamp((directionalY * secondaryStrength + elongationY + crossLag) * driverEnergy + gravity.y * gravityWeight + tremorY, -0.02, 0.02) * weight;
            this.integrateOscillator(offset, targetX, localOmega, dampingRatio);
            this.integrateOscillator(offset + 1, targetY, localOmega * 0.96, dampingRatio);
        }
    }
    integrateOscillator(index, target, omega, dampingRatio) {
        const offset = this.secondaryOffsets[index];
        const velocity = this.secondaryVelocities[index];
        const acceleration = (target - offset) * omega * omega - velocity * (2 * dampingRatio * omega);
        const nextVelocity = clamp(velocity + acceleration * PHYSICS_DT, -0.45, 0.45);
        this.secondaryVelocities[index] = nextVelocity;
        this.secondaryOffsets[index] = clamp(offset + nextVelocity * PHYSICS_DT, -0.02, 0.02);
    }
}
