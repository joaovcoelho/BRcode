import {clampTreeWidth, TREE_COLLAPSE_BELOW, TREE_DEFAULT, TREE_MIN} from '../treeSplit';

test('clamps, then collapses below the threshold', () => {
  expect(clampTreeWidth(TREE_DEFAULT, 40, 200)).toBe(160);
  expect(clampTreeWidth(TREE_DEFAULT, 400, 180)).toBe(180);
  expect(clampTreeWidth(TREE_DEFAULT, -20, 200)).toBe(100);
  expect(clampTreeWidth(TREE_MIN, -1, 200)).toBe(TREE_MIN);
  expect(clampTreeWidth(TREE_DEFAULT, -TREE_DEFAULT, 200)).toBe(0);
  expect(clampTreeWidth(0, TREE_COLLAPSE_BELOW - 1, 200)).toBe(0);
  expect(clampTreeWidth(0, 80, 200)).toBe(80);
});
