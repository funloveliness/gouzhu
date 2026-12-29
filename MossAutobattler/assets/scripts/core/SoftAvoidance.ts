import type {
    ArenaBounds,
    RuntimeActor,
} from './BattleTypes';

interface Correction {
    x: number;
    y: number;
}

function clamp(value: number, min: number, max: number): number {
    return Math.max(min, Math.min(max, value));
}

export function applySoftAvoidance(
    actors: RuntimeActor[],
    dt: number,
    arena: ArenaBounds,
    attackTargets: ReadonlyMap<string, RuntimeActor>,
): void {
    if (dt <= 0) {
        return;
    }

    const corrections = new Map<string, Correction>();
    for (const actor of actors) {
        if (actor.alive) {
            corrections.set(actor.id, { x: 0, y: 0 });
        }
    }

    for (let leftIndex = 0; leftIndex < actors.length; leftIndex += 1) {
        const left = actors[leftIndex];
        if (!left.alive) {
            continue;
        }
        for (let rightIndex = leftIndex + 1; rightIndex < actors.length; rightIndex += 1) {
            const right = actors[rightIndex];
            if (!right.alive) {
                continue;
            }
            addPairCorrections(left, right, dt, attackTargets, corrections);
        }
    }

    for (const actor of actors) {
        if (!actor.alive || actor.stunRemaining > 0) {
            continue;
        }
        const correction = corrections.get(actor.id);
        if (!correction) {
            continue;
        }
        capCorrection(actor, correction, dt);
        constrainAttackRange(actor, correction, attackTargets.get(actor.id));
        actor.position.x = clamp(actor.position.x + correction.x, arena.minX, arena.maxX);
        actor.position.y = clamp(actor.position.y + correction.y, arena.minY, arena.maxY);
    }
}

function addPairCorrections(
    left: RuntimeActor,
    right: RuntimeActor,
    dt: number,
    attackTargets: ReadonlyMap<string, RuntimeActor>,
    corrections: Map<string, Correction>,
): void {
    let dx = right.position.x - left.position.x;
    let dy = right.position.y - left.position.y;
    let pairDistance = Math.hypot(dx, dy);
    if (pairDistance < 0.001) {
        const angle = stablePairAngle(left.id, right.id);
        dx = Math.cos(angle);
        dy = Math.sin(angle);
        pairDistance = 1;
    }

    const normalX = dx / pairDistance;
    const normalY = dy / pairDistance;
    const sameTeam = left.team === right.team;
    addActorCorrection(
        left,
        -normalX,
        -normalY,
        pairDistance,
        right.radius,
        sameTeam,
        dt,
        attackTargets.has(left.id),
        corrections.get(left.id),
    );
    addActorCorrection(
        right,
        normalX,
        normalY,
        pairDistance,
        left.radius,
        sameTeam,
        dt,
        attackTargets.has(right.id),
        corrections.get(right.id),
    );
}

function addActorCorrection(
    actor: RuntimeActor,
    directionX: number,
    directionY: number,
    pairDistance: number,
    partnerRadius: number,
    sameTeam: boolean,
    dt: number,
    attacking: boolean,
    correction: Correction | undefined,
): void {
    if (!correction || actor.stunRemaining > 0) {
        return;
    }

    const avoidance = actor.behavior.avoidance;
    const weight = sameTeam ? avoidance.friendlyWeight : avoidance.hostileWeight;
    if (weight <= 0 || avoidance.maxSpeed <= 0) {
        return;
    }

    const contactDistance = actor.radius + partnerRadius;
    const influenceDistance = contactDistance + avoidance.padding;
    if (pairDistance >= influenceDistance) {
        return;
    }

    const restDistance = contactDistance * 0.88;
    const pressureRange = Math.max(0.001, influenceDistance - restDistance);
    const overlapRatio = clamp(
        (influenceDistance - pairDistance) / pressureRange,
        0,
        1,
    );
    const holdScale = attacking ? avoidance.holdAttackScale : 1;
    const step = avoidance.maxSpeed * weight * overlapRatio * holdScale * dt;
    correction.x += directionX * step;
    correction.y += directionY * step;
}

function capCorrection(
    actor: RuntimeActor,
    correction: Correction,
    dt: number,
): void {
    const avoidance = actor.behavior.avoidance;
    const length = Math.hypot(correction.x, correction.y);
    const maxStep = Math.max(0, avoidance.maxSpeed * dt);
    if (length <= maxStep || length <= 0) {
        return;
    }
    correction.x = (correction.x / length) * maxStep;
    correction.y = (correction.y / length) * maxStep;
}

function constrainAttackRange(
    actor: RuntimeActor,
    correction: Correction,
    target: RuntimeActor | undefined,
): void {
    if (!target) {
        return;
    }

    const dx = actor.position.x - target.position.x;
    const dy = actor.position.y - target.position.y;
    const distance = Math.hypot(dx, dy);
    if (distance <= 0.001 || distance > actor.attackRange) {
        return;
    }

    const radialX = dx / distance;
    const radialY = dy / distance;
    const outward = correction.x * radialX + correction.y * radialY;
    if (outward <= 0) {
        return;
    }

    const projectedX = actor.position.x + correction.x;
    const projectedY = actor.position.y + correction.y;
    const projectedDistance = Math.hypot(
        projectedX - target.position.x,
        projectedY - target.position.y,
    );
    if (projectedDistance <= actor.attackRange) {
        return;
    }

    const allowedOutward = Math.max(0, actor.attackRange - distance);
    correction.x += radialX * (allowedOutward - outward);
    correction.y += radialY * (allowedOutward - outward);
}

function stablePairAngle(leftId: string, rightId: string): number {
    let hash = 2166136261;
    const key = `${leftId}|${rightId}`;
    for (let index = 0; index < key.length; index += 1) {
        hash ^= key.charCodeAt(index);
        hash = Math.imul(hash, 16777619);
    }
    return ((hash >>> 0) / 0x100000000) * Math.PI * 2;
}
