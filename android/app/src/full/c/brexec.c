/*
 * Copyright (c) 2026 João Vitor Coelho
 * Licensed under the Business Source License 1.1 (BSL 1.1).
 * See LICENSE file in the project root for details.
 */

/*
 * brexec: a minimal program loader for the BRcode full flavor.
 *
 * Android allows execve() only for files in the APK's nativeLibraryDir. A downloaded program lives in
 * app storage and cannot be exec'd there. brexec is shipped in nativeLibraryDir (so the kernel may
 * exec IT), and it starts the target program the way a loader does: mmap of an app-storage file is
 * permitted (that is what dlopen uses), so brexec maps the target's PT_LOAD segments and transfers
 * control. This is the same model as the system dynamic linker; brexec only adds the static-ELF case.
 *
 * Usage: brexec <program-path> [args...]
 *   The program sees argv = [program-path, args...], like /system/bin/linker64 <program> [args...].
 *
 * Supported: a native ELF for this build's architecture.
 *   - PT_INTERP == /system/bin/linker64  -> hand off to the system linker (dynamic bionic program).
 *   - PT_INTERP .../ld-musl-<arch>.so.1   -> hand off to BRcode's musl loader, the sibling of the
 *     brexec it was called as (filesDir/bin, linked to nativeLibraryDir/libld-musl.so).
 *   - no PT_INTERP (static ELF, ET_EXEC or static PIE ET_DYN) -> map and start here.
 *   - PT_INTERP .../ld-linux-<arch>.so.1 -> run the glibc runtime's loader (filesDir/glibc) mapped here.
 *   - any other PT_INTERP -> refused.
 * Usage: brexec --patch-so <file> patches a glibc loader or libc in place and prints "patched N sites".
 * On any error brexec prints "brexec: <what>" to stderr and exits 126.
 */

#include <elf.h>
#include <errno.h>
#include <fcntl.h>
#include <limits.h>
#include <signal.h>
#include <ucontext.h>
#include <stdint.h>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>
#include <sys/auxv.h>
#include <sys/mman.h>
#include <sys/stat.h>
#include <unistd.h>

#if defined(__aarch64__)
#define BREXEC_EM EM_AARCH64
#elif defined(__x86_64__)
#define BREXEC_EM EM_X86_64
#else
#error "brexec supports arm64 and x86_64 only"
#endif

#define BIONIC_LINKER "/system/bin/linker64"

static _Noreturn void die(const char *what) {
  if (errno) {
    fprintf(stderr, "brexec: %s: %s\n", what, strerror(errno));
  } else {
    fprintf(stderr, "brexec: %s\n", what);
  }
  _exit(126);
}

static long page_size;
#define PAGE_DOWN(x) ((x) & ~(page_size - 1))
#define PAGE_UP(x) (((x) + page_size - 1) & ~(page_size - 1))

static int prot_of(uint32_t p_flags) {
  int prot = 0;
  if (p_flags & PF_R) prot |= PROT_READ;
  if (p_flags & PF_W) prot |= PROT_WRITE;
  if (p_flags & PF_X) prot |= PROT_EXEC;
  return prot;
}

/* Hand a dynamic bionic program to the system linker, which the kernel may exec from /system/bin. */
static _Noreturn void run_via_linker(const char *path, char **child_argv) {
  size_t n = 0;
  while (child_argv[n]) n++;
  /* [linker64, program, arg1, arg2, ...]; child_argv[0] is the program's own argv[0], dropped here. */
  char **argv = calloc(n + 2, sizeof(char *));
  if (!argv) die("out of memory");
  argv[0] = (char *)BIONIC_LINKER;
  argv[1] = (char *)path;
  for (size_t i = 1; i < n; i++) argv[i + 1] = child_argv[i];
  argv[n + 1] = NULL;
  execv(BIONIC_LINKER, argv);
  die("exec /system/bin/linker64");
}

/*
 * The musl loader sits next to brexec in filesDir/bin. Only the directory is resolved: musl finds
 * filesDir/etc from the loader's own path, so it must not resolve into nativeLibraryDir.
 */
