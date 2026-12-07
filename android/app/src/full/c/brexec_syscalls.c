/*
 * Copyright (c) 2026 João Vitor Coelho
 * Licensed under the Business Source License 1.1 (BSL 1.1).
 * See LICENSE file in the project root for details.
 */

/*
 * Android's app seccomp filter traps syscalls bionic never makes. A SIGSYS handler turns them into
 * ENOSYS, but libcs make some with every signal blocked (glibc thread start: set_robust_list, rseq,
 * clone3), and then the kernel kills the process. So brexec rewrites such call sites in a static
 * program's code to return -ENOSYS without entering the kernel.
 * ponytail: arm64 only, and only sites that load the number as a constant within 4 instructions.
 *
 * The same scan finds constant openat sites (musl reads /etc/resolv.conf through one). Android has no
 * /etc/resolv.conf, and a static program has its own libc, so BRcode's musl path mapping does not reach
 * it. brexec_trampoline.c points each such site at a stub that swaps that one path.
 */

#include <fcntl.h>
#include <stddef.h>
#include <stdint.h>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>
#include <sys/mman.h>
#include <sys/stat.h>
#include <unistd.h>

#define SVC_0 0xd4000001u
#define MOV_X0_MINUS_ENOSYS 0x928004a0u /* movn x0, #37 */
#define MOVZ_W8_MASK 0x7fe0001fu         /* movz w8|x8, #imm16 */
#define MOVZ_W8 0x52800008u
#define NR_OPENAT 56
#define BRCODE_B 0x14000000u
#define BRCODE_BL 0x94000000u

static const uint16_t trapped[] = {99, 293, 435, 439, 441, 449, 451, 452};

static int is_trapped(uint16_t nr) {
  for (size_t i = 0; i < sizeof(trapped) / sizeof(trapped[0]); i++) {
    if (trapped[i] == nr) return 1;
  }
  return 0;
}

/*
 * Patches trapped-syscall sites in place. Returns the indexes of constant openat sites (malloc'd, or
 * NULL when there are none) in *sites; *count is how many.
 */
size_t brcode_scan_syscalls(uint32_t *code, size_t words, size_t **sites, size_t *count) {
  size_t patched = 0, cap = 0;
  *sites = NULL;
  *count = 0;
  for (size_t i = 1; i < words; i++) {
    if (code[i] != SVC_0) continue;
    for (size_t back = 1; back <= 4 && back <= i; back++) {
      uint32_t insn = code[i - back];
      if ((insn & MOVZ_W8_MASK) == MOVZ_W8) {
        uint16_t nr = (uint16_t)(insn >> 5);
        if (is_trapped(nr)) {
          code[i] = MOV_X0_MINUS_ENOSYS;
          patched++;
        } else if (nr == NR_OPENAT) {
          if (*count == cap) {
            cap = cap ? cap * 2 : 64;
            size_t *grown = realloc(*sites, cap * sizeof(size_t));
            if (!grown) return patched;
            *sites = grown;
          }
          (*sites)[(*count)++] = i;
        }
        break;
      }
      if ((insn & 0x1f) == 8) break; /* something else writes x8 */
    }
  }
  return patched;
}

/* B or BL (op) from one instruction to another; 0 when the target is beyond +-128 MB. */
uint32_t brcode_branch(const uint32_t *from, const uint32_t *to, uint32_t op) {
  intptr_t words = ((intptr_t)to - (intptr_t)from) / 4;
  if (words >= (1 << 25) || words < -(1 << 25)) return 0;
  return op | ((uint32_t)words & 0x3ffffff);
}

/* The stub for one site: x30 and x1 are saved, common may swap x1, the syscall runs, both come back. */
void brcode_emit_stub(uint32_t *stub, const uint32_t *site, const uint32_t *common) {
  stub[0] = 0xa9bf07fe; /* stp x30, x1, [sp, #-16]! */
  stub[1] = brcode_branch(stub + 1, common, BRCODE_BL);
  stub[2] = SVC_0;
  stub[3] = 0xa8c107fe; /* ldp x30, x1, [sp], #16 */
  stub[4] = brcode_branch(stub + 4, site + 1, BRCODE_B);
}

/* The ELF64 fields brcode_patch_so reads, declared here because macOS (the host check) has no elf.h. */
typedef struct {
  uint8_t ident[16];
  uint16_t type, machine;
  uint32_t version;
  uint64_t entry, phoff, shoff;
  uint32_t flags;
  uint16_t ehsize, phentsize, phnum, shentsize, shnum, shstrndx;
} PatchEhdr;
typedef struct {
  uint32_t type, flags;
  uint64_t offset, vaddr, paddr, filesz, memsz, align;
} PatchPhdr;

