/*
 * Copyright (c) 2026 João Vitor Coelho
 * Licensed under the Business Source License 1.1 (BSL 1.1).
 * See LICENSE file in the project root for details.
 */

/* LD_PRELOAD exec hooks for bionic programs; see brexec_rewrite.c. */

#define _GNU_SOURCE
#include <dlfcn.h>
#include <errno.h>
#include <spawn.h>
#include <stdlib.h>
#include <string.h>
#include <unistd.h>

int brcode_exec_rewrite(const char *path, char *const argv[], const char **npath, char ***nargv);
char *brcode_which(const char *name);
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