static _Noreturn void run_via_musl(const char *interp, const char *path, char **child_argv) {
  const char *self = (const char *)getauxval(AT_EXECFN);
  const char *slash = self ? strrchr(self, '/') : NULL;
  const char *name = strrchr(interp, '/') + 1;
  char *dir = slash ? strndup(self, (size_t)(slash - self) + 1) : strdup(".");
  char *real = dir ? realpath(dir, NULL) : NULL;
  if (!real) die("find the musl loader directory");
  char *loader = malloc(strlen(real) + strlen(name) + 2);
  if (!loader) die("out of memory");
  sprintf(loader, "%s/%s", real, name);
  /* The app's LD_LIBRARY_PATH lists nativeLibraryDir (bionic libraries); musl would search it first. */
  unsetenv("LD_LIBRARY_PATH");
  size_t n = 0;
  while (child_argv[n]) n++;
  char **argv = calloc(n + 2, sizeof(char *));
  if (!argv) die("out of memory");
  argv[0] = loader;
  argv[1] = (char *)path;
  for (size_t i = 1; i < n; i++) argv[i + 1] = child_argv[i];
  argv[n + 1] = NULL;
  execv(loader, argv);
  die("exec the musl loader");
}

size_t brcode_patch_segment(uint32_t *code, size_t words, uintptr_t image_lo, uintptr_t image_hi,
                            const char *files, size_t *openat_sites);

static size_t patched_openat, found_openat;

/* Map every PT_LOAD of a static ELF at base+vaddr; return the chosen load bias. */
static uintptr_t map_segments(int fd, const Elf64_Ehdr *eh, const Elf64_Phdr *ph) {
  uintptr_t bias = 0;
  if (eh->e_type == ET_DYN) {
    uintptr_t lo = UINTPTR_MAX, hi = 0;
    for (int i = 0; i < eh->e_phnum; i++) {
      if (ph[i].p_type != PT_LOAD) continue;
      if (ph[i].p_vaddr < lo) lo = ph[i].p_vaddr;
      if (ph[i].p_vaddr + ph[i].p_memsz > hi) hi = ph[i].p_vaddr + ph[i].p_memsz;
    }
    if (lo == UINTPTR_MAX) die("no PT_LOAD");
    size_t span = PAGE_UP(hi) - PAGE_DOWN(lo);
    void *region = mmap(NULL, span, PROT_NONE, MAP_PRIVATE | MAP_ANONYMOUS, -1, 0);
    if (region == MAP_FAILED) die("reserve address space");
    bias = (uintptr_t)region - PAGE_DOWN(lo);
  }
  uintptr_t image_lo = UINTPTR_MAX, image_hi = 0;
  for (int i = 0; i < eh->e_phnum; i++) {
    if (ph[i].p_type != PT_LOAD) continue;
    if (PAGE_DOWN(bias + ph[i].p_vaddr) < image_lo) image_lo = PAGE_DOWN(bias + ph[i].p_vaddr);
    if (PAGE_UP(bias + ph[i].p_vaddr + ph[i].p_memsz) > image_hi) image_hi = PAGE_UP(bias + ph[i].p_vaddr + ph[i].p_memsz);
  }
  for (int i = 0; i < eh->e_phnum; i++) {
    if (ph[i].p_type != PT_LOAD) continue;
    uintptr_t start = PAGE_DOWN(bias + ph[i].p_vaddr);
    uintptr_t file_end = bias + ph[i].p_vaddr + ph[i].p_filesz;
    uintptr_t mem_end = bias + ph[i].p_vaddr + ph[i].p_memsz;
    off_t off = PAGE_DOWN(ph[i].p_offset);
    int prot = prot_of(ph[i].p_flags);
    /* File-backed pages up to filesz. Map writable first so the bss tail can be zeroed, then restore. */
    if (file_end > start) {
      void *got = mmap((void *)start, PAGE_UP(file_end) - start, prot | PROT_WRITE,
                       MAP_PRIVATE | MAP_FIXED, fd, off);
      if (got == MAP_FAILED) die("map segment");
      if (mem_end > file_end) {
        memset((void *)file_end, 0, PAGE_UP(file_end) - file_end);
      }
#if defined(__aarch64__)
      if (prot & PROT_EXEC) {
        uintptr_t code = (bias + ph[i].p_vaddr + 3) & ~(uintptr_t)3;
        patched_openat += brcode_patch_segment((uint32_t *)code, (file_end - code) / 4, image_lo, image_hi,
                                               getenv("BRCODE_FILES"), &found_openat);
      }
#endif
      if (!(prot & PROT_WRITE)) {
        if (mprotect((void *)start, PAGE_UP(file_end) - start, prot) != 0) die("protect segment");
      }
    }
    /* Anonymous pages for the part of memsz beyond the file image. */
    if (mem_end > PAGE_UP(file_end)) {
      uintptr_t abss = PAGE_UP(file_end);
      void *got = mmap((void *)abss, PAGE_UP(mem_end) - abss, prot,
                       MAP_PRIVATE | MAP_FIXED | MAP_ANONYMOUS, -1, 0);
      if (got == MAP_FAILED) die("map bss");
    }
  }
  return bias;
}

