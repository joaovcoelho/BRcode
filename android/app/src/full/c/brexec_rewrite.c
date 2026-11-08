/*
 * Copyright (c) 2026 João Vitor Coelho
 * Licensed under the Business Source License 1.1 (BSL 1.1).
 * See LICENSE file in the project root for details.
 */

/*
 * Exec rewrite shared by libbrexec-preload.so (bionic) and BRcode's musl execve (build-musl.sh).
 * Android refuses exec of app-storage files (W^X), so a script runs as "interpreter script" and a
 * program runs as "BRCODE_FILES/bin/brexec program". Linux paths Android lacks (/usr/bin/env,
 * /bin/bash), as a program or as an interpreter, are found on PATH by name.
 *
 * brcode_map_path is BRcode's Linux file layout: the top-level directories Android does not have
 * (/usr, /lib, /etc, ...) live under BRCODE_FILES/alpine, where apk installs Alpine packages. BRcode's
 * musl applies it to every path it passes to the kernel.
 */

#include <fcntl.h>
#include <limits.h>
#include <stdlib.h>
#include <string.h>
#include <unistd.h>

#define BRCODE_MAX_HOPS 4

static char *brcode_join(const char *dir, size_t dir_len, const char *name) {
  size_t name_len = strlen(name);
  char *out = malloc(dir_len + name_len + 2);
  if (!out) return 0;
  memcpy(out, dir, dir_len);
  out[dir_len] = '/';
  memcpy(out + dir_len + 1, name, name_len + 1);
  return out;
}

char *brcode_which(const char *name) {
  const char *path = getenv("PATH");
  if (!path || !*name || strchr(name, '/')) return 0;
  for (const char *p = path; *p;) {
    const char *end = strchr(p, ':');
    size_t len = end ? (size_t)(end - p) : strlen(p);
    if (len) {
      char *cand = brcode_join(p, len, name);
      if (cand && access(cand, X_OK) == 0) return cand;
      free(cand);
    }
    p += len + (end ? 1 : 0);
  }
  return 0;
}

/* Under the app's data dir, the parent of filesDir. */
static int brcode_in_app(const char *file) {
  const char *files = getenv("BRCODE_FILES");
  char root[PATH_MAX], real[PATH_MAX];
  if (!files || !realpath(files, root) || !realpath(file, real)) return 0;
  char *slash = strrchr(root, '/');
  if (!slash || slash == root) return 0;
  *slash = 0;
  size_t len = strlen(root);
  return strncmp(real, root, len) == 0 && real[len] == '/';
}

static size_t brcode_argc(char *const argv[]) {
  size_t n = 0;
  while (argv && argv[n]) n++;
  return n;
}

/* [head..., file, argv[1]...] */
static char **brcode_argv(char **head, size_t heads, const char *file, char *const argv[]) {
  size_t n = brcode_argc(argv);
  char **out = calloc(heads + n + 2, sizeof(char *));
  if (!out) return 0;
  for (size_t i = 0; i < heads; i++) out[i] = head[i];
  out[heads] = (char *)file;
  for (size_t i = 1; i < n; i++) out[heads + i] = argv[i];
  return out;
}

#ifdef BRCODE_ALPINE_ROOT
#define brcode_alpine_parts(files) "", BRCODE_ALPINE_ROOT
#else
#define brcode_alpine_parts(files) (files), "/alpine"
#endif

