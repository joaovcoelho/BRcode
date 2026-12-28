/*
 * Copyright (c) 2026 João Vitor Coelho
 * Licensed under the Business Source License 1.1 (BSL 1.1).
 * See LICENSE file in the project root for details.
 */

import {createContext, useContext, type ReactNode} from 'react';
import {StyleSheet, View} from 'react-native';

const Preview = createContext(false);

/** True while the page is only previewed: work that opening it starts must wait. */
export const usePreviewed = () => useContext(Preview);

type LayersProps<Id extends string> = {
  /** The page in use, mounted whatever is drawn over it. */
  page: Id | null;
  shown: Id | null;
  /** The page takes room beside its neighbours; a preview then lies over them. Else pages fill the parent. */
  beside?: {open: boolean};
  children: (id: Id) => ReactNode;
};

/** The page in use and the previewed one. Keyed, so a page that is kept is the one that was previewed. */
export function PageLayers<Id extends string>({page, shown, beside, children}: LayersProps<Id>) {
  const ids = [...new Set([page, shown])].filter((id): id is Id => id !== null);
  return (
    <View style={beside ? styles.beside : styles.fill}>
      {ids.map(id => {
        const inUse = id === page && (!beside || beside.open || shown === null);
        return (
          <View
            key={id}
            testID={`page-${id}`}
            style={[inUse ? !beside && styles.fill : beside ? styles.overBeside : styles.over, id !== shown && styles.hidden]}>
            <Preview.Provider value={id !== page}>{children(id)}</Preview.Provider>
          </View>
        );
      })}
    </View>
  );
}

/** While a preview is held, a second finger presses nothing, native views included. */
export const PreviewShield = () => <View testID="preview-shield" collapsable={false} style={StyleSheet.absoluteFill} />;

const styles = StyleSheet.create({
  fill: {flex: 1},
  beside: {zIndex: 1},
  over: {position: 'absolute', top: 0, left: 0, right: 0, bottom: 0},
  overBeside: {position: 'absolute', top: 0, left: 0, bottom: 0},
  hidden: {opacity: 0},
});
