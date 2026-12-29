/*
 * Copyright (c) 2026 João Vitor Coelho
 * Licensed under the Business Source License 1.1 (BSL 1.1).
 * See LICENSE file in the project root for details.
 */

/*
 * Host check for brcode_exec_rewrite, run by scripts/build-brexec.sh before the Android build.
 * Models the app: <app>/files is filesDir; files/bin/brexec and files/bin/node are links to files in
 * another directory, as they link into nativeLibraryDir on the device. Exits non-zero on a wrong answer.
 */

#include <stdint.h>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>
#include <sys/mman.h>
#include <sys/stat.h>
#include <unistd.h>

int brcode_exec_rewrite(const char *path, char *const argv[], const char **npath, char ***nargv);
size_t brcode_scan_syscalls(uint32_t *code, size_t words, size_t **sites, size_t *count);
uint32_t brcode_branch(const uint32_t *from, const uint32_t *to, uint32_t op);
void brcode_emit_stub(uint32_t *stub, const uint32_t *site, const uint32_t *common);
const char *brcode_map_path(const char *path, char *buf, size_t size);
char *const *brcode_exec_env(char *const envp[]);
const char *brcode_vproc_path(const char *path, char *buf, size_t size);
size_t brcode_vproc_stat(char *buf, size_t size, int ncpu, double up, long long now);
size_t brcode_vproc_uptime(char *buf, size_t size, int ncpu, double up);
size_t brcode_vproc_loadavg(char *buf, size_t size, const unsigned long loads[3], int pid);
size_t brcode_vproc_version(char *buf, size_t size, const char *release, const char *version);

int brcode_patch_so(const char *path, size_t *total);
char **brcode_glibc_env(char **envp, int tunables);
char **brcode_glibc_argv(const char *loader, const char *libdir, const char *hook, const char *program,
                         char **child_argv);

static int fails;

/* The glibc route: argv and env for the loader, and --patch-so on a tiny ELF, twice. */
static void check_glibc_route(const char *dir) {
  char *child[] = {"prog-argv0", "a1", "a2", 0};
  char **a = brcode_glibc_argv("/g/ld", "/g/lib", "/b/hook.so", "/p/prog", child);
  const char *want_hook[] = {"/g/ld", "--library-path", "/g/lib", "--preload", "/b/hook.so", "/p/prog", "a1", "a2", 0};
  const char *want_bare[] = {"/g/ld", "--library-path", "/g/lib", "/p/prog", "a1", "a2", 0};
  for (int pass = 0; pass < 2; pass++) {
    const char **want = pass ? want_bare : want_hook;
    if (pass) a = brcode_glibc_argv("/g/ld", "/g/lib", 0, "/p/prog", child);
    size_t i = 0;
    while (want[i] && a && a[i] && strcmp(want[i], a[i]) == 0) i++;
    if (!a || want[i] || a[i]) {
      fprintf(stderr, "FAIL glibc argv (hook %d) differs at %zu\n", !pass, i);
      fails++;
    }
  }
  char *env[] = {"A=1", "LD_PRELOAD=x", "LD_LIBRARY_PATH=y", "B=2", 0};
  char **e = brcode_glibc_env(env, 1);
  if (!e || strcmp(e[0], "A=1") || strcmp(e[1], "B=2") || strcmp(e[2], "GLIBC_TUNABLES=glibc.pthread.rseq=0") || e[3]) {
    fprintf(stderr, "FAIL glibc env\n");
    fails++;
  }
  char *env2[] = {"GLIBC_TUNABLES=glibc.malloc.check=1", 0};
  e = brcode_glibc_env(env2, 1);
  if (!e || strcmp(e[0], "GLIBC_TUNABLES=glibc.malloc.check=1:glibc.pthread.rseq=0") || e[1]) {
    fprintf(stderr, "FAIL glibc env keeps the caller's GLIBC_TUNABLES\n");
    fails++;
  }
  e = brcode_glibc_env(env, 0);
  if (!e || strcmp(e[1], "B=2") || e[2]) {
    fprintf(stderr, "FAIL glibc env without tunables\n");
    fails++;
  }

  /* One PT_LOAD with PF_X at offset 0x40+0x38: movz w8,#99 / svc #0 (set_robust_list) must become movn x0,#37. */
  uint8_t img[0x100] = {0x7f, 'E', 'L', 'F', 2};
  uint16_t machine = 183, phentsize = 56, phnum = 1;
  uint64_t phoff = 0x40, offset = 0x80, filesz = 8;
  uint32_t type = 1, flags = 5, code[2] = {0x52800c68u, 0xd4000001u};
  memcpy(img + 18, &machine, 2);
  memcpy(img + 32, &phoff, 8);
  memcpy(img + 54, &phentsize, 2);
  memcpy(img + 56, &phnum, 2);
  memcpy(img + 0x40, &type, 4);
  memcpy(img + 0x44, &flags, 4);
  memcpy(img + 0x48, &offset, 8);
  memcpy(img + 0x60, &filesz, 8);
  memcpy(img + 0x80, code, 8);
  char path[900];
  snprintf(path, sizeof path, "%s/patch-so.elf", dir);
  FILE *f = fopen(path, "w");
  if (!f || fwrite(img, 1, sizeof img, f) != sizeof img) exit(2);
  fclose(f);
  size_t total = 99, want_total[2] = {1, 0};
  for (int run = 0; run < 2; run++) {
    uint32_t got[2] = {0, 0};
    f = brcode_patch_so(path, &total) == 0 ? fopen(path, "r") : NULL;
    if (f) {
      fseek(f, 0x80, SEEK_SET);
      if (fread(got, 4, 2, f) != 2) got[0] = 0;
      fclose(f);
    }
    if (!f || total != want_total[run] || got[0] != 0x52800c68u || got[1] != 0x928004a0u) {
      fprintf(stderr, "FAIL --patch-so run %d: %zu sites, words %08x %08x\n", run + 1, total, got[0], got[1]);
      fails++;
    }
  }
}

