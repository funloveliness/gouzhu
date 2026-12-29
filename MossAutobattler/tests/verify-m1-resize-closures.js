async page => {
    const context = page.context();
    const pageErrors = [];
    const consoleErrors = [];

    const attachDiagnostics = (target) => {
        target.on('pageerror', (error) => pageErrors.push(String(error)));
        target.on('console', (message) => {
            if (message.type() === 'error') consoleErrors.push(message.text());
        });
    };
    const snapshot = (target) => target.evaluate(() => globalThis.__MOSS_T10__.snapshot());
    const fullRunSnapshot = (target) => target.evaluate(() => {
        const canvas = globalThis.cc.director.getScene().getChildByName('Canvas');
        const game = canvas.getComponent('BattleGame');
        return game.controller.getSnapshot();
    });
    const targetById = async (target, id) => {
        const state = await snapshot(target);
        const found = state.targets.find((entry) => entry.id === id);
        if (!found) throw new Error(`missing target ${id}`);
        return { state, found };
    };
    const clickTarget = async (target, id) => {
        const runtime = await targetById(target, id);
        await target.mouse.click(
            runtime.found.x * runtime.state.canvas.width,
            runtime.found.y * runtime.state.canvas.height,
        );
        await target.waitForTimeout(120);
    };
    const waitScreen = async (target, screen, timeoutMs = 30000) => {
        const started = Date.now();
        let state = await snapshot(target);
        while (state.screen !== screen && Date.now() - started < timeoutMs) {
            await target.waitForTimeout(100);
            state = await snapshot(target);
        }
        if (state.screen !== screen) throw new Error(`timeout waiting for ${screen}`);
        return state;
    };
    const newPage = async (query) => {
        const target = await context.newPage();
        attachDiagnostics(target);
        await target.setViewportSize({ width: 960, height: 640 });
        await target.goto(`http://127.0.0.1:4174/index.html?${query}`);
        await target.waitForTimeout(300);
        await target.waitForFunction(() => Boolean(globalThis.__MOSS_T10__));
        return target;
    };
    const assertNoop = async (target, callbackName, label) => {
        const before = await fullRunSnapshot(target);
        await target.evaluate((name) => globalThis[name]?.(), callbackName);
        await target.waitForTimeout(200);
        const after = await fullRunSnapshot(target);
        if (JSON.stringify(before) !== JSON.stringify(after)) {
            throw new Error(`${label}: pre-resize callback advanced RunState`);
        }
    };
    const assertEpochChanged = async (target, field, before, label) => {
        const after = (await snapshot(target))[field];
        if (!Number.isSafeInteger(after) || after <= before) {
            throw new Error(`${label}: action rendering epoch did not advance`);
        }
    };

    const results = {};

    const buildPage = await newPage('t10Seed=20261212&t10Speed=8&m1ResizeClosure=build');
    await buildPage.evaluate(() => {
        globalThis.__M1_RESIZE_BUILD__
            = globalThis.__MOSS_T10__.captureAction('build:origin-ember');
    });
    const buildEpochBefore = (await snapshot(buildPage)).actionRenderingEpoch;
    await buildPage.setViewportSize({ width: 480, height: 800 });
    await buildPage.waitForTimeout(350);
    await assertEpochChanged(buildPage, 'actionRenderingEpoch', buildEpochBefore, 'build');
    await assertNoop(buildPage, '__M1_RESIZE_BUILD__', 'build');
    await clickTarget(buildPage, 'build:origin-ember');
    results.build = (await waitScreen(buildPage, 'map')).phase;
    await buildPage.close();

    const mapPage = await newPage('t10Seed=20261212&t10Speed=8&m1ResizeClosure=map');
    await clickTarget(mapPage, 'build:origin-ember');
    await waitScreen(mapPage, 'map');
    await mapPage.evaluate(() => {
        globalThis.__M1_RESIZE_MAP__
            = globalThis.__MOSS_T10__.captureAction('map:node-1-1');
    });
    const mapEpochBefore = (await snapshot(mapPage)).mapActionRenderingEpoch;
    await mapPage.setViewportSize({ width: 480, height: 800 });
    await mapPage.waitForTimeout(350);
    await assertEpochChanged(
        mapPage,
        'mapActionRenderingEpoch',
        mapEpochBefore,
        'map',
    );
    await assertNoop(mapPage, '__M1_RESIZE_MAP__', 'map');
    await clickTarget(mapPage, 'map:node-1-1');
    results.map = (await waitScreen(mapPage, 'battle')).phase;
    await mapPage.close();

    const rewardPage = await newPage('t10Seed=20261212&t10Speed=8&m1ResizeClosure=reward');
    await clickTarget(rewardPage, 'build:origin-ember');
    await waitScreen(rewardPage, 'map');
    await clickTarget(rewardPage, 'map:node-1-1');
    const reward = await waitScreen(rewardPage, 'reward');
    const rewardId = reward.rewardOfferIds[0];
    if (!rewardId) throw new Error('missing reward offer');
    await rewardPage.evaluate((id) => {
        globalThis.__M1_RESIZE_REWARD__
            = globalThis.__MOSS_T10__.captureAction(`reward:${id}`);
    }, rewardId);
    const rewardEpochBefore = (await snapshot(rewardPage)).actionRenderingEpoch;
    await rewardPage.setViewportSize({ width: 480, height: 800 });
    await rewardPage.waitForTimeout(350);
    await assertEpochChanged(
        rewardPage,
        'actionRenderingEpoch',
        rewardEpochBefore,
        'reward',
    );
    await assertNoop(rewardPage, '__M1_RESIZE_REWARD__', 'reward');
    await clickTarget(rewardPage, `reward:${rewardId}`);
    const selected = await snapshot(rewardPage);
    if (selected.selectedRewardId !== rewardId) {
        throw new Error(`reward: new pointer action did not select ${rewardId}`);
    }
    results.reward = selected.selectedRewardId;
    await rewardPage.close();

    if (pageErrors.length > 0 || consoleErrors.length > 0) {
        throw new Error(JSON.stringify({ pageErrors, consoleErrors }));
    }
    return JSON.stringify({ ok: true, results, pageErrors, consoleErrors });
}
