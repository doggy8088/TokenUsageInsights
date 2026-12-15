import assert from 'node:assert/strict';
import test from 'node:test';

import {
  aggregateDailyTokenCandles,
  formatChartCostLabel,
  layoutSessionTrendCostLabels,
} from '../static/chart-utils.js';

test('formatChartCostLabel formats zero, sub-cent, and standard dollar amounts consistently', () => {
  assert.equal(formatChartCostLabel(0), '$0');
  assert.equal(formatChartCostLabel(-0.5), '$0');
  assert.equal(formatChartCostLabel(null), '$0');
  assert.equal(formatChartCostLabel(0.00004), '<$0.0001');
  assert.equal(formatChartCostLabel(0.0042), '$0.0042');
  assert.equal(formatChartCostLabel(1.9), '$1.90');
  assert.equal(formatChartCostLabel(124.744), '$124.74');
});

test('layoutSessionTrendCostLabels places labels above bars without colliding with turn dots or neighbors', () => {
  const chartArea = { left: 40, right: 640, top: 20, bottom: 300 };
  const items = [
    // Turn dot is inside the bar -> label sits right above the bar top
    { x: 100, barTopY: 160, turnY: 220, label: '$1.90', labelWidth: 32 },
    // Turn dot sits right in the bar-top label zone -> label lifts cleanly above the turn dot
    { x: 200, barTopY: 120, turnY: 109, label: '$21.93', labelWidth: 38 },
    // Turn dot is far above the bar -> label stays anchored cleanly above the bar top
    { x: 300, barTopY: 240, turnY: 70, label: '$0.45', labelWidth: 32 },
  ];

  const placed = layoutSessionTrendCostLabels(items, chartArea, { slotWidth: 100 });
  assert.equal(placed.length, 3);
  assert.equal(placed.every(p => !p.rotated), true);

  // Item 0 sits right above barTopY (160)
  assert.ok(placed[0].top + placed[0].height <= 160);
  assert.ok(placed[0].top >= chartArea.top);

  // Item 1 clears the turn dot at turnY=109 (label bottom must be above 109 - dotClearance)
  assert.ok(placed[1].top + placed[1].height <= 109 - 10);

  // Item 2 sits near its barTopY=240 rather than floating up to turnY=70
  assert.ok(placed[2].top + placed[2].height <= 240);
  assert.ok(placed[2].top >= 210);
});

test('layoutSessionTrendCostLabels staggers overlapping neighbors, falls back inside tall bars, and separates rotated labels', () => {
  const chartArea = { left: 40, right: 440, top: 20, bottom: 300 };
  const crowdedItems = [
    { x: 80, barTopY: 150, turnY: 200, label: '$124.74', labelWidth: 44 },
    { x: 112, barTopY: 152, turnY: 200, label: '$88.10', labelWidth: 38 },
    { x: 144, barTopY: 150, turnY: 200, label: '$12.34', labelWidth: 38 },
  ];

  const staggered = layoutSessionTrendCostLabels(crowdedItems, chartArea, { slotWidth: 32 });
  assert.equal(staggered.length, 3);
  assert.equal(staggered.every(p => !p.rotated), true);
  // Neighbor 0 and Neighbor 1 overlap horizontally at x=80..112, so Neighbor 1 must stagger upward
  assert.ok(staggered[1].top + staggered[1].height <= staggered[0].top);

  // When a tall bar hits near chartArea.top, label falls back inside the upper lip of the bar instead of clipping
  const ceilingPlaced = layoutSessionTrendCostLabels(
    [{ x: 120, barTopY: 24, turnY: 200, label: '$99.00', labelWidth: 38 }],
    chartArea,
    { slotWidth: 80 }
  );
  assert.equal(ceilingPlaced.length, 1);
  assert.ok(ceilingPlaced[0].top >= 24);
  assert.ok(ceilingPlaced[0].top + ceilingPlaced[0].height <= 50);

  // Ultra-narrow mobile viewport (< 26px per bar) rotates labels and still separates overlapping columns
  const narrowRotated = layoutSessionTrendCostLabels(
    [
      { x: 50, barTopY: 150, turnY: 220, label: '$12.34', labelWidth: 36 },
      { x: 60, barTopY: 150, turnY: 220, label: '$56.78', labelWidth: 36 },
    ],
    chartArea,
    { slotWidth: 10 }
  );
  assert.equal(narrowRotated.length, 2);
  assert.equal(narrowRotated.every(p => p.rotated), true);
  assert.ok(narrowRotated.every(p => p.top >= chartArea.top && p.top + p.height <= chartArea.bottom));
  assert.ok(narrowRotated[1].top + narrowRotated[1].height <= narrowRotated[0].top);
});

