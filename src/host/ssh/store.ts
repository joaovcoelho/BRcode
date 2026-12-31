/*
 * Copyright (c) 2026 João Vitor Coelho
 * Licensed under the Business Source License 1.1 (BSL 1.1).
 * See LICENSE file in the project root for details.
 */

// What the Remote Explorer shows. Read from ~/.ssh each time: the files are the only record.

import {create} from 'zustand';
import {configError, deviceSys, keys, machines, resolve, sweepOnce, type ConfigError, type Key, type Sys} from './ssh';

export type Machine = {name: string; detail?: string};

type Remote = {loading: boolean; machines: Machine[]; keys: Key[]; error: ConfigError | null; failed: string | null};

export const useRemote = create<Remote>(() => ({loading: false, machines: [], keys: [], error: null, failed: null}));

const PARALLEL = 6;
let generation = 0;

/** Names and keys first; then each name's user, host and port as `ssh -G` gives them. */
export async function refresh(sys: Sys = deviceSys()): Promise<void> {
  const mine = ++generation;
  useRemote.setState({loading: true, failed: null});
  try {
    await sweepOnce(sys).catch(() => {});
    const me = (await sys.exec('/system/bin/id', ['-un'])).stdout.trim();
    const [names, found, error] = await Promise.all([machines(sys), keys(sys), configError(sys)]);
    if (mine !== generation) {
      return;
    }
    const old = new Map(useRemote.getState().machines.map(m => [m.name, m.detail]));
    const rows: Machine[] = error ? [] : names.map(name => ({name, detail: old.get(name)}));
    useRemote.setState({loading: false, machines: rows, keys: found, error});
    let next = 0;
    const worker = async () => {
      while (next < rows.length && mine === generation) {
        const i = next++;
        const config = await resolve(sys, rows[i].name).catch(() => null);
        if (config && mine === generation) {
          // With no user set, ssh -G names the phone's own app user, which means nothing to a reader.
          const user = config.user === me ? '' : `${config.user}@`;
          rows[i] = {name: rows[i].name, detail: `${user}${config.hostname}:${config.port}`};
          useRemote.setState({machines: [...rows]});
        }
      }
    };
    await Promise.all(Array.from({length: PARALLEL}, worker));
  } catch (err) {
    if (mine === generation) {
      useRemote.setState({loading: false, failed: err instanceof Error ? err.message : String(err)});
    }
  }
}