/* Build the initial process stack (argc, argv, envp, auxv) a System V ELF entry point expects. */
static void *build_stack(const Elf64_Ehdr *eh, uintptr_t bias, uintptr_t phdr_addr, const char *path,
                         char **argv, char **envp) {
  size_t argc = 0;
  while (argv[argc]) argc++;
  size_t envc = 0;
  while (envp[envc]) envc++;

  size_t stack_size = 8 * 1024 * 1024;
  char *base = mmap(NULL, stack_size, PROT_READ | PROT_WRITE,
                    MAP_PRIVATE | MAP_ANONYMOUS, -1, 0);
  if (base == MAP_FAILED) die("map stack");
  char *top = base + stack_size;

  /* Copy strings (argv, envp, execfn) and 16 random bytes for AT_RANDOM to the top of the stack. */
  char *sp = top;
  char **argp = calloc(argc, sizeof(char *));
  char **envpp = calloc(envc, sizeof(char *));
  if (!argp || !envpp) die("out of memory");
  for (size_t i = 0; i < envc; i++) {
    size_t len = strlen(envp[i]) + 1;
    sp -= len;
    memcpy(sp, envp[i], len);
    envpp[i] = sp;
  }
  for (size_t i = 0; i < argc; i++) {
    size_t len = strlen(argv[i]) + 1;
    sp -= len;
    memcpy(sp, argv[i], len);
    argp[i] = sp;
  }
  size_t execfn_len = strlen(path) + 1;
  sp -= execfn_len;
  memcpy(sp, path, execfn_len);
  char *execfn = sp;
  sp -= 16;
  char *random_bytes = sp;
  for (int i = 0; i < 16; i++) random_bytes[i] = (char)(rand() & 0xff);

  /* auxv entries we provide. Order is free; it ends with AT_NULL. */
  Elf64_auxv_t aux[] = {
      {AT_PHDR, {phdr_addr}},
      {AT_PHENT, {sizeof(Elf64_Phdr)}},
      {AT_PHNUM, {eh->e_phnum}},
      {AT_PAGESZ, {(uint64_t)page_size}},
      {AT_BASE, {0}},
      {AT_FLAGS, {0}},
      {AT_ENTRY, {bias + eh->e_entry}},
      {AT_UID, {getuid()}},
      {AT_EUID, {geteuid()}},
      {AT_GID, {getgid()}},
      {AT_EGID, {getegid()}},
      {AT_SECURE, {0}},
      {AT_CLKTCK, {(uint64_t)sysconf(_SC_CLK_TCK)}},
      {AT_HWCAP, {getauxval(AT_HWCAP)}},
      {AT_HWCAP2, {getauxval(AT_HWCAP2)}},
      {AT_RANDOM, {(uint64_t)(uintptr_t)random_bytes}},
      {AT_EXECFN, {(uint64_t)(uintptr_t)execfn}},
      {AT_NULL, {0}},
  };
  size_t aux_n = sizeof(aux) / sizeof(aux[0]);

  /* Reserve the pointer block (argc, argv+NULL, envp+NULL, auxv) and align sp so argc lands 16-aligned. */
  size_t words = 1 + (argc + 1) + (envc + 1) + aux_n * 2;
  uintptr_t block = (uintptr_t)sp - words * sizeof(uint64_t);
  block &= ~(uintptr_t)0xf;
  uint64_t *out = (uint64_t *)block;
  size_t k = 0;
  out[k++] = argc;
  for (size_t i = 0; i < argc; i++) out[k++] = (uint64_t)(uintptr_t)argp[i];
  out[k++] = 0;
  for (size_t i = 0; i < envc; i++) out[k++] = (uint64_t)(uintptr_t)envpp[i];
  out[k++] = 0;
  memcpy(&out[k], aux, sizeof(aux));
  return out;
}

/* What execve resets: bionic's handlers and alternate signal stack must not reach the program. */
static void reset_signals_like_exec(void) {
  stack_t off = {.ss_flags = SS_DISABLE};
  sigaltstack(&off, NULL);
  for (int sig = 1; sig < NSIG; sig++) {
    struct sigaction old;
    if (sigaction(sig, NULL, &old) == 0 && old.sa_handler != SIG_IGN && old.sa_handler != SIG_DFL) {
      struct sigaction dfl = {.sa_handler = SIG_DFL};
      sigaction(sig, &dfl, NULL);
    }
  }
}

