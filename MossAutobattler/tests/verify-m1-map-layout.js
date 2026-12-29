async page => {
    const outputDir = 'output/playwright/m1-layout-20261204';
    const pageErrors = [];
    const failures = [];
    page.on('pageerror', (error) => pageErrors.push(String(error)));

    const check = (condition, message) => {
        if (!condition) failures.push(message);
    };
    const snapshot = () => page.evaluate(() => globalThis.__MOSS_T10__.snapshot());
    const waitScreen = async (screen, timeoutMs = 60000) => {
        const started = Date.now();
        let state = await snapshot();
        while (state.screen !== screen && Date.now() - started < timeoutMs) {
            await page.waitForTimeout(100);
            state = await snapshot();
        }
        if (state.screen !== screen) {
            throw new Error(`timeout waiting for ${screen}; current=${state.screen}`);
        }
        return state;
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
    const selectFirstReward = async () => {
        const state = await snapshot();
        const target = state.targets.find((entry) => (
            entry.id.startsWith('reward:')
            && entry.id !== 'reward:commit'
            && entry.id !== 'reward:refresh'
            && entry.id !== 'reward:skip'
            && !entry.disabled
        ));
        if (!target) throw new Error('no selectable reward target');
        await clickTarget(target.id);
    };
    const layoutEvidence = (state, label) => {
        const layout = state.mapLayout;
        if (!layout) {
            failures.push(`${label}: missing mapLayout`);
            return null;
        }
        check(layout.cardsWithinScreen, `${label}: cards exceed content bounds`);
        check(layout.labelsWithinScreen, `${label}: labels exceed panel bounds`);
        check(
            layout.textOverlaps.length === 0,
            `${label}: textOverlaps=${JSON.stringify(layout.textOverlaps)}`,
        );
        return {
            viewport: layout.viewport,
            responsiveViewport: layout.responsiveViewport,
            cardsWithinScreen: layout.cardsWithinScreen,
            labelsWithinScreen: layout.labelsWithinScreen,
            textOverlaps: layout.textOverlaps,
            labels: layout.labels,
        };
    };
    const screenEvidence = (state) => ({
        screen: state.screen,
        phase: state.phase,
        mapView: state.mapView,
        rewardView: state.rewardView,
        mapLayout: layoutEvidence(state, `${state.screen}-${state.canvas.width}`),
    });

    await page.setViewportSize({ width: 1280, height: 800 });
    await page.goto(
        'http://127.0.0.1:4174/index.html?t10Seed=20261212&t10Speed=8&m1LayoutCheck=3',
    );
    await page.waitForFunction(() => Boolean(globalThis.__MOSS_T10__));

    await clickTarget('build:origin-ember');
    const wideMap = await waitScreen('map');
    const wideMapLayout = layoutEvidence(wideMap, '1280-map');
    await page.screenshot({ path: `${outputDir}/1280x800-map.png` });

    await page.setViewportSize({ width: 960, height: 640 });
    await page.waitForTimeout(350);
    const mediumMap = await waitScreen('map');
    const mediumMapLayout = layoutEvidence(mediumMap, '960-map');
    await page.screenshot({ path: `${outputDir}/960x640-map.png` });

    await page.setViewportSize({ width: 720, height: 960 });
    await page.waitForTimeout(350);
    const compactWideMap = await waitScreen('map');
    const compactWideMapLayout = layoutEvidence(compactWideMap, '720-map');
    await page.screenshot({ path: `${outputDir}/720x960-map.png` });

    await page.setViewportSize({ width: 480, height: 800 });
    await page.waitForTimeout(350);
    const compactMap = await waitScreen('map');
    const compactMapLayout = layoutEvidence(compactMap, '480-map');
    await page.screenshot({ path: `${outputDir}/480x800-map.png` });

    await clickTarget('map:node-1-1');
    await waitScreen('reward');
    await selectFirstReward();
    await clickTarget('reward:commit');
    const mapAfterBattle = await waitScreen('map');
    const afterBattleLayout = layoutEvidence(mapAfterBattle, '480-map-after-battle');
    check(
        mapAfterBattle.mapView?.resources.includes('路线 2/9'),
        `map after battle progress=${mapAfterBattle.mapView?.resources}`,
    );
    check(
        mapAfterBattle.mapView?.detail.includes('苔商货摊')
            && mapAfterBattle.mapView.detail.includes('根脉交换所'),
        `shop previews=${mapAfterBattle.mapView?.detail}`,
    );
    const previewNodes = mapAfterBattle.mapView?.nodes ?? [];
    const shopNodeTexts = previewNodes
        .filter((entry) => entry.nodeId === 'node-2-1' || entry.nodeId === 'node-2-2')
        .map((entry) => entry.text);
    check(
        shopNodeTexts.length === 2 && shopNodeTexts[0] !== shopNodeTexts[1],
        `shop node labels=${JSON.stringify(shopNodeTexts)}`,
    );
    await page.screenshot({ path: `${outputDir}/480x800-map-after-first-battle.png` });

    await clickTarget('map:node-2-1');
    const compactShop = await waitScreen('shop');
    const compactShopLayout = layoutEvidence(compactShop, '480-shop');
    await page.screenshot({ path: `${outputDir}/480x800-shop.png` });

    await page.setViewportSize({ width: 1280, height: 800 });
    await page.waitForTimeout(350);
    const wideShop = await waitScreen('shop');
    const wideShopLayout = layoutEvidence(wideShop, '1280-shop');
    await page.screenshot({ path: `${outputDir}/1280x800-shop.png` });

    await page.setViewportSize({ width: 480, height: 800 });
    await page.waitForTimeout(350);
    await clickTarget('shop:leave');
    const mapAfterShop = await waitScreen('map');
    check(
        mapAfterShop.mapView?.resources.includes('路线 3/9'),
        `map after shop progress=${mapAfterShop.mapView?.resources}`,
    );

    await clickTarget('map:node-3-1');
    const secondReward = await waitScreen('reward');
    check(
        secondReward.rewardView?.context.includes('节点 3/9 战斗胜利'),
        `second reward context=${secondReward.rewardView?.context}`,
    );
    check(
        secondReward.rewardView?.context.includes('剩余 6 节点'),
        `second reward remaining=${secondReward.rewardView?.context}`,
    );
    await page.screenshot({ path: `${outputDir}/480x800-reward-second.png` });

    await selectFirstReward();
    await clickTarget('reward:commit');
    const mapAfterSecond = await waitScreen('map');
    check(
        mapAfterSecond.mapView?.resources.includes('路线 4/9'),
        `map after second reward progress=${mapAfterSecond.mapView?.resources}`,
    );

    await clickTarget('map:node-4-1');
    const rest = await waitScreen('rest');
    const restLayout = layoutEvidence(rest, '480-rest');
    await page.screenshot({ path: `${outputDir}/480x800-rest.png` });
    await clickTarget('rest:heal');
    await waitScreen('map');

    await clickTarget('map:node-5-1');
    const event = await waitScreen('event');
    const eventLayout = layoutEvidence(event, '480-event');
    await page.screenshot({ path: `${outputDir}/480x800-event.png` });

    const evidence = {
        wideMap: wideMapLayout,
        mediumMap: mediumMapLayout,
        compactWideMap: compactWideMapLayout,
        compactMap: compactMapLayout,
        afterBattle: {
            layout: afterBattleLayout,
            progress: mapAfterBattle.mapView?.resources,
            detail: mapAfterBattle.mapView?.detail,
            shopNodeTexts,
        },
        compactShop: {
            layout: compactShopLayout,
            state: screenEvidence(compactShop),
        },
        wideShop: {
            layout: wideShopLayout,
            state: screenEvidence(wideShop),
        },
        secondReward: {
            context: secondReward.rewardView?.context,
        },
        rest: {
            layout: restLayout,
            state: screenEvidence(rest),
        },
        event: {
            layout: eventLayout,
            state: screenEvidence(event),
        },
        pageErrors,
    };
    if (failures.length > 0 || pageErrors.length > 0) {
        throw new Error(JSON.stringify({ failures, evidence }));
    }
    return JSON.stringify({ ok: true, evidence });
}
