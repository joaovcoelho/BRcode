/*
 * Copyright (c) 2026 João Vitor Coelho
 * Licensed under the Business Source License 1.1 (BSL 1.1).
 * See LICENSE file in the project root for details.
 */

/* LD_PRELOAD exec hooks for bionic programs; see brexec_rewrite.c. */

#define _GNU_SOURCE
#include <dlfcn.h>
#include <errno.h>
#include <fcntl.h>
#include <limits.h>
#include <stdarg.h>
#include <stdio.h>
#include <spawn.h>
#include <stdlib.h>
#include <string.h>
#include <unistd.h>

int brcode_exec_rewrite(const char *path, char *const argv[], const char **npath, char ***nargv);
char *brcode_which(const char *name);
const char *brcode_vproc_path(const char *path, char *buf, size_t size);
void brcode_exec_env_init(void);
char *const *brcode_exec_env(char *const envp[]);

extern char **environ;

typedef int (*execve_fn)(const char *, char *const[], char *const[]);
typedef int (*spawn_fn)(pid_t *, const char *, const posix_spawn_file_actions_t *, const posix_spawnattr_t *,
                        char *const[], char *const[]);

static execve_fn real_execve(void) {
  static execve_fn fn;
  if (!fn) fn = (execve_fn)dlsym(RTLD_NEXT, "execve");
  return fn;
}

__attribute__((constructor)) static void brcode_keep_env(void) {
  brcode_exec_env_init();
}

__attribute__((visibility("default"))) int execve(const char *path, char *const argv[], char *const envp[]) {
  const char *np;
  char **na;
  if (brcode_exec_rewrite(path, argv, &np, &na)) return real_execve()(np, na, brcode_exec_env(envp));
  return real_execve()(path, argv, brcode_exec_env(envp));
}

/* execvp's PATH search, through the execve hook. */
static int search_exec(const char *file, char *const argv[], char *const envp[]) {
  if (!*file) {
    errno = ENOENT;
    return -1;
  }
  if (strchr(file, '/')) return execve(file, argv, envp);
  const char *path = getenv("PATH");
  if (!path) path = "/system/bin";
  int denied = 0;
  for (const char *p = path; *p;) {
    const char *end = strchr(p, ':');
    size_t len = end ? (size_t)(end - p) : strlen(p);
    char *cand = malloc(len + strlen(file) + 2);
    if (!cand) return -1;
    memcpy(cand, p, len);
    cand[len] = '/';
    strcpy(cand + len + 1, file);
    execve(cand, argv, envp);
    free(cand);
    if (errno == EACCES) denied = 1;
    else if (errno != ENOENT && errno != ENOTDIR) return -1;
    p += len + (end ? 1 : 0);
  }
  errno = denied ? EACCES : ENOENT;
  return -1;
}

__attribute__((visibility("default"))) int execv(const char *path, char *const argv[]) {
  return execve(path, argv, environ);
}

__attribute__((visibility("default"))) int execvp(const char *file, char *const argv[]) {
  return search_exec(file, argv, environ);
}

__attribute__((visibility("default"))) int execvpe(const char *file, char *const argv[], char *const envp[]) {
  return search_exec(file, argv, envp);
}

static spawn_fn real_spawn(void) {
  static spawn_fn fn;
  if (!fn) fn = (spawn_fn)dlsym(RTLD_NEXT, "posix_spawn");
  return fn;
}

__attribute__((visibility("default"))) int posix_spawn(pid_t *pid, const char *path,
                                                       const posix_spawn_file_actions_t *actions,
                                                       const posix_spawnattr_t *attr, char *const argv[],
                                                       char *const envp[]) {
  const char *np;
  char **na;
  if (brcode_exec_rewrite(path, argv, &np, &na)) return real_spawn()(pid, np, actions, attr, na, brcode_exec_env(envp));
  return real_spawn()(pid, path, actions, attr, argv, brcode_exec_env(envp));
}

__attribute__((visibility("default"))) int posix_spawnp(pid_t *pid, const char *file,
                                                        const posix_spawn_file_actions_t *actions,
                                                        const posix_spawnattr_t *attr, char *const argv[],
                                                        char *const envp[]) {
  if (strchr(file, '/')) return posix_spawn(pid, file, actions, attr, argv, envp);
  char *found = brcode_which(file);
  if (!found) return ((spawn_fn)dlsym(RTLD_NEXT, "posix_spawnp"))(pid, file, actions, attr, argv, envp);
  int r = posix_spawn(pid, found, actions, attr, argv, envp);
  free(found);
  return r;
}

/* Android blocks /proc/stat, /proc/uptime, /proc/loadavg and /proc/version: these hooks open a synthetic copy. */
#define VPROC_REAL(type, name) \
  static type real = 0;        \
  if (!real) real = (type)dlsym(RTLD_NEXT, name)

#define VPROC_MODE(flags, mode)                                      \
  mode_t mode = 0;                                                   \
  if ((flags & O_CREAT) || (flags & O_TMPFILE) == O_TMPFILE) {       \
    va_list ap;                                                      \
    va_start(ap, flags);                                             \
    mode = (mode_t)va_arg(ap, int);                                  \
    va_end(ap);                                                      \
  }

#define VPROC_OPEN(fn)                                                                              \
  __attribute__((visibility("default"))) int fn(const char *path, int flags, ...) {                \
    typedef int (*open_fn)(const char *, int, ...);                                                 \
    VPROC_REAL(open_fn, #fn);                                                                       \
    VPROC_MODE(flags, mode)                                                                         \
    char buf[PATH_MAX];                                                                                   \
    return real(brcode_vproc_path(path, buf, sizeof buf), flags, mode);                             \
  }

#define VPROC_OPENAT(fn)                                                                            \
  __attribute__((visibility("default"))) int fn(int dirfd, const char *path, int flags, ...) {      \
    typedef int (*openat_fn)(int, const char *, int, ...);                                          \
    VPROC_REAL(openat_fn, #fn);                                                                     \
    VPROC_MODE(flags, mode)                                                                         \
    char buf[PATH_MAX];                                                                                   \
    return real(dirfd, brcode_vproc_path(path, buf, sizeof buf), flags, mode);                      \
  }

#define VPROC_FOPEN(fn)                                                                             \
  __attribute__((visibility("default"))) FILE *fn(const char *path, const char *mode) {            \
    typedef FILE *(*fopen_fn)(const char *, const char *);                                          \
    VPROC_REAL(fopen_fn, #fn);                                                                      \
    char buf[PATH_MAX];                                                                                   \
    return real(brcode_vproc_path(path, buf, sizeof buf), mode);                                    \
  }

VPROC_OPEN(open)
VPROC_OPEN(open64)
VPROC_OPENAT(openat)
VPROC_OPENAT(openat64)
VPROC_FOPEN(fopen)
VPROC_FOPEN(fopen64)

/* Fortified callers (_FORTIFY_SOURCE) pass no mode. */
__attribute__((visibility("default"))) int __open_2(const char *path, int flags) {
  static int (*real)(const char *, int);
  if (!real) real = (int (*)(const char *, int))dlsym(RTLD_NEXT, "__open_2");
  char buf[PATH_MAX];
  return real(brcode_vproc_path(path, buf, sizeof buf), flags);
}

__attribute__((visibility("default"))) int __openat_2(int dirfd, const char *path, int flags) {
  static int (*real)(int, const char *, int);
  if (!real) real = (int (*)(int, const char *, int))dlsym(RTLD_NEXT, "__openat_2");
  char buf[PATH_MAX];
  return real(dirfd, brcode_vproc_path(path, buf, sizeof buf), flags);
}
