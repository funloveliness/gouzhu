async page => {
    const outputDir = 'output/playwright/m1-review-rework-20261204';
    const pageErrors = [];
    const consoleErrors = [];
    const failedRequests = [];
    const requestUrls = [];
    page.on('pageerror', (error) => pageErrors.push(String(error)));
    page.on('console', (message) => {
        if (message.type() === 'error') consoleErrors.push(message.text());
    });
    page.on('requestfailed', (request) => failedRequests.push({
        url: request.url(),
        error: request.failure()?.errorText ?? null,
    }));
    page.on('request', (request) => requestUrls.push(request.url()));

    await page.setViewportSize({ width: 960, height: 640 });
    await page.goto('http://127.0.0.1:4174/index.html?t10Seed=20261212&t10Speed=8&m1Trend=1');
    await page.waitForFunction(() => Boolean(globalThis.__MOSS_T10__));
    const snapshot = () => page.evaluate(() => globalThis.__MOSS_T10__.snapshot());
    const clickTarget = async (id) => {
        const state = await snapshot();
        const target = state.targets.find((entry) => entry.id === id);
        if (!target) throw new Error(`missing target ${id}`);
        if (target.disabled) throw new Error(`disabled target ${id}`);
        await page.mouse.click(
            target.x * state.canvas.width,
            target.y * state.canvas.height,
        );
        await page.waitForTimeout(100);
    };
    const clickFirst = async (prefix, excluded = []) => {
        const state = await snapshot();
        const target = state.targets.find((entry) => (
            entry.id.startsWith(prefix)
            && excluded.indexOf(entry.id) === -1
            && !entry.disabled
        ));
        if (!target) throw new Error(`missing enabled target ${prefix}`);
        await clickTarget(target.id);
    };
    const waitScreen = async (screens, timeoutMs = 90000) => {
        const expected = Array.isArray(screens) ? screens : [screens];
        const started = Date.now();
        let state = await snapshot();
        while (expected.indexOf(state.screen) === -1 && Date.now() - started < timeoutMs) {
            await page.waitForTimeout(100);
            state = await snapshot();
        }
        if (expected.indexOf(state.screen) === -1) {
            throw new Error(`timeout waiting for ${expected.join('|')} at ${state.screen}`);
        }
        return state;
    };
    const cdp = await page.context().newCDPSession(page);
    await cdp.send('Performance.enable');
    await cdp.send('HeapProfiler.enable');
    const metrics = async () => {
        const result = await cdp.send('Performance.getMetrics');
        return Object.fromEntries(result.metrics.map((entry) => [entry.name, entry.value]));
    };
    const runtimeCounts = () => page.evaluate(() => {
        const scene = globalThis.cc.director.getScene();
        let nodes = 0;
        let listeners = 0;
        const visit = (node) => {
            nodes += 1;
            const callbacks = node._eventProcessor?._callbackTable;
            if (callbacks && typeof callbacks.size === 'number') {
                listeners += callbacks.size;
            }
            for (const child of node.children) visit(child);
        };
        visit(scene);
        return { nodes, listeners };
    });

    const runs = [];
    const origins = ['origin-ember', 'origin-symbiosis', 'origin-crystal'];
    for (let run = 1; run <= 10; run += 1) {
        const initial = await snapshot();
        if (initial.screen !== 'build' || initial.selectedBuildSeedId !== null) {
            throw new Error(`run ${run}: not clean`);
        }
        const originId = origins[(run - 1) % origins.length];
        await clickTarget(`build:${originId}`);
        await page.evaluate(() => {
            globalThis.__M1_TREND_STOP__ = false;
            globalThis.__M1_TREND_PROMISE__ = new Promise((resolve) => {
                const intervals = [];
                const observer = new PerformanceObserver((list) => {
                    for (const entry of list.getEntries()) {
                        intervals.push({
                            startTime: entry.startTime,
                            duration: entry.duration,
                        });
                    }
                });
                observer.observe({ type: 'longtask', buffered: false });
                let start = 0;
                let last = 0;
                const tick = (now) => {
                    if (start === 0) {
                        start = now;
                        last = now;
                        requestAnimationFrame(tick);
                        return;
                    }
                    intervals.__frames = intervals.__frames ?? [];
                    intervals.__frames.push(now - last);
                    last = now;
                    if (!globalThis.__M1_TREND_STOP__) {
                        requestAnimationFrame(tick);
                        return;
                    }
                    observer.disconnect();
                    const frames = intervals.__frames.slice().sort((left, right) => left - right);
                    const percentile = (fraction) => frames[
                        Math.min(frames.length - 1, Math.ceil(frames.length * fraction) - 1)
                    ] ?? 0;
                    resolve({
                        elapsedMs: now - start,
                        frames: frames.length,
                        fps: frames.length * 1000 / (now - start),
                        meanFrameMs: frames.reduce((sum, value) => sum + value, 0) / frames.length,
                        p95FrameMs: percentile(0.95),
                        p99FrameMs: percentile(0.99),
                        worstFrameMs: frames[frames.length - 1] ?? 0,
                        longTasks: intervals.slice(),
                    });
                };
                requestAnimationFrame(tick);
            });
        });
        let state = await waitScreen('map');
        let guard = 0;
        let decisionOrdinal = 0;
        const nodeTargets = [];
        while (state.screen !== 'victory' && state.screen !== 'defeat' && guard < 100) {
            guard += 1;
            if (state.screen === 'map') {
                const mapTargets = state.targets.filter((target) => (
                    target.id.startsWith('map:') && !target.disabled
                ));
                const nodeTexts = new Map(
                    (state.mapView?.nodes ?? []).map((entry) => [entry.nodeId, entry.text]),
                );
                const shopTargets = mapTargets.filter((target) => {
                    const nodeId = target.id.slice('map:'.length);
                    const text = nodeTexts.get(nodeId) ?? '';
                    return text.indexOf('货摊') !== -1 || text.indexOf('交换所') !== -1;
                });
                const battleTarget = mapTargets.find((target) => {
                    const nodeId = target.id.slice('map:'.length);
                    return (nodeTexts.get(nodeId) ?? '').startsWith('战斗');
                });
                const selectedTarget = shopTargets.length > 1
                    ? shopTargets[run % shopTargets.length]
                    : battleTarget ?? mapTargets[0];
                if (!selectedTarget) throw new Error(`run ${run}: no map target`);
                if (mapTargets.length > 1) decisionOrdinal += 1;
                nodeTargets.push(selectedTarget.id);
                await clickTarget(selectedTarget.id);
                state = await waitScreen(['battle', 'shop', 'rest', 'event']);
            } else if (state.screen === 'battle') {
                state = await waitScreen(['reward', 'victory', 'defeat']);
            } else if (state.screen === 'reward') {
                const priority = [
                    'reward-symbiosis-thickmoss',
                    'reward-crystal-shell',
                    'reward-symbiosis-echo',
                    'reward-crystal-prism',
                    'reward-ember-kindling',
                ];
                const rewardTargets = state.targets.filter((target) => (
                    target.id.startsWith('reward:')
                    && target.id !== 'reward:commit'
                    && target.id !== 'reward:refresh'
                    && target.id !== 'reward:skip'
                    && !target.disabled
                ));
                const preferred = priority
                    .map((rewardId) => rewardTargets.find(
                        (target) => target.id === `reward:${rewardId}`,
                    ))
                    .find(Boolean);
                const selectedReward = preferred ?? rewardTargets[0];
                if (!selectedReward) throw new Error(`run ${run}: no reward target`);
                await clickTarget(selectedReward.id);
                await clickTarget('reward:commit');
                state = await waitScreen(['battle', 'map', 'victory']);
            } else if (state.screen === 'shop') {
                await clickFirst('shop:', ['shop:refresh']);
                state = await waitScreen('shop');
                await clickTarget('shop:leave');
                state = await waitScreen('map');
            } else if (state.screen === 'rest') {
                await clickFirst('rest:');
                state = await waitScreen('map');
            } else if (state.screen === 'event') {
                await clickFirst('event:');
                state = await waitScreen('map');
            } else if (state.screen !== 'victory') {
                throw new Error(`run ${run}: unexpected ${state.screen}`);
            }
        }
        if (state.screen !== 'victory' && state.screen !== 'defeat') {
            throw new Error(`run ${run}: no terminal`);
        }
        await page.evaluate(() => {
            globalThis.__M1_TREND_STOP__ = true;
        });
        const performance = await page.evaluate(() => globalThis.__M1_TREND_PROMISE__);
        await cdp.send('HeapProfiler.collectGarbage');
        const metricValues = await metrics();
        const counts = await runtimeCounts();
        runs.push({
            run,
            seed: initial.runSeed,
            runCode: initial.runCode,
            originId,
            nodeTargets,
            finalPhase: state.phase,
            history: state.battleHistoryCount,
            routeKinds: state.victorySummary?.visitedNodeKinds ?? [],
            mechanisms: state.victorySummary?.mechanisms.slice(0, 3) ?? [],
            allyHealth: state.victorySummary?.allyHealth ?? [],
            performance,
            heapUsed: metricValues.JSHeapUsedSize,
            heapTotal: metricValues.JSHeapTotalSize,
            jsEventListeners: metricValues.JSEventListeners,
            runtime: counts,
            screen: state.screen,
        });
        await clickTarget('terminal:restart');
        await waitScreen('build');
    }

    const externalRequests = requestUrls.filter((url) => (
        !url.startsWith('http://127.0.0.1:4174/')
        && !url.startsWith('data:')
        && !url.startsWith('blob:')
    ));
    const evidence = {
        viewport: '960x640',
        runs,
        pageErrors,
        consoleErrors,
        failedRequests,
        externalRequests,
        requestCount: requestUrls.length,
    };
    if (
        runs.length !== 10
        || runs.some((entry) => (
            entry.screen !== 'victory' && entry.screen !== 'defeat'
        ))
        || pageErrors.length > 0
        || consoleErrors.length > 0
        || failedRequests.length > 0
        || externalRequests.length > 0
    ) {
        throw new Error(JSON.stringify(evidence));
    }
    return JSON.stringify({ ok: true, runs: runs.length, evidence });
}
