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

#include <stddef.h>
#include <stdint.h>
#include <stdlib.h>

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
