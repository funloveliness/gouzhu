import type {
    ArenaBounds,
    BattlePoint,
    RuntimeActor,
} from './BattleTypes';

function clamp(value: number, min: number, max: number): number {
    return Math.max(min, Math.min(max, value));
}

export function moveActorTowardTarget(
    actor: RuntimeActor,
    target: RuntimeActor,
    dt: number,
    arena: ArenaBounds,
): boolean {
    if (dt <= 0 || actor.moveSpeed <= 0) {
        return false;
    }

    const movement = actor.behavior.movement;
    const dx = target.position.x - actor.position.x;
    const dy = target.position.y - actor.position.y;
    const distance = Math.hypot(dx, dy);
    if (distance > movement.chaseRange || distance <= 0.001) {
        return false;
    }

    if (movement.kind === 'melee') {
        if (distance <= Math.min(actor.attackRange, movement.preferredRange + movement.rangeTolerance)) {
            return false;
        }
    } else {
        const nearEdge = Math.max(0, movement.preferredRange - movement.rangeTolerance);
        const farEdge = movement.preferredRange + movement.rangeTolerance;
        if (movement.kind === 'support' && distance <= farEdge) {
            return false;
        }
        if (distance >= nearEdge && distance <= farEdge) {
            return false;
        }
    }

    const destination = targetPointAtRange(actor, target, movement.preferredRange);
    return moveTowards(actor, destination, dt, arena);
}

function targetPointAtRange(
    actor: RuntimeActor,
    target: RuntimeActor,
    preferredRange: number,
): BattlePoint {
    const dx = actor.position.x - target.position.x;
    const dy = actor.position.y - target.position.y;
    const distance = Math.hypot(dx, dy);
    if (distance <= 0.001) {
        return {
            x: target.position.x - preferredRange,
            y: target.position.y,
        };
    }
    return {
        x: target.position.x + (dx / distance) * preferredRange,
        y: target.position.y + (dy / distance) * preferredRange,
    };
}

function moveTowards(
    actor: RuntimeActor,
    destination: BattlePoint,
    dt: number,
    arena: ArenaBounds,
): boolean {
    const dx = destination.x - actor.position.x;
    const dy = destination.y - actor.position.y;
    const distance = Math.hypot(dx, dy);
    if (distance <= 0.5) {
        return false;
    }

    const step = Math.min(distance, actor.moveSpeed * dt);
    actor.position.x = clamp(
        actor.position.x + (dx / distance) * step,
        arena.minX,
        arena.maxX,
    );
    actor.position.y = clamp(
        actor.position.y + (dy / distance) * step,
        arena.minY,
        arena.maxY,
    );
    return true;
}
