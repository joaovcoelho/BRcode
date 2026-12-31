/*
 * Copyright (c) 2026 João Vitor Coelho
 * Licensed under the Business Source License 1.1 (BSL 1.1).
 * See LICENSE file in the project root for details.
 */

// ssh_config as OpenSSH reads it, as far as the app needs it: the names to list and the entry of a
// typed "ssh ..." line. What a name resolves to is always asked from `ssh -G`.

export type ConfigFs = {
  /** null when there is no such file. */
  read(path: string): Promise<string | null>;
  /** The names in a folder; empty when there is none. */
  list(dir: string): Promise<string[]>;
};

export const TYPE_A_COMMAND = 'Type a command such as ssh user@host -p 22';

// eslint-disable-next-line no-control-regex
const CONTROL = /[\x00-\x1f\x7f]/;

/** OpenSSH's argv_split: quotes and backslash, no expansion; `#` starts a comment. null: a quote is open. */
export function words(line: string): string[] | null {
  const out: string[] = [];
  let word: string | null = null;
  let quote = '';
  for (let i = 0; i < line.length; i++) {
    const c = line[i];
    const next = line[i + 1];
    if (c === '\\' && (next === '\\' || next === '"' || next === "'" || (!quote && next === ' '))) {
      word = (word ?? '') + next;
      i++;
    } else if (quote) {
      if (c === quote) {
        quote = '';
      } else {
        word += c;
      }
    } else if (c === '"' || c === "'") {
      quote = c;
      word ??= '';
    } else if (c === ' ' || c === '\t' || c === '\r') {
      if (word !== null) {
        out.push(word);
        word = null;
      }
    } else if (c === '#' && word === null) {
      break;
    } else {
      word = (word ?? '') + c;
    }
  }
  if (quote) {
    return null;
  }
  if (word !== null) {
    out.push(word);
  }
  return out;
}

/** A name the list shows: one machine, and never something ssh could take for an option. */
const isHostName = (name: string) => !!name && !/[*?]/.test(name) && !/^[!-]/.test(name) && !CONTROL.test(name);

const segment = (pattern: string) =>
  new RegExp(`^${pattern.replace(/[.+^${}()|\\]/g, '\\$&').replace(/\*/g, '.*').replace(/\?/g, '.')}$`);

