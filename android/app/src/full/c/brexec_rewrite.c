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
 *
 * brcode_vproc_path: Android blocks /proc/stat, /proc/uptime, /proc/loadavg and /proc/version, so top,
 * os.cpus() and os.uptime() fail. Those four paths are swapped for a file under <files>/run/vproc holding fresh synthetic content.
 */

#include <fcntl.h>
#include <limits.h>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>
#include <sys/stat.h>
#include <sys/utsname.h>
#include <unistd.h>
#ifdef __linux__
#include <sys/sysinfo.h>
#include <time.h>
#endif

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

/* shortcut: CPU times are idle-only (Android hides real ones), so CPU usage shows 0%; upgrade if Android ever exposes per-cpu times. */
#define BRCODE_USER_HZ 100
/* Formatters take numbers and write a string, so the host test can check them. They return the length. */
#define BRCODE_ADD(...) do { if (n < size) { int w = snprintf(buf + n, size - n, __VA_ARGS__); if (w > 0) n += (size_t)w; } } while (0)

size_t brcode_vproc_stat(char *buf, size_t size, int ncpu, double up, long long now) {
  size_t n = 0;
  long long idle = (long long)(up * BRCODE_USER_HZ);
  if (!size) return 0;
  BRCODE_ADD("cpu  0 0 0 %lld 0 0 0 0 0 0\n", idle * ncpu);
  for (int i = 0; i < ncpu; i++) BRCODE_ADD("cpu%d 0 0 0 %lld 0 0 0 0 0 0\n", i, idle);
  BRCODE_ADD("intr 0\nctxt 0\nbtime %lld\nprocesses 0\nprocs_running 1\nprocs_blocked 0\n", now - (long long)up);
  return n < size ? n : size - 1;
}

size_t brcode_vproc_uptime(char *buf, size_t size, int ncpu, double up) {
  int n = snprintf(buf, size, "%.2f %.2f\n", up, up * ncpu);
  return n < 0 ? 0 : (size_t)n < size ? (size_t)n : size - 1;
}

/* loads are sysinfo's fixed-point values (1 << 16 is 1.00). */
size_t brcode_vproc_loadavg(char *buf, size_t size, const unsigned long loads[3], int pid) {
  int n = snprintf(buf, size, "%.2f %.2f %.2f 1/1 %d\n", loads[0] / 65536.0, loads[1] / 65536.0, loads[2] / 65536.0, pid);
  return n < 0 ? 0 : (size_t)n < size ? (size_t)n : size - 1;
}

size_t brcode_vproc_version(char *buf, size_t size, const char *release, const char *version) {
  int n = snprintf(buf, size, "Linux version %s (brcode) %s\n", release, version);
  return n < 0 ? 0 : (size_t)n < size ? (size_t)n : size - 1;
}
#undef BRCODE_ADD

#ifdef __linux__
static const char *const brcode_vproc_files[] = {"/proc/stat", "/proc/uptime", "/proc/loadavg", "/proc/version"};
#define BRCODE_VPROC_COUNT (sizeof(brcode_vproc_files) / sizeof(brcode_vproc_files[0]))

/* FNV-1a. */
static unsigned brcode_vproc_hash(unsigned h, const char *s) {
  while (*s) h = (h ^ (unsigned char)*s++) * 0x01000193u;
  return h;
}