/* No libc beyond string calls: musl's loader maps paths before it is relocated or has TLS. */
const char *brcode_map_path(const char *path, char *buf, size_t size) {
  static const char dirs[][5] = {"usr", "lib", "etc", "var", "opt", "tmp", "sbin", "run"
#ifdef BRCODE_ALPINE_ROOT /* musl only: bionic programs keep finding /bin/<name> on PATH */
                                       , "bin"
#endif
  };
  if (!path || path[0] != '/') return path;
  for (size_t i = 0; i < sizeof(dirs) / sizeof(dirs[0]); i++) {
    size_t len = strlen(dirs[i]);
    if (strncmp(path + 1, dirs[i], len) != 0 || (path[len + 1] != '/' && path[len + 1] != 0)) continue;
#ifndef BRCODE_ALPINE_ROOT
    const char *files = getenv("BRCODE_FILES");
    if (!files) return path;
#endif
    const char *parts[] = {brcode_alpine_parts(files), path};
    size_t used = 0;
    for (size_t p = 0; p < 3; p++) {
      size_t n = strlen(parts[p]);
      if (used + n >= size) return path;
      memcpy(buf + used, parts[p], n);
      used += n;
    }
    buf[used] = 0;
    return buf;
  }
  return path;
}

static char *brcode_missing_linux_program(const char *path) {
  static const char *const dirs[] = {"/bin/", "/sbin/", "/usr/bin/", "/usr/sbin/", "/usr/local/bin/"};
  for (size_t i = 0; i < sizeof(dirs) / sizeof(dirs[0]); i++) {
    size_t len = strlen(dirs[i]);
    if (strncmp(path, dirs[i], len) == 0 && !strchr(path + len, '/')) return brcode_which(path + len);
  }
  return 0;
}

static int brcode_step(const char *path, char *const argv[], const char **npath, char ***nargv) {
  char head[256];
  int fd = open(path, O_RDONLY | O_CLOEXEC);
  if (fd < 0) {
    char *found = brcode_missing_linux_program(path);
    if (!found) return 0;
    *npath = found;
    *nargv = (char **)argv;
    return 1;
  }
  ssize_t got = read(fd, head, sizeof(head) - 1);
  close(fd);
  if (got <= 0) return 0;
  head[got] = 0;

  if (got >= 2 && head[0] == '#' && head[1] == '!') {
    char *line = head + 2, *nl = strchr(line, '\n');
    if (!nl) return 0;
    *nl = 0;
    if (nl > line && nl[-1] == '\r') nl[-1] = 0;
    while (*line == ' ' || *line == '\t') line++;
    char *interp = line, *arg = 0;
    while (*line && *line != ' ' && *line != '\t') line++;
    if (*line) {
      *line++ = 0;
      while (*line == ' ' || *line == '\t') line++;
      if (*line) arg = line;
    }
    const char *base = strrchr(interp, '/') ? strrchr(interp, '/') + 1 : interp;
    int exists = access(interp, X_OK) == 0;
    if (exists && !brcode_in_app(interp) && !brcode_in_app(path)) return 0; /* Linux would run it as is */
    char *heads[8];
    size_t nheads = 0;
    if (strcmp(base, "env") == 0 && arg) {
      if (strncmp(arg, "-S", 2) == 0 && (arg[2] == ' ' || arg[2] == '\t')) arg += 3;
      while (*arg == ' ' || *arg == '\t') arg++;
      char *rest;
      char *word = strtok_r(arg, " \t", &rest);
      char *prog = word ? brcode_which(word) : 0;
      if (!prog) return 0;
      heads[nheads++] = prog;
      while (nheads < 7 && (word = strtok_r(0, " \t", &rest))) heads[nheads++] = strdup(word);
    } else {
      char *prog = exists ? strdup(interp) : strcmp(base, "sh") == 0 ? strdup("/system/bin/sh") : brcode_which(base);
      if (!prog) return 0;
      heads[nheads++] = prog;
      if (arg) heads[nheads++] = strdup(arg);
    }
    *npath = heads[0];
    *nargv = brcode_argv(heads, nheads, path, argv);
    return *nargv != 0;
  }

  if (!brcode_in_app(path)) return 0;
  char *runner;
  if (got >= 4 && memcmp(head, "\177ELF", 4) == 0) {
    const char *files = getenv("BRCODE_FILES");
    runner = files ? brcode_join(files, strlen(files), "bin/brexec") : 0;
    if (!runner || access(runner, X_OK) != 0) return 0;
  } else {
    /* No #!: shells run it with sh, as execvp does on ENOEXEC. */
    runner = strdup("/system/bin/sh");
  }
  *npath = runner;
  *nargv = brcode_argv(&runner, 1, path, argv);
  return *nargv != 0;
}