async function expand(pattern: string, fs: ConfigFs): Promise<string[]> {
  let paths = [''];
  for (const part of pattern.split('/').slice(1)) {
    if (!/[*?[]/.test(part)) {
      paths = paths.map(dir => `${dir}/${part}`);
      continue;
    }
    const match = segment(part);
    const found = await Promise.all(
      paths.map(async dir =>
        (await fs.list(dir || '/'))
          .filter(name => (part.startsWith('.') || !name.startsWith('.')) && match.test(name))
          .sort()
          .map(name => `${dir}/${name}`),
      ),
    );
    paths = found.flat();
  }
  return paths;
}

function parseLine(line: string): {keyword: string; args: string[]} {
  const match = /^\s*([A-Za-z0-9]+)(?:\s*=\s*|\s+)(.*)$/.exec(line.replace(/\r$/, ''));
  return match ? {keyword: match[1].toLowerCase(), args: words(match[2]) ?? []} : {keyword: '', args: []};
}

/** The number (from 1) of the "Host <name>" line that names this machine and no other; null when none does. */
export function ownBlock(text: string, name: string): number | null {
  const at = text.split('\n').findIndex(line => {
    const {keyword, args} = parseLine(line);
    return keyword === 'host' && args.length === 1 && args[0] === name;
  });
  return at < 0 ? null : at + 1;
}

/** ssh reads at most 16 levels of Include. */
const MAX_DEPTH = 16;

/** Every named machine of the file and of the files it includes, in order. */
export async function hostNames(
  file: string,
  home: string,
  fs: ConfigFs,
  onFile: (path: string, text: string) => void = () => {},
): Promise<string[]> {
  const names: string[] = [];
  const visit = async (path: string, depth: number): Promise<void> => {
    const text = depth > MAX_DEPTH ? null : await fs.read(path).catch(() => null);
    if (text !== null) {
      onFile(path, text);
    }
    for (const line of (text ?? '').split('\n')) {
      const {keyword, args} = parseLine(line);
      if (keyword === 'host') {
        names.push(...args.filter(name => isHostName(name) && !names.includes(name)));
      } else if (keyword === 'include') {
        for (const arg of args) {
          const full = arg.startsWith('~/') ? `${home}${arg.slice(1)}` : arg.startsWith('/') ? arg : `${home}/.ssh/${arg}`;
          for (const included of await expand(full, fs)) {
            await visit(included, depth + 1);
          }
        }
      }
    }
  };
  await visit(file, 0);
  return names;
}

export type NewHost = {name: string; lines: string[]; hasKey: boolean};

const HOST = /^(?:[\p{L}\p{N}_][\p{L}\p{N}_.-]*|[0-9A-Fa-f]*:[0-9A-Fa-f:.]+)$/u;
const USER = /^[^\s"'\\#@-][^\s"'\\]*$/;
const PATH = /^[^"'\\]+$/;
const FORWARD = /^((?:(?:\[[^\]\s]+\]|[^:\s[\]]*):)?\d+):((?:\[[^\]\s]+\]|[^:\s[\]]+):\d+)$/;
/** These would open or close blocks of the file, so an entry cannot hold them. */
const STRUCTURE = ['host', 'match', 'include'];

export const quoted = (value: string) => (/[\s#]/.test(value) ? `"${value}"` : value);

/** A typed "ssh ..." line as a config entry; null when the line is not one an entry can hold. */
export function parseSshCommand(line: string): NewHost | null {
  const argv = CONTROL.test(line) ? null : words(line.trim());
  if (!argv || argv.shift() !== 'ssh') {
    return null;
  }
  let user: string | undefined;
  let port: string | undefined;
  let destination: string | undefined;
  let hasKey = false;
  const options: string[] = [];
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    if (!arg.startsWith('-')) {
      if (destination !== undefined) {
        return null;
      }
      destination = arg;
      continue;
    }
    const flag = arg[1] ?? '';
    if ('AC46'.includes(flag) && arg.length === 2) {
      options.push({A: 'ForwardAgent yes', C: 'Compression yes', 4: 'AddressFamily inet', 6: 'AddressFamily inet6'}[flag]!);
      continue;
    }
    const value = arg.length > 2 ? arg.slice(2) : argv[++i];
    if (!value) {
      return null;
    }
    if (flag === 'p') {
      port ??= value;
    } else if (flag === 'l' && USER.test(value)) {
      user ??= value;
    } else if (flag === 'i' && PATH.test(value)) {
      options.push(`IdentityFile ${quoted(value)}`);
      hasKey = true;
    } else if (flag === 'J' && /^[^\s"'\\#-][^\s"'\\#]*$/.test(value)) {
      options.push(`ProxyJump ${value}`);
    } else if ((flag === 'L' || flag === 'R') && FORWARD.test(value)) {
      const [, from, to] = FORWARD.exec(value)!;
      options.push(`${flag === 'L' ? 'Local' : 'Remote'}Forward ${from} ${to}`);
    } else if (flag === 'D' && /^(?:[^:\s]*:)?\d+$/.test(value)) {
      options.push(`DynamicForward ${value}`);
    } else if (flag === 'o') {
      const option = /^([A-Za-z0-9]+)(?:\s*=\s*|\s+)(\S.*)$/.exec(value);
      if (!option || STRUCTURE.includes(option[1].toLowerCase())) {
        return null;
      }
      hasKey ||= option[1].toLowerCase() === 'identityfile';
      options.push(`${option[1]} ${option[2]}`);
    } else {
      return null;
    }
  }
  const url = /^ssh:\/\/(?:([^@/]+)@)?(\[[^\]]+\]|[^:/@[\]]+)(?::(\d+))?\/?$/.exec(destination ?? '');
  const at = url ? -1 : (destination ?? '').lastIndexOf('@');
  const host = url ? url[2].replace(/^\[|\]$/g, '') : (destination ?? '').slice(at + 1);
  const named = url ? url[1] : at >= 0 ? destination!.slice(0, at) : undefined;
  port = port ?? url?.[3];
  if (named !== undefined && !USER.test(named)) {
    return null;
  }
  user = user ?? named;
  if (!HOST.test(host) || (port !== undefined && !(/^\d{1,5}$/.test(port) && +port > 0 && +port < 65536))) {
    return null;
  }
  return {
    name: host,
    // Typed options first: in ssh_config the first value wins, as -o does on the command line.
    lines: [...options, `HostName ${host}`, ...(user ? [`User ${user}`] : []), ...(port ? [`Port ${port}`] : [])],
    hasKey,
  };
}

export function hostEntry(host: NewHost, key?: string): string {
  const lines = key ? [...host.lines, `IdentityFile ${quoted(`~/.ssh/${key}`)}`] : host.lines;
  return `\nHost ${host.name}\n${lines.map(line => `    ${line}\n`).join('')}`;
}

/** Files of ~/.ssh that are never a private key. */
const RESERVED = /^(config|authorized_keys|environment|rc|known_hosts.*|.*\.pub)$/i;

/** A plain file name; `%` and `$` would expand inside IdentityFile. */
export const isKeyName = (name: string) =>
  !/^[.-]|^\s|\s$/.test(name) && /^[^/"'\\%$]{1,64}$/.test(name) && !CONTROL.test(name) && !RESERVED.test(name);
