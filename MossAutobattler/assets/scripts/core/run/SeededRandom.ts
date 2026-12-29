export type RandomStream =
    | 'map'
    | 'node-content'
    | 'reward'
    | 'reward-refresh'
    | 'encounter'
    | 'battle'
    | 'shop'
    | 'shop-refresh'
    | 'event'
    | 'cosmetic';

// encounter 与 cosmetic 是稳定预留 token；当前三场遭遇按 encounterIndex 固定选择，
// 尚未消费这两个随机流。启用前必须补消费顺序与跨版本回归快照。

function mix32(value: number): number {
    let mixed = value >>> 0;
    mixed ^= mixed >>> 16;
    mixed = Math.imul(mixed, 0x7feb352d);
    mixed ^= mixed >>> 15;
    mixed = Math.imul(mixed, 0x846ca68b);
    mixed ^= mixed >>> 16;
    return mixed >>> 0;
}

function hashText(text: string): number {
    let hash = 2166136261;
    for (let index = 0; index < text.length; index += 1) {
        hash ^= text.charCodeAt(index);
        hash = Math.imul(hash, 16777619);
    }
    return hash >>> 0;
}

export function deriveSeed(
    runSeed: number,
    stream: RandomStream,
    stage = 0,
    salt: string | number = 0,
): number {
    const material = [
        runSeed >>> 0,
        stream,
        Math.trunc(stage),
        String(salt),
    ].join('|');
    return mix32(hashText(material) ^ (runSeed >>> 0));
}

export function seedToCode(seed: number): string {
    const hex = (seed >>> 0).toString(16).toUpperCase();
    return hex.length >= 8 ? hex.slice(-8) : `${'00000000'.slice(hex.length)}${hex}`;
}

export class SeededRandom {
    private state: number;

    constructor(seed: number) {
        this.state = mix32(seed);
    }

    nextUint32(): number {
        this.state = (this.state + 0x6d2b79f5) >>> 0;
        let value = this.state;
        value = Math.imul(value ^ (value >>> 15), value | 1);
        value ^= value + Math.imul(value ^ (value >>> 7), value | 61);
        return (value ^ (value >>> 14)) >>> 0;
    }

    nextFloat(): number {
        return this.nextUint32() / 0x100000000;
    }

    nextInt(minInclusive: number, maxExclusive: number): number {
        if (!Number.isInteger(minInclusive) || !Number.isInteger(maxExclusive)) {
            throw new RangeError('nextInt 边界必须是整数');
        }
        if (maxExclusive <= minInclusive) {
            throw new RangeError('nextInt 上界必须大于下界');
        }
        const range = maxExclusive - minInclusive;
        return minInclusive + Math.floor(this.nextFloat() * range);
    }

    pick<T>(items: readonly T[]): T | undefined {
        if (items.length === 0) {
            return undefined;
        }
        return items[this.nextInt(0, items.length)];
    }

    shuffle<T>(items: readonly T[]): T[] {
        const result = [...items];
        for (let index = result.length - 1; index > 0; index -= 1) {
            const swapIndex = this.nextInt(0, index + 1);
            const current = result[index];
            result[index] = result[swapIndex];
            result[swapIndex] = current;
        }
        return result;
    }

    sample<T>(items: readonly T[], count: number): T[] {
        if (!Number.isInteger(count) || count < 0) {
            throw new RangeError('sample 数量必须是非负整数');
        }
        return this.shuffle(items).slice(0, Math.min(count, items.length));
    }
}
