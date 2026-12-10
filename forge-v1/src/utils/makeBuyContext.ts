/** "Use in further manufacturing" mode: what the list labels and the item panel share. */

import { createContext } from 'react';
import type { MakeOrBuy } from '../types';

export interface MakeBuyItem {
  product_id?:   number;
  blueprint_id?: number;
  me?:           number;
  te?:           number;
}

export interface MakeBuyContextValue {
  /** True while the current page is in "Use in further manufacturing" mode */
  active:  boolean;
  /** Changes when hubs or the saved setup change, so rows ask again */
  scope:   string;
  results: ReadonlyMap<string, MakeOrBuy | null>;
  request: (item: MakeBuyItem) => void;
}

export const makeBuyKey = (scope: string, i: MakeBuyItem) =>
  `${scope}|${i.product_id ?? ''}|${i.blueprint_id ?? ''}|${i.me ?? 0}|${i.te ?? 0}`;

export const MakeBuyContext = createContext<MakeBuyContextValue>({
  active: false, scope: '', results: new Map(), request: () => {},
});
