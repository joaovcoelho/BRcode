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
 */

#include <stddef.h>
#include <stdint.h>

#define SVC_0 0xd4000001u
#define MOV_X0_MINUS_ENOSYS 0x928004a0u /* movn x0, #37 */
#define MOVZ_W8_MASK 0x7fe0001fu         /* movz w8|x8, #imm16 */
#define MOVZ_W8 0x52800008u

static const uint16_t trapped[] = {99, 293, 435, 439, 441, 449, 451, 452};

static int is_trapped(uint32_t movz) {
  uint16_t nr = (uint16_t)(movz >> 5);
  for (size_t i = 0; i < sizeof(trapped) / sizeof(trapped[0]); i++) {
    if (trapped[i] == nr) return 1;
  }
  return 0;
}

size_t brcode_patch_trapped_syscalls(uint32_t *code, size_t words) {
  size_t patched = 0;
  for (size_t i = 1; i < words; i++) {
    if (code[i] != SVC_0) continue;
    for (size_t back = 1; back <= 4 && back <= i; back++) {
      uint32_t insn = code[i - back];
      if ((insn & MOVZ_W8_MASK) == MOVZ_W8) {
        if (is_trapped(insn)) {
          code[i] = MOV_X0_MINUS_ENOSYS;
          patched++;
        }
        break;
      }
      if ((insn & 0x1f) == 8) break; /* something else writes x8 */
    }
  }
  return patched;
}