/*
 * brexec --patch-so: patches the trapped-syscall sites of a glibc loader or libc in the file itself,
 * since a dlopen-style mapping by ld-linux never passes through brexec. Idempotent: a patched site no
 * longer holds svc #0, so a second run finds nothing. Returns -1 (after a message) or 0, sites in *total.
 */
int brcode_patch_so(const char *path, size_t *total) {
  int fd = open(path, O_RDWR);
  struct stat st;
  PatchEhdr eh;
  *total = 0;
  if (fd < 0 || fstat(fd, &st) || pread(fd, &eh, sizeof eh, 0) != (ssize_t)sizeof eh) goto sys_error;
  if (memcmp(eh.ident, "\177ELF", 4) != 0 || eh.ident[4] != 2 || eh.machine != 183 || eh.phentsize != sizeof(PatchPhdr)) {
    fprintf(stderr, "brexec: %s: not an ELF64 aarch64 file\n", path);
    goto fail;
  }
  size_t page = (size_t)sysconf(_SC_PAGESIZE);
  for (int i = 0; i < eh.phnum; i++) {
    PatchPhdr ph;
    if (pread(fd, &ph, sizeof ph, (off_t)(eh.phoff + (uint64_t)i * sizeof ph)) != (ssize_t)sizeof ph) goto sys_error;
    if (ph.type != 1 || !(ph.flags & 1) || ph.filesz == 0) continue; /* PT_LOAD with PF_X */
    if (ph.offset % 4 || ph.offset + ph.filesz > (uint64_t)st.st_size) {
      fprintf(stderr, "brexec: %s: bad executable segment\n", path);
      goto fail;
    }
    size_t delta = ph.offset % page, len = delta + ph.filesz;
    uint8_t *map = mmap(NULL, len, PROT_READ | PROT_WRITE, MAP_SHARED, fd, (off_t)(ph.offset - delta));
    if (map == MAP_FAILED) goto sys_error;
    size_t *sites, count;
    *total += brcode_scan_syscalls((uint32_t *)(map + delta), ph.filesz / 4, &sites, &count);
    free(sites);
    if (msync(map, len, MS_SYNC) || munmap(map, len)) goto sys_error;
  }
  close(fd);
  return 0;
sys_error:
  perror(path);
fail:
  if (fd >= 0) close(fd);
  return -1;
}

/* Environment for a glibc loader: no LD_PRELOAD or LD_LIBRARY_PATH; rseq off when tunables is set. */
char **brcode_glibc_env(char **envp, int tunables) {
  static const char rseq[] = "glibc.pthread.rseq=0";
  size_t n = 0, k = 0;
  while (envp[n]) n++;
  char **out = calloc(n + 2, sizeof(char *));
  if (!out) return NULL;
  int tuned = 0;
  for (size_t i = 0; i < n; i++) {
    if (strncmp(envp[i], "LD_PRELOAD=", 11) == 0 || strncmp(envp[i], "LD_LIBRARY_PATH=", 16) == 0) continue;
    if (tunables && strncmp(envp[i], "GLIBC_TUNABLES=", 15) == 0) {
      size_t have = strlen(envp[i] + 15);
      char *joined = malloc(15 + have + sizeof rseq + 1);
      if (!joined) return NULL;
      sprintf(joined, "GLIBC_TUNABLES=%s%s%s", envp[i] + 15, have ? ":" : "", rseq);
      out[k++] = joined;
      tuned = 1;
      continue;
    }
    out[k++] = envp[i];
  }
  if (tunables && !tuned) {
    char *own = malloc(15 + sizeof rseq);
    if (!own) return NULL;
    sprintf(own, "GLIBC_TUNABLES=%s", rseq);
    out[k++] = own;
  }
  return out;
}

/* argv for the loader: [loader, --library-path, libdir, (--preload, hook,) program, args...]; NULL when out of memory. */
char **brcode_glibc_argv(const char *loader, const char *libdir, const char *hook, const char *program,
                         char **child_argv) {
  size_t n = 0, k = 0;
  while (child_argv[n]) n++;
  char **argv = calloc(n + 7, sizeof(char *));
  if (!argv) return NULL;
  argv[k++] = (char *)loader;
  argv[k++] = "--library-path";
  argv[k++] = (char *)libdir;
  if (hook) {
    argv[k++] = "--preload";
    argv[k++] = (char *)hook;
  }
  argv[k++] = (char *)program; /* child_argv[0] is the program's own argv[0]; the loader sets it from this */
  for (size_t i = 1; i < n; i++) argv[k++] = child_argv[i];
  return argv;
}