#define BRCODE_PRELOAD_NAME "libbrexec-preload"
#define BRCODE_ENV_MAX 4096

static char brcode_env_preload[BRCODE_ENV_MAX], brcode_env_files[BRCODE_ENV_MAX];
static int brcode_env_has_preload, brcode_env_has_files;

static int brcode_capture(const char *name, const char *value, char *buf) {
  size_t nlen = strlen(name), vlen = value ? strlen(value) : 0;
  if (!vlen || nlen + vlen + 1 >= BRCODE_ENV_MAX) return 0;
  memcpy(buf, name, nlen);
  memcpy(buf + nlen, value, vlen + 1);
  return 1;
}

/* env -i and friends drop the exec layer: put LD_PRELOAD and BRCODE_FILES back (termux-exec does the same). */
void brcode_exec_env_init(void) {
  const char *preload = getenv("LD_PRELOAD");
  if (!brcode_env_has_files) brcode_env_has_files = brcode_capture("BRCODE_FILES=", getenv("BRCODE_FILES"), brcode_env_files);
  /* Only our own preload is restored; a foreign LD_PRELOAD is not ours to spread. */
  if (!brcode_env_has_preload && preload && strstr(preload, BRCODE_PRELOAD_NAME))
    brcode_env_has_preload = brcode_capture("LD_PRELOAD=", preload, brcode_env_preload);
}

static int brcode_env_is(const char *entry, const char *prefix) {
  return strncmp(entry, prefix, strlen(prefix)) == 0;
}

char *const *brcode_exec_env(char *const envp[]) {
  brcode_exec_env_init();
  if (!brcode_env_has_files && !brcode_env_has_preload) return envp;
  size_t n = 0;
  int files = 0, ours = 0;
  const char *foreign = 0;
  for (; envp && envp[n]; n++) {
    if (brcode_env_is(envp[n], "BRCODE_FILES=")) files = 1;
    else if (brcode_env_is(envp[n], "LD_PRELOAD=")) {
      if (strstr(envp[n], BRCODE_PRELOAD_NAME)) ours = 1;
      else foreign = envp[n] + strlen("LD_PRELOAD=");
    }
  }
  int add_files = brcode_env_has_files && !files;
  int add_preload = brcode_env_has_preload && !ours;
  if (!add_files && !add_preload) return envp;

  char **out = calloc(n + 3, sizeof(char *));
  if (!out) return envp;
  size_t k = 0;
  for (size_t i = 0; i < n; i++)
    if (!(add_preload && brcode_env_is(envp[i], "LD_PRELOAD="))) out[k++] = envp[i];
  if (add_files) out[k++] = brcode_env_files;
  if (add_preload) {
    char *entry = brcode_env_preload;
    if (foreign && *foreign) {
      size_t olen = strlen(brcode_env_preload), flen = strlen(foreign);
      entry = malloc(olen + flen + 2);
      if (!entry) return envp;
      memcpy(entry, brcode_env_preload, olen);
      entry[olen] = ':';
      memcpy(entry + olen + 1, foreign, flen + 1);
    }
    out[k++] = entry;
  }
  return out;
}

/* Allocations live until the exec. */
int brcode_exec_rewrite(const char *path, char *const argv[], const char **npath, char ***nargv) {
  int changed = 0;
  for (int hop = 0; hop < BRCODE_MAX_HOPS && path; hop++) {
    const char *p;
    char **a;
    char buf[PATH_MAX];
    const char *real = brcode_map_path(path, buf, sizeof buf);
    if (real != path && access(real, F_OK) == 0) {
      path = strdup(real);
      changed = 1;
    }
    if (!brcode_step(path, argv, &p, &a)) break;
    path = p;
    argv = a;
    changed = 1;
  }
  if (changed) {
    *npath = path;
    *nargv = (char **)argv;
  }
  return changed;
}