static void put(const char *dir, const char *name, const char *text) {
  char path[900];
  snprintf(path, sizeof(path), "%s/%s", dir, name);
  FILE *f = fopen(path, "w");
  if (!f) {
    perror(path);
    exit(2);
  }
  fputs(text, f);
  fclose(f);
  chmod(path, 0755);
}

/* want is "npath | argv..." or NULL when the exec must be left alone. */
static void check(const char *dir, const char *name, const char *want) {
  char script[900];
  snprintf(script, sizeof(script), "%s/%s", dir, name);
  char *argv[] = {script, "a1", 0};
  const char *np;
  char **na;
  char got[4096] = "";
  if (brcode_exec_rewrite(script, argv, &np, &na)) {
    snprintf(got, sizeof(got), "%s |", np);
    for (char **a = na; *a; a++) {
      strncat(got, " ", sizeof(got) - strlen(got) - 1);
      strncat(got, *a, sizeof(got) - strlen(got) - 1);
    }
  }
  if (strcmp(got, want ? want : "") != 0) {
    fprintf(stderr, "FAIL %s\n  got:  %s\n  want: %s\n", name, got, want ? want : "(left alone)");
    fails++;
  }
}

int main(void) {
  char app_t[] = "/tmp/brapp-XXXXXX", lib_t[] = "/tmp/brlib-XXXXXX";
  char app[512], lib[512], files[600], bin[700], w[4096], link[900], target[900];
  if (!mkdtemp(app_t) || !mkdtemp(lib_t) || !realpath(app_t, app) || !realpath(lib_t, lib)) return 2;
  snprintf(files, sizeof(files), "%s/files", app);
  snprintf(bin, sizeof(bin), "%s/bin", files);
  mkdir(files, 0700);
  mkdir(bin, 0700);
  const char *linked[] = {"brexec", "node", "brtool"};
  for (int i = 0; i < 3; i++) {
    put(lib, linked[i], "\177ELF-lib");
    snprintf(target, sizeof(target), "%s/%s", lib, linked[i]);
    snprintf(link, sizeof(link), "%s/%s", bin, linked[i]);
    if (symlink(target, link) != 0) return 2;
  }
  put(files, "env-node", "#!/usr/bin/env node\nconsole.log(1)\n");
  put(files, "env-s", "#!/usr/bin/env -S node --flag\n");
  put(files, "sh", "#!/bin/sh\necho\n");
  put(files, "sh-arg", "#!/bin/sh -e\n");
  put(files, "gone-py", "#!/opt/nowhere/python3\n");
  put(files, "gone-node", "#!/opt/nowhere/node\n");
  put(files, "tool", "\177ELF-app");
  put(files, "venv-py", "\177ELF-venv");
  put(files, "venv-script", "#!venv-py\n");
  put(files, "plain", "echo hi\n");
  put(lib, "outside.sh", "#!/bin/sh\n");
  setenv("BRCODE_FILES", files, 1);
  setenv("LD_PRELOAD", "/lib/libbrexec-preload.so", 1);
  setenv("PATH", bin, 1);

  snprintf(w, sizeof(w), "%s/node | %s/node %s/env-node a1", bin, bin, files);
  check(files, "env-node", w);
  snprintf(w, sizeof(w), "%s/node | %s/node --flag %s/env-s a1", bin, bin, files);
  check(files, "env-s", w);
  snprintf(w, sizeof(w), "/bin/sh | /bin/sh %s/sh a1", files);
  check(files, "sh", w);
  snprintf(w, sizeof(w), "/bin/sh | /bin/sh -e %s/sh-arg a1", files);
  check(files, "sh-arg", w);
  check(files, "gone-py", 0); /* no python3 on PATH: the kernel reports the missing interpreter */
  snprintf(w, sizeof(w), "%s/node | %s/node %s/gone-node a1", bin, bin, files);
  check(files, "gone-node", w);
  snprintf(w, sizeof(w), "%s/brexec | %s/brexec %s/tool a1", bin, bin, files);
  check(files, "tool", w);
  check(lib, "outside.sh", 0); /* outside app storage, interpreter present: Linux runs it as is */
  {
    char *argv[] = {"brtool", "a1", 0};
    const char *np;
    char **na;
    snprintf(w, sizeof(w), "%s/brtool", bin);
    if (!brcode_exec_rewrite("/usr/local/bin/brtool", argv, &np, &na) || strcmp(np, w) != 0 || na != argv) {
      fprintf(stderr, "FAIL /usr/local/bin/brtool is not found on PATH\n");
      fails++;
    }
  }
  if (chdir(files) != 0) return 2;
  snprintf(w, sizeof(w), "%s/brexec | %s/brexec venv-py %s/venv-script a1", bin, bin, files);
  check(files, "venv-script", w);
  snprintf(w, sizeof(w), "/system/bin/sh | /system/bin/sh %s/plain a1", files);
  check(files, "plain", w);
  {
    /* agy's thread start: movz w8,#99 (set_robust_list) .. svc #0 runs with SIGSYS blocked. */
    uint32_t code[] = {0x52800c68, 0x52800309, 0x91038260, 0x2a0903e1, 0xd4000001, /* patched */
                       0xd2800ba8, 0xd4000001,                                     /* exit(93): kept */
                       0x52800c68, 0xaa0003e8, 0xd4000001,                         /* x8 overwritten: kept */
                       0x52800708, 0xd4000001,                                     /* movz w8,#56 openat: listed */
                       0xd2800708, 0xd4000001,                                     /* movz x8,#56 openat: listed */
                       0xaa0103e8, 0xd4000001,                                     /* mov x8,x1: kept */
                       0xf9400028, 0xd4000001,                                     /* ldr x8,[x1]: kept */
                       0xd4000001};                                                /* no writer: kept */
    size_t *sites, count;
    size_t n = brcode_scan_syscalls(code, sizeof(code) / sizeof(code[0]), &sites, &count);
    if (n != 1 || code[4] != 0x928004a0 || code[6] != 0xd4000001 || code[9] != 0xd4000001 || code[11] != 0xd4000001 ||
        count != 2 || sites[0] != 11 || sites[1] != 13 || code[15] != 0xd4000001 || code[17] != 0xd4000001 ||
        code[18] != 0xd4000001) {
      fprintf(stderr, "FAIL syscall scan: %zu patched, %zu openat sites\n", n, count);
      fails++;
    }
    free(sites);
    uint32_t mem[16] = {0}, *common = mem + 8, *site = mem + 2, *stub = mem + 4;
    brcode_emit_stub(stub, site, common);
    if (stub[0] != 0xa9bf07fe || stub[1] != (0x94000000u | ((uint32_t)(common - (stub + 1)) & 0x3ffffff)) || stub[2] != 0xd4000001 ||
        stub[3] != 0xa8c107fe || stub[4] != (0x14000000u | ((uint32_t)(site + 1 - (stub + 4)) & 0x3ffffff))) {
      fprintf(stderr, "FAIL stub encoding\n");
      fails++;
    }
    if (brcode_branch(mem, mem + (1u << 25), 0x14000000u) != 0 || brcode_branch(mem, mem - (1u << 25), 0x14000000u) == 0 ||
        brcode_branch(mem, mem - (1u << 25) - 1, 0x14000000u) != 0) {
      fprintf(stderr, "FAIL branch range\n");
      fails++;
    }
  }
#ifdef BRCODE_BLOB_TEST
  {
    /* The shared routine, run for real (Linux arm64 only): only the exact path is swapped. */
    extern const char brcode_tramp_start[], brcode_tramp_end[], brcode_tramp_repl[];
    size_t len = (size_t)(brcode_tramp_end - brcode_tramp_start);
    char *mem = mmap(NULL, 4096, PROT_READ | PROT_WRITE | PROT_EXEC, MAP_PRIVATE | MAP_ANONYMOUS, -1, 0);
    const char *repl = "/data/files/etc/resolv.conf";
    if (mem == MAP_FAILED) return 2;
    memcpy(mem, brcode_tramp_start, len);
    memcpy(mem + (brcode_tramp_repl - brcode_tramp_start), &repl, sizeof(repl));
    __builtin___clear_cache(mem, mem + len);
    const char *cases[][2] = {{"/etc/resolv.conf", "R"}, {"/etc/resolv.conf2", 0}, {"/etc/resolv.con", 0}, {"/etc/hosts", 0},
                              {"", 0}, {"etc/resolv.conf", 0}, {0, 0}};
    for (size_t i = 0; i < sizeof(cases) / sizeof(cases[0]); i++) {
      register const char *x1 __asm__("x1") = cases[i][0];
      __asm__ volatile("blr %1" : "+r"(x1) : "r"(mem) : "x30", "cc", "memory");
      const char *want = cases[i][1] ? repl : cases[i][0];
      if (x1 != want) {
        fprintf(stderr, "FAIL resolv compare case %zu\n", i);
        fails++;
      }
    }
  }
#endif
  {
    char buf[900], want[900];
    const char *cases[][2] = {{"/usr/include/stdio.h", "/alpine/usr/include/stdio.h"}, {"/etc", "/alpine/etc"},
                              {"/bin/sh", 0}, {"/usrx/a", 0}, {"rel/usr", 0}, {"/system/lib", 0}};
    for (size_t i = 0; i < sizeof(cases) / sizeof(cases[0]); i++) {
      const char *got = brcode_map_path(cases[i][0], buf, sizeof buf);
      snprintf(want, sizeof want, "%s%s", files, cases[i][1] ? cases[i][1] : "");
      if (cases[i][1] ? strcmp(got, want) != 0 : got != cases[i][0]) {
        fprintf(stderr, "FAIL map %s -> %s\n", cases[i][0], got);
        fails++;
      }
    }
    char alpine_bin[900];
    snprintf(alpine_bin, sizeof alpine_bin, "%s/alpine/usr/bin", files);
    snprintf(w, sizeof w, "%s/alpine", files);
    mkdir(w, 0700);
    snprintf(w, sizeof w, "%s/alpine/usr", files);
    mkdir(w, 0700);
    mkdir(alpine_bin, 0700);
    put(alpine_bin, "tool", "\177ELF-alpine");
    char *argv[] = {"tool", "a1", 0};
    const char *np;
    char **na;
    snprintf(w, sizeof w, "%s/brexec", bin);
    if (!brcode_exec_rewrite("/usr/bin/tool", argv, &np, &na) || strcmp(np, w) != 0 || !strstr(na[1], "/alpine/usr/bin/tool")) {
      fprintf(stderr, "FAIL /usr/bin/tool does not run from the Alpine layout\n");
      fails++;
    }
  }
  {
    const char *preload = "LD_PRELOAD=/lib/libbrexec-preload.so";
    char filesvar[700];
    snprintf(filesvar, sizeof filesvar, "BRCODE_FILES=%s", files);
    char *empty[] = {0};
    char *full[] = {"A=1", (char *)preload, filesvar, 0};
    char *foreign[] = {"LD_PRELOAD=/x.so", "A=1", 0};
    char *const *got = brcode_exec_env(empty);
    if (!got[0] || !got[1] || got[2] || strcmp(got[0], filesvar) != 0 || strcmp(got[1], preload) != 0) {
      fprintf(stderr, "FAIL empty env does not get BRCODE_FILES and LD_PRELOAD\n");
      fails++;
    }
    if (brcode_exec_env(NULL)[0] == 0) {
      fprintf(stderr, "FAIL NULL env is not treated as empty\n");
      fails++;
    }
    if (brcode_exec_env(full) != full) {
      fprintf(stderr, "FAIL complete env was copied\n");
      fails++;
    }
    got = brcode_exec_env(foreign);
    int seen = 0, dup = 0;
    for (size_t i = 0; got[i]; i++) {
      if (strncmp(got[i], "LD_PRELOAD=", 11) == 0) {
        seen++;
        dup += strcmp(got[i], "LD_PRELOAD=/lib/libbrexec-preload.so:/x.so") != 0;
      }
    }
    if (seen != 1 || dup) {
      fprintf(stderr, "FAIL foreign LD_PRELOAD is not appended after ours\n");
      fails++;
    }
  }
  {
    char out[1024];
    const unsigned long loads[3] = {65536, 32768, 0};
    const char *want_stat = "cpu  0 0 0 20100 0 0 0 0 0 0\ncpu0 0 0 0 10050 0 0 0 0 0 0\ncpu1 0 0 0 10050 0 0 0 0 0 0\n"
                            "intr 0\nctxt 0\nbtime 900\nprocesses 0\nprocs_running 1\nprocs_blocked 0\n";
    size_t n = brcode_vproc_stat(out, sizeof out, 2, 100.5, 1000);
    if (n != strlen(want_stat) || strcmp(out, want_stat) != 0) {
      fprintf(stderr, "FAIL /proc/stat:\n%s", out);
      fails++;
    }
    n = brcode_vproc_stat(out, 20, 2, 100.5, 1000);
    if (n != 19 || strlen(out) != 19) {
      fprintf(stderr, "FAIL /proc/stat is not cut at the buffer size\n");
      fails++;
    }
    n = brcode_vproc_uptime(out, sizeof out, 2, 100.5);
    if (n != 14 || strcmp(out, "100.50 201.00\n") != 0) {
      fprintf(stderr, "FAIL /proc/uptime: %s", out);
      fails++;
    }
    n = brcode_vproc_loadavg(out, sizeof out, loads, 42);
    if (n != 22 || strcmp(out, "1.00 0.50 0.00 1/1 42\n") != 0) {
      fprintf(stderr, "FAIL /proc/loadavg: %s", out);
      fails++;
    }
    n = brcode_vproc_version(out, sizeof out, "5.10.0", "#1 SMP");
    if (n != strlen(out) || strcmp(out, "Linux version 5.10.0 (brcode) #1 SMP\n") != 0) {
      fprintf(stderr, "FAIL /proc/version: %s", out);
      fails++;
    }
    const char *same[] = {"/proc/meminfo", "/proc/self/stat", "/proc/stat2", "/proc/", "/etc/hosts", "proc/stat", "/", "stat"};
    for (size_t i = 0; i < sizeof(same) / sizeof(same[0]); i++) {
      if (brcode_vproc_path(same[i], out, sizeof out) != same[i]) {
        fprintf(stderr, "FAIL vproc changed %s\n", same[i]);
        fails++;
      }
    }
#ifdef __linux__
    const char *swapped[] = {"/proc/stat", "/proc/uptime", "/proc/loadavg", "/proc/version"};
    for (size_t i = 0; i < sizeof(swapped) / sizeof(swapped[0]); i++) {
      const char *got = brcode_vproc_path(swapped[i], out, sizeof out);
      snprintf(w, sizeof w, "%s/run/vproc/%s", files, swapped[i] + 6);
      FILE *f = got != swapped[i] ? fopen(got, "r") : NULL;
      char line[64] = "";
      if (strcmp(got, w) != 0 || !f || !fgets(line, sizeof line, f) || strlen(line) < 4) {
        fprintf(stderr, "FAIL vproc %s -> %s has no content\n", swapped[i], got);
        fails++;
      }
      if (f) fclose(f);
    }
    const char *extra = getenv("BRCODE_VPROC_NAME");
    if (extra) {
      const char *got = brcode_vproc_path(extra, out, sizeof out);
      FILE *f = got != extra ? fopen(got, "r") : NULL;
      char line[256] = "";
      if (!f || !fgets(line, sizeof line, f)) {
        fprintf(stderr, "FAIL vproc %s has no content\n", extra);
        fails++;
      }
      if (f) fclose(f);
      fputs(line, stdout);
    }
    char here[4096];
    if (getcwd(here, sizeof here) && chdir("/proc") == 0) {
      snprintf(w, sizeof w, "%s/run/vproc/stat", files);
      if (strcmp(brcode_vproc_path("stat", out, sizeof out), w) != 0) {
        fprintf(stderr, "FAIL vproc bare stat in /proc was not swapped\n");
        fails++;
      }
      if (chdir(here) != 0) fails++;
    }
    unsetenv("BRCODE_FILES");
    if (brcode_vproc_path(swapped[0], out, sizeof out) != swapped[0]) {
      fprintf(stderr, "FAIL vproc without BRCODE_FILES must return the original path\n");
      fails++;
    }
    setenv("BRCODE_FILES", files, 1);
#endif
  }
  check_glibc_route(files);
  if (fails) return 1;
  printf("brexec rewrite: all cases ok\n");
  return 0;
}
