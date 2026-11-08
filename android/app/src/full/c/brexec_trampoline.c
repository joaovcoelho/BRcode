/*
 * Copyright (c) 2026 João Vitor Coelho
 * Licensed under the Business Source License 1.1 (BSL 1.1).
 * See LICENSE file in the project root for details.
 */

/*
 * Static programs use their own libc, so BRcode's musl path mapping does not reach them, and Android has
 * no /etc/resolv.conf. brexec patches each constant openat site (brexec_syscalls.c) to "b stub": the stub
 * calls a shared routine that points x1 at BRCODE_FILES/etc/resolv.conf when x1 is exactly
 * "/etc/resolv.conf", runs the syscall, then returns to the site. Stubs sit in pages mapped next to the
 * program image, since a B reaches only +-128 MB.
 * shortcut: only resolv.conf is mapped for static programs (zoneinfo, passwd, Go raw syscalls are not
 * covered); extend when a measured tool fails. A bad (unreadable, non-NULL) path pointer faults here
 * instead of failing with EFAULT.
 */

#if defined(__aarch64__) && defined(__linux__)

#include <stddef.h>
#include <stdint.h>
#include <stdlib.h>
#include <string.h>
#include <sys/mman.h>
#include <unistd.h>

#ifndef MAP_FIXED_NOREPLACE
#define MAP_FIXED_NOREPLACE 0x100000
#endif

size_t brcode_scan_syscalls(uint32_t *code, size_t words, size_t **sites, size_t *count);
uint32_t brcode_branch(const uint32_t *from, const uint32_t *to, uint32_t op);
void brcode_emit_stub(uint32_t *stub, const uint32_t *site, const uint32_t *common);

#define STUB_WORDS 5
#define REACH ((uintptr_t)124 << 20) /* a B reaches 128 MB; the stub pages take the rest */
#define REGION_MAX ((size_t)3 << 20)
#define ALIGN16(x) (((x) + 15) & ~(size_t)15)

extern const char brcode_tramp_start[], brcode_tramp_end[], brcode_tramp_repl[];

/*
 * x1 in and out; every other register and the flags come back unchanged. Position independent, so it
 * is copied into each stub region; the last word is the replacement path's address.
 */
__asm__(
    ".text\n.balign 16\n"
    ".globl brcode_tramp_start\n.globl brcode_tramp_end\n.globl brcode_tramp_repl\n"
    ".hidden brcode_tramp_start\n.hidden brcode_tramp_end\n.hidden brcode_tramp_repl\n"
    "brcode_tramp_start:\n"
    "  stp x9, x10, [sp, #-48]!\n"
    "  stp x11, x12, [sp, #16]\n"
    "  mrs x11, nzcv\n"
    "  str x11, [sp, #32]\n"
    "  cbz x1, 2f\n"
    "  adr x10, 3f\n"
    "  mov x9, x1\n"
    "1:ldrb w11, [x9], #1\n"
    "  ldrb w12, [x10], #1\n"
    "  cmp w11, w12\n"
    "  b.ne 2f\n"
    "  cbnz w12, 1b\n"
    "  ldr x1, brcode_tramp_repl\n"
    "2:ldr x11, [sp, #32]\n"
    "  msr nzcv, x11\n"
    "  ldp x11, x12, [sp, #16]\n"
    "  ldp x9, x10, [sp], #48\n"
    "  ret\n"
    "3:.asciz \"/etc/resolv.conf\"\n"
    ".balign 8\n"
    "brcode_tramp_repl:\n"
    "  .quad 0\n"
    "brcode_tramp_end:\n");

/* Sites nearest the image start (low) or end (high) are served from a region on that side. */
static int on_high_side(uintptr_t addr, uintptr_t lo, uintptr_t hi) {
  return hi - addr < addr - lo;
}

static uintptr_t distance(uintptr_t addr, uintptr_t lo, uintptr_t hi) {
  return hi - addr < addr - lo ? hi - addr : addr - lo;
}

/* Returns how many sites of one side were patched. */
static size_t patch_side(uint32_t *code, const size_t *sites, size_t count, int high, uintptr_t lo, uintptr_t hi,
                         const char *resolv) {
  long page = sysconf(_SC_PAGESIZE);
  size_t blob = (size_t)(brcode_tramp_end - brcode_tramp_start);
  size_t head = ALIGN16(blob) + ALIGN16(strlen(resolv) + 1);
  size_t n = 0;
  for (size_t i = 0; i < count; i++) {
    uintptr_t addr = (uintptr_t)&code[sites[i]];
    if (on_high_side(addr, lo, hi) == high && distance(addr, lo, hi) <= REACH) n++;
  }
  if (!n) return 0;
  size_t max_n = (REGION_MAX - head) / (STUB_WORDS * 4);
  if (n > max_n) n = max_n;
  size_t size = (head + n * STUB_WORDS * 4 + page - 1) & ~((size_t)page - 1);
  uintptr_t want = high ? hi : lo - size;
  uint8_t *base = mmap((void *)want, size, PROT_READ | PROT_WRITE,
                       MAP_PRIVATE | MAP_ANONYMOUS | MAP_FIXED_NOREPLACE, -1, 0);
  if (base == MAP_FAILED) return 0;
  if ((uintptr_t)base != want) { /* an old kernel took the address as a hint only */
    munmap(base, size);
    return 0;
  }
  memcpy(base, brcode_tramp_start, blob);
  char *path = (char *)base + ALIGN16(blob);
  strcpy(path, resolv);
  memcpy(base + (size_t)(brcode_tramp_repl - brcode_tramp_start), &path, sizeof(path));

  size_t done = 0;
  for (size_t i = 0; i < count && done < n; i++) {
    uint32_t *site = &code[sites[i]];
    uintptr_t addr = (uintptr_t)site;
    if (on_high_side(addr, lo, hi) != high || distance(addr, lo, hi) > REACH) continue;
    uint32_t *stub = (uint32_t *)(base + head) + done * STUB_WORDS;
    uint32_t jump = brcode_branch(site, stub, 0x14000000u);
    if (!jump) continue;
    brcode_emit_stub(stub, site, (const uint32_t *)base);
    *site = jump;
    __builtin___clear_cache((char *)site, (char *)(site + 1));
    done++;
  }
  mprotect(base, size, PROT_READ | PROT_EXEC);
  __builtin___clear_cache((char *)base, (char *)base + size);
  return done;
}

/*
 * Patches one executable segment: trapped syscalls always, openat sites when files (BRCODE_FILES) is set.
 * image_lo and image_hi bound the loaded program; stub regions go just below and above them.
 */
size_t brcode_patch_segment(uint32_t *code, size_t words, uintptr_t image_lo, uintptr_t image_hi,
                            const char *files, size_t *openat_sites) {
  size_t *sites, count;
  brcode_scan_syscalls(code, words, &sites, &count);
  *openat_sites += count;
  size_t patched = 0;
  if (files && count) {
    char resolv[4096];
    if (strlen(files) + sizeof("/etc/resolv.conf") <= sizeof(resolv)) {
      strcpy(resolv, files);
      strcat(resolv, "/etc/resolv.conf");
      patched = patch_side(code, sites, count, 0, image_lo, image_hi, resolv) +
                patch_side(code, sites, count, 1, image_lo, image_hi, resolv);
    }
  }
  free(sites);
  return patched;
}

#endif
