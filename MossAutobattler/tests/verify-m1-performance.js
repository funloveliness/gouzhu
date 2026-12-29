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
    await page.goto('http://127.0.0.1:4174/index.html?t10Seed=20261212&t10Speed=1&m1Perf=1');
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
    const waitScreen = async (screen, timeoutMs = 30000) => {
        const started = Date.now();
        let state = await snapshot();
        while (state.screen !== screen && Date.now() - started < timeoutMs) {
            await page.waitForTimeout(100);
            state = await snapshot();
        }
        if (state.screen !== screen) throw new Error(`timeout waiting for ${screen}`);
        return state;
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
    const cdp = await page.context().newCDPSession(page);
    await cdp.send('Performance.enable');
    await cdp.send('HeapProfiler.enable');
    const metrics = async () => {
        const result = await cdp.send('Performance.getMetrics');
        return Object.fromEntries(result.metrics.map((entry) => [entry.name, entry.value]));
    };

    await clickTarget('build:origin-ember');
    await waitScreen('map');
    await clickTarget('map:node-1-1');
    const battleStart = await waitScreen('battle');
    await page.waitForTimeout(5000);
    await cdp.send('HeapProfiler.collectGarbage');
    const metricsBefore = await metrics();
    const countsBefore = await runtimeCounts();
    const screenBefore = (await snapshot()).screen;
    const performance = await page.evaluate(() => new Promise((resolve) => {
        const intervals = [];
        const longTasks = [];
        const observer = new PerformanceObserver((list) => {
            for (const entry of list.getEntries()) {
                longTasks.push({ startTime: entry.startTime, duration: entry.duration });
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
            intervals.push(now - last);
            last = now;
            if (now - start < 30000) {
                requestAnimationFrame(tick);
                return;
            }
            observer.disconnect();
            const sorted = intervals.slice().sort((left, right) => left - right);
            const percentile = (fraction) => sorted[
                Math.min(sorted.length - 1, Math.max(0, Math.ceil(sorted.length * fraction) - 1))
            ] ?? 0;
            resolve({
                warmupMs: 5000,
                sampleMs: now - start,
                frames: intervals.length,
                fps: intervals.length * 1000 / (now - start),
                meanFrameMs: intervals.reduce((sum, value) => sum + value, 0) / intervals.length,
                p95FrameMs: percentile(0.95),
                p99FrameMs: percentile(0.99),
                worstFrameMs: sorted[sorted.length - 1] ?? 0,
                longTaskCount: longTasks.length,
                longTaskTotalMs: longTasks.reduce((sum, entry) => sum + entry.duration, 0),
                longTasks,
                intervals,
            });
        };
        requestAnimationFrame(tick);
    }));
    const screenAfter = (await snapshot()).screen;
    const metricsAfter = await metrics();
    const countsAfter = await runtimeCounts();
    await cdp.send('HeapProfiler.collectGarbage');
    const metricsAfterGc = await metrics();
    const countsAfterGc = await runtimeCounts();
    await page.screenshot({ path: `${outputDir}/960x640-active-30s.png` });

    const externalRequests = requestUrls.filter((url) => (
        !url.startsWith('http://127.0.0.1:4174/')
        && !url.startsWith('data:')
        && !url.startsWith('blob:')
    ));
    const evidence = {
        viewport: '960x640',
        seed: battleStart.runSeed,
        battleSeed: battleStart.currentBattleSeed,
        screenBefore,
        screenAfter,
        performance,
        metricsBefore,
        metricsAfter,
        metricsAfterGc,
        countsBefore,
        countsAfter,
        countsAfterGc,
        pageErrors,
        consoleErrors,
        failedRequests,
        externalRequests,
        requestCount: requestUrls.length,
    };
    if (
        screenBefore !== 'battle'
        || ['victory', 'defeat', 'error'].indexOf(screenAfter) !== -1
        || pageErrors.length > 0
        || consoleErrors.length > 0
        || failedRequests.length > 0
        || externalRequests.length > 0
    ) {
        throw new Error(JSON.stringify(evidence));
    }
    return JSON.stringify({ ok: true, evidence });
}
