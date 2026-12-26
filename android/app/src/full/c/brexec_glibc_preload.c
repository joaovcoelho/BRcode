/*
 * Copyright (c) 2026 João Vitor Coelho
 * Licensed under the Business Source License 1.1 (BSL 1.1).
 * See LICENSE file in the project root for details.
 */

/* --preload exec hooks for glibc programs (Debian glibc 2.36); same rewrite as brexec_preload.c, see brexec_rewrite.c. */

#define _GNU_SOURCE
#include <dlfcn.h>
#include <errno.h>
#include <fcntl.h>
#include <signal.h>
#include <spawn.h>
#include <stdlib.h>
#include <string.h>
#include <ucontext.h>
#include <unistd.h>

int brcode_exec_rewrite(const char *path, char *const argv[], const char **npath, char ***nargv);
char *brcode_which(const char *name);
void brcode_exec_env_init(void);
char *const *brcode_exec_env(char *const envp[]);

extern char **environ;

typedef int (*execve_fn)(const char *, char *const[], char *const[]);
typedef int (*execveat_fn)(int, const char *, char *const[], char *const[], int);
typedef int (*spawn_fn)(pid_t *, const char *, const posix_spawn_file_actions_t *, const posix_spawnattr_t *,
                        char *const[], char *const[]);

__attribute__((constructor)) static void brcode_keep_env(void) {
  brcode_exec_env_init();
}

__attribute__((visibility("default"))) int execve(const char *path, char *const argv[], char *const envp[]) {
  static execve_fn real;
  if (!real) real = (execve_fn)dlsym(RTLD_NEXT, "execve");
  const char *np;
  char **na;
  if (brcode_exec_rewrite(path, argv, &np, &na)) return real(np, na, brcode_exec_env(envp));
  return real(path, argv, brcode_exec_env(envp));
}

/* Only a path that does not depend on dirfd is rewritten. */
__attribute__((visibility("default"))) int execveat(int dirfd, const char *path, char *const argv[],
                                                    char *const envp[], int flags) {
  if (flags == 0 && (dirfd == AT_FDCWD || path[0] == '/')) return execve(path, argv, envp);
  static execveat_fn real;
  if (!real) real = (execveat_fn)dlsym(RTLD_NEXT, "execveat");
  return real(dirfd, path, argv, brcode_exec_env(envp), flags);
}

/* execvp's PATH search, through the execve hook. */
static int search_exec(const char *file, char *const argv[], char *const envp[]) {
  if (!*file) {
    errno = ENOENT;
    return -1;
  }
  if (strchr(file, '/')) return execve(file, argv, envp);
  const char *path = getenv("PATH");
  if (!path) path = "/usr/local/bin:/usr/bin:/bin";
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

__attribute__((visibility("default"))) int posix_spawn(pid_t *pid, const char *path,
                                                       const posix_spawn_file_actions_t *actions,
                                                       const posix_spawnattr_t *attr, char *const argv[],
                                                       char *const envp[]) {
  static spawn_fn real;
  if (!real) real = (spawn_fn)dlsym(RTLD_NEXT, "posix_spawn");
  const char *np;
  char **na;
  if (brcode_exec_rewrite(path, argv, &np, &na)) return real(pid, np, actions, attr, na, brcode_exec_env(envp));
  return real(pid, path, actions, attr, argv, brcode_exec_env(envp));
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

/*
 * Android's app seccomp filter traps syscalls bionic never makes (faccessat2, clone3, ...). brexec sets a
 * SIGSYS handler that turns them into ENOSYS, but a Go program installs its own SIGSYS handler, which
 * crashes instead (Antigravity's agy died on faccessat2 in exec.LookPath). Go with cgo installs handlers
 * through libc's sigaction, so this keeps the ENOSYS answer for seccomp traps and hands every other
 * SIGSYS to the program's handler.
 */
#ifndef SYS_SECCOMP
#define SYS_SECCOMP 1 /* si_code of a seccomp trap (linux/signal.h) */
#endif
typedef int (*sigaction_fn)(int, const struct sigaction *, struct sigaction *);
static struct sigaction program_sigsys; /* what the program asked for; SIG_DFL until it asks */

static void brcode_sigsys(int sig, siginfo_t *si, void *ctx) {
  if (si->si_code == SYS_SECCOMP) {
#if defined(__aarch64__)
    ((ucontext_t *)ctx)->uc_mcontext.regs[0] = (unsigned long long)-ENOSYS;
#elif defined(__x86_64__)
    ((ucontext_t *)ctx)->uc_mcontext.gregs[REG_RAX] = -ENOSYS;
#endif
    return;
  }
  if (program_sigsys.sa_flags & SA_SIGINFO) {
    program_sigsys.sa_sigaction(sig, si, ctx);
  } else if (program_sigsys.sa_handler != SIG_IGN && program_sigsys.sa_handler != SIG_DFL) {
    program_sigsys.sa_handler(sig);
  } else if (program_sigsys.sa_handler == SIG_DFL) {
    signal(SIGSYS, SIG_DFL);
    raise(SIGSYS);
  }
}

__attribute__((visibility("default"))) int sigaction(int sig, const struct sigaction *act, struct sigaction *old) {
  static sigaction_fn real;
  if (!real) real = (sigaction_fn)dlsym(RTLD_NEXT, "sigaction");
  if (sig != SIGSYS) return real(sig, act, old);
  if (old) *old = program_sigsys;
  if (!act) return 0;
  program_sigsys = *act;
  struct sigaction mine = *act;
  mine.sa_sigaction = brcode_sigsys;
  mine.sa_flags |= SA_SIGINFO;
  return real(sig, &mine, NULL);
}
