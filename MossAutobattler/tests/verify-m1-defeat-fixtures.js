async page => {
    const outputDir = 'output/playwright/m1-review-rework-20261204';
    const context = page.context();
    const cases = [
        { id: 'first-battle', encounterIndex: 0, history: 1 },
        { id: 'elite', encounterIndex: 2, history: 3 },
        { id: 'boss', encounterIndex: 4, history: 5 },
    ];
    const results = [];

    for (const fixture of cases) {
        const testPage = await context.newPage();
        const pageErrors = [];
        const consoleErrors = [];
        const failedRequests = [];
        testPage.on('pageerror', (error) => pageErrors.push(String(error)));
        testPage.on('console', (message) => {
            if (message.type() === 'error') consoleErrors.push(message.text());
        });
        testPage.on('requestfailed', (request) => failedRequests.push({
            url: request.url(),
            error: request.failure()?.errorText ?? null,
        }));
        await testPage.setViewportSize({ width: 960, height: 640 });
        await testPage.goto(
            `http://127.0.0.1:4174/index.html?t10Seed=20261212&t10Speed=8&t10FailAt=${fixture.encounterIndex}&m1DefeatFixture=${fixture.id}`,
        );
        await testPage.waitForTimeout(300);
        await testPage.waitForFunction(() => Boolean(globalThis.__MOSS_T10__));

        const snapshot = () => testPage.evaluate(() => globalThis.__MOSS_T10__.snapshot());
        const clickTarget = async (id) => {
            const state = await snapshot();
            const target = state.targets.find((entry) => entry.id === id);
            if (!target) throw new Error(`${fixture.id}: missing target ${id}`);
            if (target.disabled) throw new Error(`${fixture.id}: disabled target ${id}`);
            await testPage.mouse.click(
                target.x * state.canvas.width,
                target.y * state.canvas.height,
            );
            await testPage.waitForTimeout(120);
        };
        const clickFirst = async (prefix, excluded = []) => {
            const state = await snapshot();
            const target = state.targets.find((entry) => (
                entry.id.startsWith(prefix)
                && excluded.indexOf(entry.id) === -1
                && !entry.disabled
            ));
            if (!target) throw new Error(`${fixture.id}: missing target ${prefix}`);
            await clickTarget(target.id);
        };
        const waitScreen = async (screens, timeoutMs = 90000) => {
            const expected = Array.isArray(screens) ? screens : [screens];
            const started = Date.now();
            let state = await snapshot();
            while (expected.indexOf(state.screen) === -1 && Date.now() - started < timeoutMs) {
                await testPage.waitForTimeout(100);
                state = await snapshot();
            }
            if (expected.indexOf(state.screen) === -1) {
                throw new Error(
                    `${fixture.id}: timeout waiting for ${expected.join('|')} at ${state.screen}`,
                );
            }
            return state;
        };

        await clickTarget('build:origin-ember');
        let state = await waitScreen('map');
        const visitedScreens = ['build', 'map'];
        let guard = 0;
        while (state.screen !== 'defeat' && guard < 80) {
            guard += 1;
            if (state.screen === 'map') {
                await clickFirst('map:');
                state = await waitScreen(['battle', 'shop', 'rest', 'event', 'defeat']);
            } else if (state.screen === 'battle') {
                state = await waitScreen(['reward', 'victory', 'defeat']);
            } else if (state.screen === 'reward') {
                await clickFirst('reward:', ['reward:commit', 'reward:refresh', 'reward:skip']);
                await clickTarget('reward:commit');
                state = await waitScreen(['battle', 'map', 'victory', 'defeat']);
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
            } else {
                throw new Error(`${fixture.id}: unexpected screen ${state.screen}`);
            }
            if (visitedScreens[visitedScreens.length - 1] !== state.screen) {
                visitedScreens.push(state.screen);
            }
        }
        if (state.screen !== 'defeat') {
            throw new Error(`${fixture.id}: loop did not reach defeat`);
        }
        const summary = state.victorySummary;
        if (!summary || summary.mechanisms.length < 2) {
            throw new Error(`${fixture.id}: defeat summary missing mechanisms`);
        }
        const detail = state.terminalView?.detail ?? '';
        if (
            !detail.includes(summary.mechanisms[0].label)
            || !detail.includes(summary.mechanisms[1].label)
        ) {
            throw new Error(`${fixture.id}: terminal detail missing zero-safe mechanisms`);
        }
        if (
            state.phase !== 'run-defeat'
            || state.battleHistoryCount !== fixture.history
            || state.rewardOfferIds.length !== 0
            || state.battleOutcome !== 'defeat'
        ) {
            throw new Error(`${fixture.id}: unexpected defeat state ${JSON.stringify(state)}`);
        }
        if (!state.targets.some((target) => target.id === 'terminal:restart')) {
            throw new Error(`${fixture.id}: restart target missing`);
        }
        await testPage.screenshot({ path: `${outputDir}/960x640-defeat-${fixture.id}.png` });
        const defeated = state;
        await clickTarget('terminal:restart');
        state = await waitScreen('build');
        if (
            state.battleHistoryCount !== 0
            || state.selectedBuildSeedId !== null
            || state.runGeneration === defeated.runGeneration
        ) {
            throw new Error(`${fixture.id}: restart did not create clean generation`);
        }
        results.push({
            id: fixture.id,
            encounterIndex: fixture.encounterIndex,
            visitedScreens,
            defeat: {
                phase: defeated.phase,
                history: defeated.battleHistoryCount,
                battleOutcome: defeated.battleOutcome,
                rewardOffers: defeated.rewardOfferIds,
                generation: defeated.runGeneration,
                mechanisms: summary.mechanisms.slice(0, 2),
                terminal: defeated.terminalView,
            },
            restart: {
                phase: state.phase,
                history: state.battleHistoryCount,
                selectedBuildSeedId: state.selectedBuildSeedId,
                generation: state.runGeneration,
            },
            pageErrors,
            consoleErrors,
            failedRequests,
        });
        await testPage.close();
    }

    return JSON.stringify({ ok: true, results });
}
