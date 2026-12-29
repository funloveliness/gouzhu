import type { RuntimeActor } from './BattleTypes';

function distanceBetween(left: RuntimeActor, right: RuntimeActor): number {
    return Math.hypot(left.position.x - right.position.x, left.position.y - right.position.y);
}

export function selectTarget(
    actor: RuntimeActor,
    candidates: RuntimeActor[],
    focusTargetId: string | null,
): RuntimeActor | null {
    const movement = actor.behavior.movement;
    const targeting = actor.behavior.targeting;
    const inChaseRange = candidates.filter((candidate) => (
        distanceBetween(actor, candidate) <= movement.chaseRange
    ));
    if (inChaseRange.length === 0) {
        return null;
    }

    const current = actor.targetId
        ? inChaseRange.find((candidate) => candidate.id === actor.targetId)
        : undefined;
    const focused = focusTargetId
        ? inChaseRange.find((candidate) => candidate.id === focusTargetId)
        : undefined;

    if (current && distanceBetween(actor, current) <= actor.attackRange) {
        if (
            focused
            && distanceBetween(actor, focused) <= actor.attackRange
            && scoreTarget(actor, focused, focusTargetId, current.id) < scoreTarget(actor, current, focusTargetId, current.id)
        ) {
            return focused;
        }
        return current;
    }

    let selected = inChaseRange[0];
    let selectedScore = scoreTarget(actor, selected, focusTargetId, current?.id ?? null);
    for (let index = 1; index < inChaseRange.length; index += 1) {
        const candidate = inChaseRange[index];
        const candidateScore = scoreTarget(actor, candidate, focusTargetId, current?.id ?? null);
        if (candidateScore < selectedScore) {
            selected = candidate;
            selectedScore = candidateScore;
        }
    }

    return selected;
}

function scoreTarget(
    actor: RuntimeActor,
    candidate: RuntimeActor,
    focusTargetId: string | null,
    currentTargetId: string | null,
): number {
    const targeting = actor.behavior.targeting;
    let score = distanceBetween(actor, candidate);
    if (candidate.id === focusTargetId) {
        score -= targeting.focusBonus;
    }
    if (candidate.id === currentTargetId) {
        score -= targeting.switchMargin;
    }
    return score;
}
