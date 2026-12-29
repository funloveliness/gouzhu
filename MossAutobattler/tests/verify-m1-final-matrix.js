async page => {
    const outputDir = 'output/playwright/m1-review-rework-20261204';
    const pageErrors = [];
    const consoleErrors = [];
    const consoleWarnings = [];
    const failedRequests = [];
    const httpErrors = [];
    const requestUrls = [];
    page.on('pageerror', (error) => pageErrors.push(String(error)));
    page.on('console', (message) => {
        if (message.type() === 'error') consoleErrors.push(message.text());
        if (message.type() === 'warning') consoleWarnings.push(message.text());
    });
    page.on('requestfailed', (request) => failedRequests.push({
        url: request.url(),
        error: request.failure()?.errorText ?? null,
    }));
    page.on('request', (request) => requestUrls.push(request.url()));
    page.on('response', (response) => {
        if (response.status() >= 400) {
            httpErrors.push({ url: response.url(), status: response.status() });
        }
    });

    const snapshot = () => page.evaluate(() => globalThis.__MOSS_T10__.snapshot());
    const clickTarget = async (id) => {
        const state = await snapshot();
        const target = state.targets.find((entry) => entry.id === id);
        if (!target) throw new Error(`missing target ${id}`);
        if (target.disabled) throw new Error(`target disabled ${id}`);
        await page.mouse.click(
            target.x * state.canvas.width,
            target.y * state.canvas.height,
        );
        await page.waitForTimeout(120);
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
        return target.id;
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
    const mapScreens = ['map', 'shop', 'rest', 'event'];
    const layoutFor = (state) => (
        mapScreens.indexOf(state.screen) !== -1
            ? state.mapLayout
            : state.layout
    ) ?? null;
    const compactState = (state) => {
        const layout = layoutFor(state);
        return {
            screen: state.screen,
            phase: state.phase,
            runSeed: state.runSeed,
            encounterIndex: state.encounterIndex,
            history: state.battleHistoryCount,
            gold: state.runHeader,
            mapView: state.mapView,
            rewardView: state.rewardView,
            terminalView: state.terminalView,
            victorySummary: state.victorySummary,
            canvas: state.canvas,
            windowSize: state.windowSize,
            layout: layout ? {
                mode: layout.mode,
                panel: layout.panel,
                screen: layout.screen,
                cardsWithinScreen: layout.cardsWithinScreen,
                labelsWithinScreen: layout.labelsWithinScreen,
                textOverlaps: layout.textOverlaps,
            } : null,
            targets: state.targets,
        };
    };
    const callbackState = (state) => ({
        screen: state.screen,
        phase: state.phase,
        runSeed: state.runSeed,
        history: state.battleHistoryCount,
        selectedBuildSeedId: state.selectedBuildSeedId,
        runGeneration: state.runGeneration,
        uiGeneration: state.uiGeneration,
        mapUiGeneration: state.mapUiGeneration,
        mapResources: state.mapView?.resources ?? null,
        mapStatus: state.mapView?.status ?? null,
        rewardContext: state.rewardView?.context ?? null,
        targetIds: state.targets.map((target) => target.id),
    });
    const invokeCallbacks = async (names) => page.evaluate((callbackNames) => {
        for (const name of callbackNames) {
            globalThis[name]?.();
        }
    }, names);
    const assertScreen = async (name, viewportName) => {
        const state = await snapshot();
        const layout = layoutFor(state);
        if (!layout) throw new Error(`${viewportName}/${name}: missing layout`);
        if (!layout.cardsWithinScreen) throw new Error(`${viewportName}/${name}: cards outside`);
        if (!layout.labelsWithinScreen) throw new Error(`${viewportName}/${name}: labels outside`);
        if (layout.textOverlaps.length > 0) {
            throw new Error(`${viewportName}/${name}: overlaps=${JSON.stringify(layout.textOverlaps)}`);
        }
        await page.screenshot({ path: `${outputDir}/${viewportName}-${name}.png` });
        return compactState(state);
    };

    const viewports = [
        { name: '1280x800', width: 1280, height: 800 },
        { name: '960x640', width: 960, height: 640 },
        { name: '720x960', width: 720, height: 960 },
        { name: '480x800', width: 480, height: 800 },
    ];
    const results = [];
    for (const viewport of viewports) {
        await page.setViewportSize({ width: viewport.width, height: viewport.height });
        await page.goto(
            `http://127.0.0.1:4174/index.html?t10Seed=20261212&t10Speed=8&m1Final=${viewport.name}`,
        );
        await page.waitForFunction(() => Boolean(globalThis.__MOSS_T10__));
        const screens = {};
        await clickTarget('build:origin-ember');
        let state = await waitScreen('map');
        screens.map = await assertScreen('map', viewport.name);

        await page.evaluate(() => {
            globalThis.__M1_OLD_MAP__ = globalThis.__MOSS_T10__.captureAction('map:node-1-1');
        });
        await clickTarget('map:node-1-1');
        state = await waitScreen(['reward', 'defeat']);
        if (state.screen === 'defeat') throw new Error(`${viewport.name}: first battle defeat`);
        screens.reward = await assertScreen('reward', viewport.name);
        await page.evaluate(() => {
            globalThis.__M1_OLD_REWARD_COMMIT__
                = globalThis.__MOSS_T10__.captureAction('reward:commit');
            globalThis.__M1_OLD_REWARD_REFRESH__
                = globalThis.__MOSS_T10__.captureAction('reward:refresh');
            globalThis.__M1_OLD_REWARD_SKIP__
                = globalThis.__MOSS_T10__.captureAction('reward:skip');
        });
        await clickTarget('reward:refresh');
        state = await waitScreen('reward');
        if (!state.rewardView?.refreshDisabled) {
            throw new Error(`${viewport.name}: reward refresh stayed enabled`);
        }
        await clickFirst('reward:', ['reward:commit', 'reward:refresh', 'reward:skip']);
        await clickTarget('reward:commit');
        state = await waitScreen('map');
        screens.mapAfterBattle = await assertScreen('map-after-battle', viewport.name);
        const beforeStaleMap = await snapshot();
        await invokeCallbacks([
            '__M1_OLD_MAP__',
            '__M1_OLD_REWARD_COMMIT__',
            '__M1_OLD_REWARD_REFRESH__',
            '__M1_OLD_REWARD_SKIP__',
        ]);
        await page.waitForTimeout(150);
        const afterStaleMap = await snapshot();
        if (
            JSON.stringify(callbackState(afterStaleMap))
                !== JSON.stringify(callbackState(beforeStaleMap))
        ) {
            throw new Error(`${viewport.name}: stale map/reward callback advanced state`);
        }

        await clickFirst('map:');
        state = await waitScreen('shop');
        screens.shop = await assertScreen('shop', viewport.name);
        const shopTargets = state.targets.filter((target) => (
            target.id.startsWith('shop:')
            && target.id !== 'shop:refresh'
            && target.id !== 'shop:leave'
            && !target.disabled
        ));
        if (!shopTargets[0]) throw new Error(`${viewport.name}: no shop item`);
        await page.evaluate((buyId) => {
            globalThis.__M1_OLD_SHOP_BUY__ = globalThis.__MOSS_T10__.captureAction(buyId);
            globalThis.__M1_OLD_SHOP_REFRESH__
                = globalThis.__MOSS_T10__.captureAction('shop:refresh');
            globalThis.__M1_OLD_SHOP_LEAVE__
                = globalThis.__MOSS_T10__.captureAction('shop:leave');
        }, shopTargets[0].id);
        await clickTarget(shopTargets[0].id);
        await clickTarget('shop:refresh');
        await clickTarget('shop:leave');
        state = await waitScreen('map');
        const beforeShopCallbacks = await snapshot();
        await invokeCallbacks([
            '__M1_OLD_SHOP_BUY__',
            '__M1_OLD_SHOP_REFRESH__',
            '__M1_OLD_SHOP_LEAVE__',
        ]);
        await page.waitForTimeout(150);
        const afterShopCallbacks = await snapshot();
        if (
            JSON.stringify(callbackState(afterShopCallbacks))
                !== JSON.stringify(callbackState(beforeShopCallbacks))
        ) {
            throw new Error(`${viewport.name}: stale shop callback advanced state`);
        }
        await clickFirst('map:');
        await waitScreen('battle', 5000);
        const secondBattleCarry = await page.evaluate(() => {
            const canvas = globalThis.cc.director.getScene().getChildByName('Canvas');
            const game = canvas.getComponent('BattleGame');
            return {
                battleAllies: game.simulation.actors
                    .filter((actor) => actor.team === 'ally')
                    .map((actor) => ({
                        actorId: actor.id,
                        hp: actor.hp,
                        maxHp: actor.maxHp,
                        alive: actor.alive,
                    })),
                runAllies: game.controller.getSnapshot().run.allyHealth,
            };
        });
        for (const actor of secondBattleCarry.battleAllies) {
            const runActor = secondBattleCarry.runAllies.find(
                (entry) => entry.actorId === actor.actorId,
            );
            if (
                !runActor
                || actor.hp !== runActor.hp
                || actor.maxHp !== runActor.maxHp
                || actor.alive !== (actor.hp > 0)
            ) {
                throw new Error(`${viewport.name}: second battle HP carry mismatch`);
            }
        }
        state = await waitScreen(['reward', 'defeat']);
        if (state.screen === 'defeat') throw new Error(`${viewport.name}: second battle defeat`);
        screens.rewardSecond = await assertScreen('reward-2', viewport.name);
        await clickFirst('reward:', ['reward:commit', 'reward:refresh', 'reward:skip']);
        await clickTarget('reward:commit');
        state = await waitScreen('map');

        await clickFirst('map:');
        state = await waitScreen('rest');
        screens.rest = await assertScreen('rest', viewport.name);
        await page.evaluate(() => {
            globalThis.__M1_OLD_REST_HEAL__
                = globalThis.__MOSS_T10__.captureAction('rest:heal');
            globalThis.__M1_OLD_REST_TRAIN__
                = globalThis.__MOSS_T10__.captureAction('rest:train');
        });
        await clickFirst('rest:');
        state = await waitScreen('map');
        const beforeRestCallbacks = await snapshot();
        await invokeCallbacks([
            '__M1_OLD_REST_HEAL__',
            '__M1_OLD_REST_TRAIN__',
        ]);
        await page.waitForTimeout(150);
        const afterRestCallbacks = await snapshot();
        if (
            JSON.stringify(callbackState(afterRestCallbacks))
                !== JSON.stringify(callbackState(beforeRestCallbacks))
        ) {
            throw new Error(`${viewport.name}: stale rest callback advanced state`);
        }
        await clickFirst('map:');
        state = await waitScreen('event');
        screens.event = await assertScreen('event', viewport.name);
        await page.evaluate(() => {
            globalThis.__M1_OLD_EVENT_ABSORB__
                = globalThis.__MOSS_T10__.captureAction('event:absorb');
            globalThis.__M1_OLD_EVENT_GROUND__
                = globalThis.__MOSS_T10__.captureAction('event:ground');
        });
        await clickFirst('event:');
        state = await waitScreen('map');
        const beforeEventCallbacks = await snapshot();
        await invokeCallbacks([
            '__M1_OLD_EVENT_ABSORB__',
            '__M1_OLD_EVENT_GROUND__',
        ]);
        await page.waitForTimeout(150);
        const afterEventCallbacks = await snapshot();
        if (
            JSON.stringify(callbackState(afterEventCallbacks))
                !== JSON.stringify(callbackState(beforeEventCallbacks))
        ) {
            throw new Error(`${viewport.name}: stale event callback advanced state`);
        }

        await clickFirst('map:');
        state = await waitScreen(['reward', 'defeat']);
        if (state.screen === 'defeat') throw new Error(`${viewport.name}: elite defeat`);
        await clickFirst('reward:', ['reward:commit', 'reward:refresh', 'reward:skip']);
        await clickTarget('reward:commit');
        state = await waitScreen('map');
        await clickFirst('map:');
        state = await waitScreen('event');
        await clickFirst('event:');
        state = await waitScreen('map');
        await clickFirst('map:');
        state = await waitScreen(['reward', 'defeat']);
        if (state.screen === 'defeat') throw new Error(`${viewport.name}: second elite defeat`);
        await clickFirst('reward:', ['reward:commit', 'reward:refresh', 'reward:skip']);
        await clickTarget('reward:commit');
        state = await waitScreen('map');
        screens.bossWarning = await assertScreen('boss-warning', viewport.name);
        if (!state.mapView?.detail.includes('Boss 即将到来')) {
            throw new Error(`${viewport.name}: boss warning missing`);
        }
        if (
            !state.mapView?.resources.includes('生命')
            || !state.mapView?.resources.includes('金币')
            || !state.mapView?.resources.includes('路线')
        ) {
            throw new Error(`${viewport.name}: boss warning resources missing`);
        }
        await clickFirst('map:');
        state = await waitScreen(['victory', 'defeat']);
        if (state.screen !== 'victory') throw new Error(`${viewport.name}: boss not victory`);
        screens.victory = await assertScreen('victory', viewport.name);
        await page.evaluate(() => {
            globalThis.__M1_OLD_RESTART__
                = globalThis.__MOSS_T10__.captureAction('terminal:restart');
        });
        await clickTarget('terminal:restart');
        state = await waitScreen('build');
        screens.restart = await assertScreen('restart', viewport.name);
        const beforeRestartCallbacks = await snapshot();
        await invokeCallbacks(['__M1_OLD_RESTART__']);
        await page.waitForTimeout(150);
        const afterRestartCallbacks = await snapshot();
        if (
            JSON.stringify(callbackState(afterRestartCallbacks))
                !== JSON.stringify(callbackState(beforeRestartCallbacks))
        ) {
            throw new Error(`${viewport.name}: stale restart callback changed new run`);
        }

        await page.goto(
            `http://127.0.0.1:4174/index.html?t10Seed=20261212&t10Fail=1&t10Speed=8&m1Defeat=${viewport.name}`,
        );
        await page.waitForTimeout(300);
        await page.waitForFunction(() => Boolean(globalThis.__MOSS_T10__));
        await clickTarget('build:origin-ember');
        await clickTarget('map:node-1-1');
        state = await waitScreen('defeat');
        screens.defeat = await assertScreen('defeat', viewport.name);

        results.push({ viewport, screens });
    }

    const externalRequests = requestUrls.filter((url) => (
        !url.startsWith('http://127.0.0.1:4174/')
        && !url.startsWith('data:')
        && !url.startsWith('blob:')
    ));
    if (
        pageErrors.length > 0
        || consoleErrors.length > 0
        || consoleWarnings.length > 0
        || failedRequests.length > 0
        || httpErrors.length > 0
        || externalRequests.length > 0
    ) {
        throw new Error(JSON.stringify({
            pageErrors,
            consoleErrors,
            consoleWarnings,
            failedRequests,
            httpErrors,
            externalRequests,
        }));
    }
    return JSON.stringify({
        ok: true,
        results,
        pageErrors,
        consoleErrors,
        consoleWarnings,
        failedRequests,
        httpErrors,
        requestCount: requestUrls.length,
        externalRequests,
    });
}