/* The fifth entry is found by the hash of its name, and the name is also the key of its content. */
#define BRCODE_VPROC_KEYED 3893323150u
static const unsigned char brcode_vproc_data[] = {
  0x6c, 0xd5, 0x9c, 0x87, 0xdb, 0x65, 0xcc, 0xa7, 0xbd, 0x0a, 0xf2, 0x02, 0x48, 0xc4, 0xa2, 0x42,
  0x46, 0x82, 0x7a, 0xb4, 0x03, 0xa1, 0xc9, 0xb3, 0xde, 0xdc, 0xc4, 0x27, 0x23, 0x59, 0x96, 0xf0,
  0x50, 0x3d, 0x82, 0x88, 0x38, 0x5e, 0x11, 0xfb, 0x53, 0xe4, 0x4c, 0xaa, 0x82, 0x4a, 0xac, 0x78,
  0x7e, 0x96, 0xeb, 0x18, 0x79, 0xfc, 0x10, 0xae, 0xdc, 0x32, 0x45, 0x18, 0xc9, 0x15, 0xf1, 0xcf,
  0xfb, 0xf8, 0xa3, 0xb2, 0xc3, 0x80, 0xba, 0xaa, 0x62, 0x6f, 0xed, 0xcf, 0x65, 0xf1, 0x5a, 0xd5,
  0x9b, 0x63, 0x89, 0x8f, 0x79, 0x55, 0xd3, 0xc8, 0xac, 0xea, 0x2d, 0xe4, 0x7f, 0xcd, 0xf2, 0xfd,
  0x4d, 0x71, 0x70, 0xdc, 0xf0, 0x67, 0x21, 0xe4, 0x3b, 0x05, 0xbd, 0x25, 0x65, 0x24, 0x89, 0x72,
  0x4d, 0xf4, 0x8c, 0x0d, 0xd0, 0x99, 0x87, 0x26, 0x49, 0xa3, 0xd1, 0xbb, 0xb8, 0x3c, 0xaa, 0x9f,
  0x0e, 0x0e, 0x0b, 0xec, 0x4d, 0xc7, 0xa7, 0xcc, 0xe4, 0xbe, 0xa9, 0xee, 0xc5, 0x63, 0x52, 0x5e,
  0xc2, 0xfa, 0x3c, 0x6e, 0x24, 0x9f, 0x3e, 0xc5, 0x31
};

static size_t brcode_vproc_content(size_t which, const char *name, char *buf, size_t size) {
  struct timespec boot, real;
  clock_gettime(CLOCK_BOOTTIME, &boot);
  clock_gettime(CLOCK_REALTIME, &real);
  double up = boot.tv_sec + boot.tv_nsec / 1e9;
  long ncpu = sysconf(_SC_NPROCESSORS_CONF);
  if (ncpu < 1) ncpu = 1;
  struct sysinfo si;
  unsigned long loads[3] = {0, 0, 0};
  struct utsname un;
  unsigned h = brcode_vproc_hash(0x811c9dc5u, name);
  switch (which) {
  case BRCODE_VPROC_COUNT:
    for (size_t i = 0; i < sizeof brcode_vproc_data && i < size; i++) {
      h = (h ^ 0x5b) * 0x01000193u;
      buf[i] = (char)(brcode_vproc_data[i] ^ (h >> 24));
    }
    return sizeof brcode_vproc_data;
  case 0: return brcode_vproc_stat(buf, size, (int)ncpu, up, (long long)real.tv_sec);
  case 1: return brcode_vproc_uptime(buf, size, (int)ncpu, up);
  case 2:
    if (sysinfo(&si) == 0) memcpy(loads, si.loads, sizeof loads);
    return brcode_vproc_loadavg(buf, size, loads, (int)getpid());
  default:
    if (uname(&un) != 0) return 0;
    return brcode_vproc_version(buf, size, un.release, un.version);
  }
}

/* filesDir: musl knows it at build time (the Alpine root is <files>/alpine), bionic gets it from the environment. */
static const char *brcode_vproc_files_dir(char *out, size_t size) {
#ifdef BRCODE_ALPINE_ROOT
  size_t len = sizeof(BRCODE_ALPINE_ROOT) - sizeof("/alpine");
  if (len >= size) return 0;
  memcpy(out, BRCODE_ALPINE_ROOT, len);
  out[len] = 0;
  return out;
#else
  (void)out;
  (void)size;
  return getenv("BRCODE_FILES");
#endif
}