/*
 * Android's app seccomp filter kills a process on syscalls bionic never makes. As in BRcode's musl
 * (build-musl.sh), such a call fails with ENOSYS instead. No libc calls: the program owns TLS now.
 */
static void enosys_on_seccomp(int sig, siginfo_t *si, void *ctx) {
  (void)sig;
  if (si->si_code != SYS_SECCOMP) return;
#if defined(__aarch64__)
  ((ucontext_t *)ctx)->uc_mcontext.regs[0] = (uint64_t)-ENOSYS;
#elif defined(__x86_64__)
  ((ucontext_t *)ctx)->uc_mcontext.gregs[REG_RAX] = -ENOSYS;
#endif
}

static _Noreturn void jump_to(uintptr_t entry, void *sp) {
#if defined(__aarch64__)
  __asm__ volatile(
      "mov sp, %0\n"
      "mov x0, #0\n"
      "br %1\n"
      :
      : "r"(sp), "r"(entry)
      : "x0", "memory");
#elif defined(__x86_64__)
  __asm__ volatile(
      "movq %0, %%rsp\n"
      "xorq %%rdx, %%rdx\n"
      "jmp *%1\n"
      :
      : "r"(sp), "r"(entry)
      : "rdx", "memory");
#endif
  __builtin_unreachable();
}

int brcode_patch_so(const char *path, size_t *total);
char **brcode_glibc_env(char **envp, int tunables);
char **brcode_glibc_argv(const char *loader, const char *libdir, const char *hook, const char *program,
                         char **child_argv);

/* Open an ELF for this build's architecture and read its headers; the caller frees *ph_out. */
static int open_elf(const char *path, Elf64_Ehdr *eh, Elf64_Phdr **ph_out) {
  int fd = open(path, O_RDONLY | O_CLOEXEC);
  if (fd < 0) die("open program");

  memset(eh, 0, sizeof(*eh));
  ssize_t got = pread(fd, eh, sizeof(*eh), 0);
  if (got < 0) die("read ELF header");
  if ((size_t)got < SELFMAG || memcmp(eh->e_ident, ELFMAG, SELFMAG) != 0) {
    if (got >= 2 && eh->e_ident[0] == '#' && eh->e_ident[1] == '!') {
      errno = 0;
      die("scripts are run by their interpreter, not brexec");
    }
    errno = 0;
    die("not an ELF program");
  }
  if ((size_t)got < sizeof(*eh)) die("truncated ELF header");
  if (eh->e_ident[EI_CLASS] != ELFCLASS64 || eh->e_machine != BREXEC_EM) {
    errno = 0;
    die("wrong ELF class or machine");
  }

  size_t ph_bytes = (size_t)eh->e_phnum * eh->e_phentsize;
  Elf64_Phdr *ph = malloc(ph_bytes);
  if (!ph) die("out of memory");
  if (pread(fd, ph, ph_bytes, eh->e_phoff) != (ssize_t)ph_bytes) die("read program headers");
  *ph_out = ph;
  return fd;
}

/* Map and start an ELF that needs no interpreter. path is its file and its AT_EXECFN. */
static _Noreturn void run_mapped(int fd, const Elf64_Ehdr *eh, const Elf64_Phdr *ph, const char *path,
                                 char **child_argv, char **envp) {
  uintptr_t bias = map_segments(fd, eh, ph);

  /* AT_PHDR: where the program headers sit in the loaded image. Prefer a PT_PHDR; else derive it. */
  uintptr_t phdr_addr = 0;
  for (int i = 0; i < eh->e_phnum; i++) {
    if (ph[i].p_type == PT_PHDR) {
      phdr_addr = bias + ph[i].p_vaddr;
    }
  }
  if (!phdr_addr) {
    for (int i = 0; i < eh->e_phnum; i++) {
      if (ph[i].p_type == PT_LOAD && ph[i].p_offset == 0) {
        phdr_addr = bias + ph[i].p_vaddr + eh->e_phoff;
        break;
      }
    }
  }

  if (getenv("BREXEC_DEBUG")) {
    fprintf(stderr, "brexec: patched %zu of %zu openat sites\n", patched_openat, found_openat);
  }
  const char *base = strrchr(path, '/') ? strrchr(path, '/') + 1 : path;
  /* A glibc loader would load our bionic preload (NEEDED libdl.so) and search the app's bionic lib dir. */
  if (strncmp(base, "ld-linux-", 9) == 0 && !(envp = brcode_glibc_env(envp, 0))) die("out of memory");
  void *sp = build_stack(eh, bias, phdr_addr, path, child_argv, envp);
  close(fd);
  reset_signals_like_exec();
  struct sigaction sys = {.sa_sigaction = enosys_on_seccomp, .sa_flags = SA_SIGINFO | SA_RESTART};
  sigaction(SIGSYS, &sys, NULL);
  jump_to(bias + eh->e_entry, sp);
}

