import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';

const bundlePath = resolve(
    process.cwd(),
    process.argv[2] ?? 'build/moss-web-t10/assets/main/index.js',
);
const source = readFileSync(bundlePath, 'utf8');

assert.match(
    source,
    /Array\.from\(ruleMap\.values\(\)\)/,
    '构建产物必须使用 Array.from 收集 Map values',
);
assert.doesNotMatch(
    source,
    /\[\]\.concat\(ruleMap\.values\(\)\)/,
    '构建产物不得把 MapIterator 当作数组元素传给 concat',
);
assert.doesNotMatch(
    source,
    /\[\]\.concat\([^;\n]*\.(?:values|keys|entries)\(\)\)/,
    '构建产物不得由任意 Map iterator spread 生成 concat(MapIterator)',
);
assert.doesNotMatch(
    source,
    /\[\]\.concat\([^;\n]*\.keys\(\)\)/,
    '构建产物不得由 Map.keys spread 生成 concat(MapIterator)',
);
assert.doesNotMatch(
    source,
    /\[\]\.concat\(new Set\(/,
    '构建产物不得由 Set spread 生成 concat(Set)',
);
assert.match(
    source,
    /camera\.camera\.resize\(width, height\)/,
    '构建产物必须在 browser resize 时同步 UI Camera 尺寸',
);
assert.match(
    source,
    /failNextBattleConstruction/,
    '构建产物必须保留可复核的构造失败浏览器探针',
);
assert.match(
    source,
    /captureAction/,
    '构建产物必须保留真实代际监听器捕获探针',
);

console.log(JSON.stringify({
    ok: true,
    bundlePath,
    bytes: Buffer.byteLength(source),
    checks: [
        'Array.from(ruleMap.values()) present',
        'concat(ruleMap.values()) absent',
        'no Map iterator spread concat remnants',
        'Map.keys iterator spread concat absent',
        'no Set spread concat remnants',
        'UI Camera resize synchronization present',
        'battle construction failure browser probe present',
        'generation-bound listener browser probe present',
    ],
}, null, 2));
