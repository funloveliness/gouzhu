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
    const fullSnapshot = (target) => target.evaluate(() => {
        const canvas = globalThis.cc.director.getScene().getChildByName('Canvas');
        const game = canvas.getComponent('BattleGame');
        return game.controller.getSnapshot();
    });
    const clickTarget = async (target, id) => {
        const state = await snapshot(target);
        const found = state.targets.find((entry) => entry.id === id);
        if (!found) throw new Error(`missing target ${id}`);
        if (found.disabled) throw new Error(`target disabled ${id}`);
        await target.mouse.click(
            found.x * state.canvas.width,
            found.y * state.canvas.height,
        );
        await target.waitForTimeout(120);
    };
    const waitTarget = async (target, id, timeoutMs = 5000) => {
        const started = Date.now();
        while (Date.now() - started < timeoutMs) {
            const state = await snapshot(target);
            const found = state.targets.find((entry) => entry.id === id);
            if (found) return found;
            await target.waitForTimeout(100);
        }
        throw new Error(`timeout waiting for target ${id}`);
    };
    const clickFirst = async (target, prefix, excluded = []) => {
        const state = await snapshot(target);
        const found = state.targets.find((entry) => (
            entry.id.startsWith(prefix)
            && excluded.indexOf(entry.id) === -1
            && !entry.disabled
        ));
        if (!found) throw new Error(`missing enabled target ${prefix}`);
        await clickTarget(target, found.id);
        return found.id;
    };
    const waitScreen = async (target, screen, timeoutMs = 60000) => {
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

    const restPage = await newPage('t10Seed=20261212&t10Speed=8&m1RestHeal=1');
    await clickTarget(restPage, 'build:origin-ember');
    await waitScreen(restPage, 'map');
    await clickTarget(restPage, 'map:node-1-1');
    await waitScreen(restPage, 'reward');
    await clickFirst(restPage, 'reward:', ['reward:commit', 'reward:refresh', 'reward:skip']);
    await clickTarget(restPage, 'reward:commit');
    await waitScreen(restPage, 'map');
    await clickTarget(restPage, 'map:node-2-1');
    await waitScreen(restPage, 'shop');
    await clickTarget(restPage, 'shop:leave');
    await waitScreen(restPage, 'map');
    await clickTarget(restPage, 'map:node-3-1');
    await waitScreen(restPage, 'reward');
    await clickFirst(restPage, 'reward:', ['reward:commit', 'reward:refresh', 'reward:skip']);
    await clickTarget(restPage, 'reward:commit');
    await waitScreen(restPage, 'map');
    const beforeRest = await restPage.evaluate(() => {
        const canvas = globalThis.cc.director.getScene().getChildByName('Canvas');
        const game = canvas.getComponent('BattleGame');
        const state = game.controller.run.state;
        state.allyHealth = state.allyHealth.map((entry) => ({
            ...entry,
            hp: entry.maxHp,
        }));
        state.resources.gold = 0;
        return JSON.parse(JSON.stringify(game.controller.getSnapshot().run));
    });
    await clickTarget(restPage, 'map:node-4-1');
    const restState = await waitScreen(restPage, 'rest');
    const healTarget = restState.targets.find((target) => target.id === 'rest:heal');
    if (!healTarget || healTarget.disabled) {
        throw new Error('full-HP rest heal target is disabled');
    }
    if (restState.mapView?.detail.includes('全队生命已满')) {
        throw new Error('full-HP rest still reports heal unavailable');
    }
    await clickTarget(restPage, 'rest:heal');
    await waitScreen(restPage, 'map');
    const afterRest = await fullSnapshot(restPage);
    if (
        afterRest.run.resources.gold !== 0
        || JSON.stringify(afterRest.run.allyHealth)
            !== JSON.stringify(beforeRest.allyHealth)
    ) {
        throw new Error('full-HP rest heal was not a no-op');
    }
    const restResult = {
        healDisabled: healTarget.disabled,
        phase: afterRest.run.phase,
        gold: afterRest.run.resources.gold,
        allyHealth: afterRest.run.allyHealth,
    };
    await restPage.close();

    const replacementPage = await newPage('t10Seed=42&t10Speed=1&m1FractionalReplacement=1');
    await clickTarget(replacementPage, 'build:origin-symbiosis');
    await waitScreen(replacementPage, 'map');
    await clickFirst(replacementPage, 'map:');
    await waitScreen(replacementPage, 'battle');
    await waitTarget(replacementPage, 'hud:pause');
    await replacementPage.evaluate(() => {
        const canvas = globalThis.cc.director.getScene().getChildByName('Canvas');
        const game = canvas.getComponent('BattleGame');
        game.togglePause();
    });
    const removed = await replacementPage.evaluate(() => {
        const canvas = globalThis.cc.director.getScene().getChildByName('Canvas');
        const game = canvas.getComponent('BattleGame');
        if (!game.simulation?.isPaused()) {
            throw new Error('battle did not pause');
        }
        const actor = game.simulation.actors.find((entry) => (
            entry.team === 'ally' && entry.maxHp === 100
        ));
        if (!actor) throw new Error('maxHp=100 ally missing');
        for (const ally of game.simulation.actors) {
            if (ally.team === 'ally') ally.hp = ally.maxHp;
        }
        actor.hp = 99.6;
        return { actorId: actor.id, maxHp: actor.maxHp, battleHp: actor.hp };
    });
    await waitTarget(replacementPage, 'hud:reserve');
    await clickTarget(replacementPage, 'hud:reserve');
    await replacementPage.waitForTimeout(200);
    const replacementState = await fullSnapshot(replacementPage);
    const stored = replacementState.run.allyHealth.find(
        (entry) => entry.actorId === removed.actorId,
    );
    if (!stored || stored.hp !== 100 || !Number.isSafeInteger(stored.hp)) {
        throw new Error(`fractional HP not normalized: ${JSON.stringify(stored)}`);
    }
    if (!replacementState.run.allyHealth.every((entry) => (
        Number.isSafeInteger(entry.hp)
        && Number.isSafeInteger(entry.maxHp)
        && entry.hp >= 0
        && entry.hp <= entry.maxHp
    ))) {
        throw new Error('replacement left unsafe ally health');
    }
    const replacementResult = {
        removed,
        stored,
        allyHealth: replacementState.run.allyHealth,
        jsonRoundTrip: JSON.parse(JSON.stringify(replacementState.run.allyHealth)),
    };
    await replacementPage.close();

    if (pageErrors.length > 0 || consoleErrors.length > 0) {
        throw new Error(JSON.stringify({ pageErrors, consoleErrors }));
    }
    return JSON.stringify({
        ok: true,
        rest: restResult,
        replacement: replacementResult,
        pageErrors,
        consoleErrors,
    });
}
