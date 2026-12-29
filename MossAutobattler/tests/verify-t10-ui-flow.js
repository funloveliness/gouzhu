async page => {
    const outputDir = 'output/playwright/t10-rework-20261204';
    const pageErrors = [];
    page.on('pageerror', (error) => pageErrors.push(String(error)));
    await page.setViewportSize({ width: 720, height: 960 });
    await page.goto(
        'http://127.0.0.1:4174/index.html?t10Seed=20261212&t10Speed=8&build=5502',
    );
    await page.waitForFunction(() => Boolean(globalThis.__MOSS_T10__));

    const snapshot = () => page.evaluate(() => globalThis.__MOSS_T10__.snapshot());
    const evalPage = (expression) => page.evaluate(expression);
    const assert = (condition, message) => {
        if (!condition) throw new Error(message);
    };
    const clickTarget = async (id) => {
        const state = await snapshot();
        const target = state.targets.find((entry) => entry.id === id);
        if (!target) throw new Error(`missing target ${id}`);
        await page.mouse.click(
            target.x * state.canvas.width,
            target.y * state.canvas.height,
        );
        await page.waitForTimeout(180);
    };
    const waitScreen = async (screen, timeoutMs = 20000) => {
        const started = Date.now();
        let state = await snapshot();
        while (state.screen !== screen && Date.now() - started < timeoutMs) {
            await page.waitForTimeout(100);
            state = await snapshot();
        }
        assert(state.screen === screen, `timeout waiting for ${screen}`);
        return state;
    };
    const compactState = (state) => ({
        screen: state.screen,
        phase: state.phase,
        runSeed: state.runSeed,
        encounterIndex: state.encounterIndex,
        battleHistoryCount: state.battleHistoryCount,
        selectedBuildSeedId: state.selectedBuildSeedId,
        selectedRewardId: state.selectedRewardId,
        currentBattleSeed: state.currentBattleSeed,
        battleActive: state.battleActive,
        actionError: state.actionError,
        runGeneration: state.runGeneration,
        uiGeneration: state.uiGeneration,
        layout: state.layout
            ? {
                mode: state.layout.mode,
                panel: state.layout.panel,
                screen: state.layout.screen,
                cardsWithinScreen: state.layout.cardsWithinScreen,
                labelsWithinScreen: state.layout.labelsWithinScreen,
                textOverlaps: state.layout.textOverlaps,
            }
            : null,
        targets: state.targets,
    });

    const build = await snapshot();
    await page.screenshot({ path: `${outputDir}/720x960-build.png` });
    await clickTarget('build:origin-ember');
    await evalPage(() => {
        globalThis.__PW_STALE_START__ = globalThis.__MOSS_T10__.captureAction('build:start');
    });

    await evalPage(() => globalThis.__MOSS_T10__.failNextBattleConstruction());
    await clickTarget('build:start');
    const firstFailure = await snapshot();
    assert(firstFailure.phase === 'battle-ready', 'first failure changed core phase');
    assert(firstFailure.actionError?.retryVisible === true, 'first failure not visible');
    await page.screenshot({ path: `${outputDir}/720x960-first-action-error.png` });

    await page.setViewportSize({ width: 480, height: 800 });
    await page.waitForTimeout(350);
    const narrowFailure = await snapshot();
    assert(narrowFailure.actionError?.retryVisible === true, 'resize cleared action error');
    await page.setViewportSize({ width: 720, height: 960 });
    await page.waitForTimeout(350);
    await clickTarget('terminal:retry');
    const firstBattle = await waitScreen('battle');
    assert(firstBattle.actionError === null, 'successful first retry retained action error');

    const reward1 = await waitScreen('reward');
    await page.screenshot({ path: `${outputDir}/720x960-reward-1.png` });
    await evalPage(() => globalThis.__MOSS_T10__.showRewardHarness('disabled-max-stacks'));
    await page.waitForTimeout(150);
    const disabledHarness = await snapshot();
    assert(
        disabledHarness.rewardView?.context.includes('可用 2 项 · 可选奖励不足'),
        'disabled harness availability did not count selectable cards',
    );
    assert(
        disabledHarness.rewardView?.commitText.includes('可用 2 项（不足）'),
        'disabled harness commit text did not report two selectable cards',
    );
    const disabledTarget = disabledHarness.targets.find(
        (entry) => entry.id === 'reward:reward-ember-kindling',
    );
    assert(Boolean(disabledTarget?.disabled), 'disabled harness target stayed enabled');
    await clickTarget('reward:reward-ember-kindling');
    assert(
        (await snapshot()).selectedRewardId === null,
        'disabled reward changed selectedRewardId',
    );
    await evalPage(() => globalThis.__MOSS_T10__.showRewardHarness('normal'));

    await clickTarget('reward:reward-ember-kindling');
    await evalPage(() => {
        globalThis.__PW_STALE_COMMIT__ = globalThis.__MOSS_T10__.captureAction('reward:commit');
    });
    await evalPage(() => globalThis.__MOSS_T10__.failNextBattleConstruction());
    await clickTarget('reward:commit');
    const secondFailure = await snapshot();
    assert(
        secondFailure.phase === 'reward-choice'
            && secondFailure.encounterIndex === 0
            && secondFailure.battleHistoryCount === 1
            && secondFailure.selectedRewardId === 'reward-ember-kindling',
        'second battle failure was not atomic',
    );
    assert(secondFailure.actionError?.retryVisible === true, 'second failure not visible');
    await evalPage(() => {
        globalThis.__PW_STALE_RESTART__
            = globalThis.__MOSS_T10__.captureAction('terminal:restart');
    });
    await page.screenshot({ path: `${outputDir}/720x960-second-action-error.png` });

    await clickTarget('terminal:retry');
    const secondBattle = await waitScreen('battle');
    assert(secondBattle.actionError === null, 'successful second retry retained action error');
    const reward2 = await waitScreen('reward');
    await clickTarget('reward:reward-symbiosis-transmute');
    const beforeStaleCommit = await snapshot();
    await evalPage(() => globalThis.__PW_STALE_COMMIT__());
    await page.waitForTimeout(350);
    const afterStaleCommit = await snapshot();
    assert(
        afterStaleCommit.phase === beforeStaleCommit.phase
            && afterStaleCommit.encounterIndex === beforeStaleCommit.encounterIndex
            && afterStaleCommit.battleHistoryCount === beforeStaleCommit.battleHistoryCount
            && afterStaleCommit.currentBattleSeed === beforeStaleCommit.currentBattleSeed
            && afterStaleCommit.selectedRewardId === beforeStaleCommit.selectedRewardId,
        'stale first-reward commit advanced second reward',
    );
    await page.screenshot({ path: `${outputDir}/720x960-reward-2.png` });

    await clickTarget('reward:commit');
    await waitScreen('battle');
    const victory = await waitScreen('victory');
    await page.screenshot({ path: `${outputDir}/720x960-victory.png` });
    await clickTarget('terminal:restart');
    const restarted = await waitScreen('build');
    await page.screenshot({ path: `${outputDir}/720x960-restart-build.png` });
    await clickTarget('build:origin-ember');
    const beforeStaleRestart = await snapshot();
    await evalPage(() => {
        globalThis.__PW_STALE_START__();
        globalThis.__PW_STALE_RESTART__();
    });
    await page.waitForTimeout(350);
    const afterStaleRestart = await snapshot();
    assert(
        afterStaleRestart.runSeed === beforeStaleRestart.runSeed
            && afterStaleRestart.phase === beforeStaleRestart.phase
            && afterStaleRestart.currentBattleSeed === beforeStaleRestart.currentBattleSeed
            && afterStaleRestart.runGeneration === beforeStaleRestart.runGeneration
            && afterStaleRestart.uiGeneration === beforeStaleRestart.uiGeneration,
        'stale start/restart callback changed the new run',
    );

    return JSON.stringify({
        build: compactState(build),
        firstFailure: compactState(firstFailure),
        narrowFailure: compactState(narrowFailure),
        firstBattle: compactState(firstBattle),
        reward1: compactState(reward1),
        disabledHarness: {
            rewardView: disabledHarness.rewardView,
            targets: disabledHarness.targets,
        },
        secondFailure: compactState(secondFailure),
        secondBattle: compactState(secondBattle),
        reward2: compactState(reward2),
        staleCommit: {
            before: compactState(beforeStaleCommit),
            after: compactState(afterStaleCommit),
        },
        victory: {
            state: compactState(victory),
            summary: victory.victorySummary,
        },
        restarted: compactState(restarted),
        staleRestart: {
            before: compactState(beforeStaleRestart),
            after: compactState(afterStaleRestart),
        },
        pageErrors,
    });
}