test('crowded cost labels clear neighboring turn dots and never stack at the ceiling', () => {
  const area = { left: 40, right: 190, top: 20, bottom: 200 };
  const items = Array.from({ length: 3 }, (_, i) => ({
    x: 50 + i * 10, barTopY: 65, turnY: i === 1 ? 50 : 82, label: '$12.34', labelWidth: 36,
  }));
  const placed = layoutSessionTrendCostLabels(items, area, { slotWidth: 10 });
  assert.equal(placed.length, 3);
  for (const box of placed) {
    assert.ok(box.top >= area.top && box.top + box.height <= area.bottom);
    for (const dot of items) {
      assert.ok(box.left >= dot.x + 10 || box.left + box.width <= dot.x - 10
        || box.top >= dot.turnY + 10 || box.top + box.height <= dot.turnY - 10);
    }
    for (const prev of placed.slice(0, box.index)) {
      assert.ok(box.left >= prev.left + prev.width || box.top >= prev.top + prev.height
        || box.top + box.height <= prev.top);
    }
  }
});

test('cost labels that cannot fit are omitted instead of clipped or overprinted', () => {
  const area = { left: 0, right: 60, top: 0, bottom: 20 };
  const item = { x: 27, barTopY: 19, label: '$1.23', labelWidth: 32 };
  const placed = layoutSessionTrendCostLabels([item, { ...item, x: 33 }], area);
  assert.equal(placed.length, 1);
  assert.deepEqual(layoutSessionTrendCostLabels([item], { ...area, bottom: 10 }), []);
  assert.deepEqual(layoutSessionTrendCostLabels([item], { ...area, right: 8 }), []);
});

test('daily candle costs remain isolated for equal session IDs from different sources', () => {
  const sharedIdentity = {
    assistant_type: 'copilot',
    source_kind: 'copilot-app',
    session_id: 'shared-session',
  };
  const entries = [
    {
      ...sharedIdentity,
      source_dir_key: 'aa',
      timestamp: '2026-09-14T08:00:00Z',
      turn_no: 1,
      delta_tokens: { input: 80, output: 20, total: 100 },
    },
    {
      ...sharedIdentity,
      source_dir_key: 'bb',
      timestamp: '2026-09-14T09:00:00Z',
      turn_no: 1,
      delta_tokens: { input: 240, output: 60, total: 300 },
    },
  ];
  const sessions = [
    { ...sharedIdentity, source_dir_key: 'aa', total_tokens: 100, cost_usd: 1 },
    { ...sharedIdentity, source_dir_key: 'bb', total_tokens: 300, cost_usd: 6 },
  ];

  const candles = aggregateDailyTokenCandles(
    entries,
    sessions,
    60,
    '2026-09-14',
    new Date('2026-09-15T00:00:00Z')
  );

  assert.equal(candles[8].total, 100);
  assert.equal(candles[8].cost, 1);
  assert.equal(candles[9].total, 300);
  assert.equal(candles[9].cost, 6);
  assert.equal(candles.reduce((total, candle) => total + candle.cost, 0), 7);
});