/*
 * A glibc program runs under the glibc runtime's own loader (filesDir/glibc, installed by the app),
 * mapped here like a static program so its syscall sites are patched and the SIGSYS handler is set.
 */
static _Noreturn void run_via_glibc(const char *interp, const char *path, char **child_argv, char **envp) {
  const char *files = getenv("BRCODE_FILES");
  size_t room = (files ? strlen(files) : 0) + strlen(interp) + 64;
  char *version = malloc(room), *libdir = malloc(room), *loader = malloc(room);
  if (!version || !libdir || !loader) die("out of memory");
  snprintf(version, room, "%s/glibc/VERSION", files ? files : "");
  if (!files || access(version, F_OK) != 0) {
    errno = 0;
    fprintf(stderr, "brexec: %s programs need the glibc runtime (BRCODE_GLIBC_MISSING)\n", interp);
    _exit(126);
  }
  snprintf(libdir, room, "%s/glibc/lib", files);
  snprintf(loader, room, "%s/%s", libdir, strrchr(interp, '/') + 1);

  /* The exec hook sits next to brexec; without it the program still runs, its children just miss the hook. */
  char self[PATH_MAX], *hook = NULL;
  char *real = realpath("/proc/self/exe", self);
  char *slash = real ? strrchr(self, '/') : NULL;
  if (slash && (size_t)(slash - self) + sizeof("/libbrexec-glibc.so") < sizeof(self)) {
    strcpy(slash, "/libbrexec-glibc.so");
    if (access(self, F_OK) == 0) hook = self;
  }

  char **argv = brcode_glibc_argv(loader, libdir, hook, path, child_argv);
  char **env = brcode_glibc_env(envp, 1);
  if (!argv || !env) die("out of memory");
  Elf64_Ehdr eh;
  Elf64_Phdr *ph;
  int fd = open_elf(loader, &eh, &ph);
  run_mapped(fd, &eh, ph, loader, argv, env);
}

int main(int argc, char **argv, char **envp) {
  (void)argc;
  page_size = sysconf(_SC_PAGESIZE);
  if (argv[1] && strcmp(argv[1], "--patch-so") == 0) {
    size_t total;
    if (!argv[2] || argv[3]) {
      fprintf(stderr, "usage: brexec --patch-so <file>\n");
      return 1;
    }
    if (brcode_patch_so(argv[2], &total) != 0) return 1;
    printf("patched %zu sites\n", total);
    return 0;
  }
  if (!argv[1]) die("usage: brexec <program> [args...]");
  const char *path = argv[1];
  /* The program's argv is [path, args...]: argv[1] is both the file to load and the program's argv[0]. */
  char **child_argv = &argv[1];

  Elf64_Ehdr eh;
  Elf64_Phdr *ph;
  int fd = open_elf(path, &eh, &ph);

  for (int i = 0; i < eh.e_phnum; i++) {
    if (ph[i].p_type != PT_INTERP) continue;
    char interp[256];
    size_t len = ph[i].p_filesz < sizeof(interp) ? ph[i].p_filesz : sizeof(interp) - 1;
    if (pread(fd, interp, len, ph[i].p_offset) != (ssize_t)len) die("read interpreter");
    interp[len] = 0;
    if (len && interp[len - 1] == 0) len--;
    if (strcmp(interp, BIONIC_LINKER) == 0) {
      close(fd);
      run_via_linker(path, child_argv);
    }
    if (strstr(interp, "/ld-musl-")) {
      close(fd);
      run_via_musl(interp, path, child_argv);
    }
    if (strstr(interp, "/ld-linux-")) {
      close(fd);
      run_via_glibc(interp, path, child_argv, envp);
    }
    errno = 0;
    fprintf(stderr, "brexec: %s programs are not supported\n", interp);
    _exit(126);
  }

  run_mapped(fd, &eh, ph, path, child_argv, envp);
}