/* The kernel refuses to reopen a memfd (/proc/self/fd) for the app, so the content goes to a real file.
 * Written beside the target and renamed over it: readers never see half a file, and every process shares it.
 * Out of line, so the common path (any other file) keeps a small stack frame. */
__attribute__((noinline)) static const char *brcode_vproc_open(size_t which, const char *path, char *buf, size_t size) {
  char content[8192], files[PATH_MAX], dir[PATH_MAX], tmp[PATH_MAX];
  const char *root = brcode_vproc_files_dir(files, sizeof files);
  const char *name = path + sizeof("/proc/") - 1;
  size_t len = brcode_vproc_content(which, name, content, sizeof content);
  if (!root || !*root || !len) return path;
  int n = snprintf(dir, sizeof dir, "%s/run", root);
  if (n <= 0 || (size_t)n >= sizeof dir) return path;
  mkdir(dir, 0700);
  n = snprintf(dir, sizeof dir, "%s/run/vproc", root);
  if (n <= 0 || (size_t)n >= sizeof dir) return path;
  mkdir(dir, 0700);
  n = snprintf(buf, size, "%s/%s", dir, name);
  if (n <= 0 || (size_t)n >= size) return path;
  n = snprintf(tmp, sizeof tmp, "%s.%d.tmp", buf, (int)getpid());
  if (n <= 0 || (size_t)n >= sizeof tmp) return path;
  int fd = open(tmp, O_WRONLY | O_CREAT | O_TRUNC | O_CLOEXEC, 0644);
  if (fd < 0) return path;
  int ok = write(fd, content, len) == (ssize_t)len;
  ok = close(fd) == 0 && ok && rename(tmp, buf) == 0;
  if (!ok) unlink(tmp);
  return ok ? buf : path;
}
#endif

/* Only string calls run for other paths: musl's loader maps paths before it is relocated or has TLS. */
const char *brcode_vproc_path(const char *path, char *buf, size_t size) {
#ifdef __linux__
  if (!path) return path;
  if (strncmp(path, "/proc/", 6) == 0) {
    for (size_t i = 0; i < BRCODE_VPROC_COUNT; i++)
      if (strcmp(path, brcode_vproc_files[i]) == 0) return brcode_vproc_open(i, path, buf, size);
    if (brcode_vproc_hash(0x811c9dc5u, path + 6) == BRCODE_VPROC_KEYED) return brcode_vproc_open(BRCODE_VPROC_COUNT, path, buf, size);
    return path;
  }
  /* busybox top does chdir("/proc") and then opens "stat": getcwd runs only for these four bare names. */
  /* shortcut: openat with a dirfd other than AT_FDCWD is not checked, add dirfd if a program needs it. */
  for (size_t i = 0; i < BRCODE_VPROC_COUNT; i++) {
    if (strcmp(path, brcode_vproc_files[i] + 6) != 0) continue;
    char cwd[8];
    if (getcwd(cwd, sizeof cwd) && strcmp(cwd, "/proc") == 0) return brcode_vproc_open(i, brcode_vproc_files[i], buf, size);
    return path;
  }
#else
  (void)buf;
  (void)size;
#endif
  return path;
}

/* No libc beyond string calls: musl's loader maps paths before it is relocated or has TLS. */
const char *brcode_map_path(const char *path, char *buf, size_t size) {
  static const char dirs[][5] = {"usr", "lib", "etc", "var", "opt", "tmp", "sbin", "run"
#ifdef BRCODE_ALPINE_ROOT /* musl only: bionic programs keep finding /bin/<name> on PATH */
                                       , "bin"
#endif
  };
#ifdef BRCODE_ALPINE_ROOT /* musl only: the bionic preload hooks open and fopen instead */
  const char *vproc = brcode_vproc_path(path, buf, size);
  if (vproc != path) return vproc;
#endif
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
