#!/bin/bash
# Builds the musl dynamic loader (musl's libc.so is also its ld.so) for the full flavor into
# android/app/src/full/jniLibs/arm64-v8a/libld-musl.so. Gradle places it in nativeLibraryDir, where
# Android permits exec; filesDir/bin/ld-musl-aarch64.so.1 links to it and is the PT_INTERP of the
# bundled musl Python (scripts/fetch-android-python-musl.js).
#
# Also stages the runtime libraries musl programs expect from the system (zlib built here, Alpine's
# libstdc++ and libgcc_s) in build/android-musl/out/<abi>/; fetch-android-python-musl.js ships them.
# The Alpine packages come from the BRcode release GCC_RUNTIME_TAG (Alpine keeps only the newest
# revision), which also holds their GPL corresponding source; downloading it needs gh and GH_TOKEN.
#
# Needs the Android NDK (clang + lld only; musl brings its own headers). Set ANDROID_NDK_HOME or pass
# it as $1; otherwise the newest NDK under ANDROID_HOME/ndk is used.
set -euo pipefail

MUSL=1.2.6
MUSL_SHA256=d585fd3b613c66151fc3249e8ed44f77020cb5e6c1e635a616d3f9f82460512a
ZLIB=1.3.2
ZLIB_SHA256=bb329a0a2cd0274d05519d61c667c062e06990d72e125ee2dfa8de64f0119d16
GCC_RUNTIME=15.2.0-r2
GCC_RUNTIME_TAG=musl-gcc-runtime-$GCC_RUNTIME
LIBSTDCXX_SHA256=10d72e25f6fcc0f3d9fdd801c9bdaed81d6e836aa2b65b63f25d2d97f860a7d1
LIBGCC_SHA256=eaaafda78fde1c904e1741680ddea91649f051e29a343152c8a4327605704b0f
# ponytail: the package path is fixed; a secondary Android user (/data/user/10) gets no DNS until
# the path is read from the environment.
RESOLV=/data/data/com.brcode.app/files/etc/resolv.conf
ALPINE=/data/data/com.brcode.app/files/alpine

repo="$(cd "$(dirname "$0")/.." && pwd)"
ndk="${1:-${ANDROID_NDK_HOME:-}}"
if [ -z "$ndk" ]; then
  sdk="${ANDROID_HOME:-$HOME/Library/Android/sdk}"
  ndk="$(ls -d "$sdk"/ndk/* 2>/dev/null | sort -V | tail -1 || true)"
fi
[ -n "$ndk" ] && [ -d "$ndk" ] || { echo "NDK not found; set ANDROID_NDK_HOME"; exit 1; }
host="$(uname -s | tr '[:upper:]' '[:lower:]')-x86_64"
tc="$ndk/toolchains/llvm/prebuilt/$host"
cache="$repo/build/android-musl"
mkdir -p "$cache"

# fetch <url | release:asset> <sha256>: downloads into the cache once, then checks the pinned digest.
fetch() {
  local file="$cache/${1##*[/:]}"
  if [ ! -f "$file" ] || [ "$(shasum -a 256 "$file" | cut -d' ' -f1)" != "$2" ]; then
    case "$1" in
      release:*) gh release download "$GCC_RUNTIME_TAG" -R joaovcoelho/BRcode -p "${1#release:}" -D "$cache" --clobber ;;
      *) curl -fsSL -o "$file" "$1" ;;
    esac
  fi
  local got
  got="$(shasum -a 256 "$file" | cut -d' ' -f1)"
  [ "$got" = "$2" ] || { rm -f "$file"; echo "${1##*/} sha256 $got != pinned $2" >&2; exit 1; }
  echo "$file"
}

musl_tar="$(fetch "https://musl.libc.org/releases/musl-$MUSL.tar.gz" "$MUSL_SHA256")"
zlib_tar="$(fetch "https://github.com/madler/zlib/releases/download/v$ZLIB/zlib-$ZLIB.tar.gz" "$ZLIB_SHA256")"
libstdcxx_apk="$(fetch "release:libstdc++-$GCC_RUNTIME.apk" "$LIBSTDCXX_SHA256")"
libgcc_apk="$(fetch "release:libgcc-$GCC_RUNTIME.apk" "$LIBGCC_SHA256")"

build() {
  local arch="$1" abi="$2"
  local src="$cache/build-$arch" cc="$tc/bin/clang --target=$arch-linux-musl -fuse-ld=lld"
  rm -rf "$src"
  mkdir -p "$src/musl" "$src/zlib" "$src/sysroot"
  tar -xzf "$musl_tar" -C "$src/musl" --strip-components=1
  sed -i.orig "s#\"/etc/resolv.conf\"#\"$RESOLV\"#" "$src/musl/src/network/resolvconf.c"
  grep -q "$RESOLV" "$src/musl/src/network/resolvconf.c" || { echo "resolv.conf patch did not apply"; exit 1; }
  # Android's app seccomp filter kills a process (SIGSYS) on syscalls bionic never makes, e.g. the
  # NUMA calls OpenBLAS probes at load (numpy, scipy). Every process starts with a SIGSYS handler
  # that makes such a call fail with ENOSYS instead, which callers already handle.
  cat > "$src/musl/src/signal/brcode_seccomp.c" <<'EOF'
#define _GNU_SOURCE
#include <errno.h>
#include <signal.h>
#include <ucontext.h>
#include <features.h>

static void on_sigsys(int sig, siginfo_t *si, void *ctx)
{
	if (si->si_code != 1 /* SYS_SECCOMP */) {
		signal(SIGSYS, SIG_DFL);
		raise(SIGSYS);
		return;
	}
	/* The kernel skipped the syscall; its return value is x0. */
	((ucontext_t *)ctx)->uc_mcontext.regs[0] = -ENOSYS;
}

hidden void __brcode_seccomp_init(void)
{
	struct sigaction sa = { .sa_sigaction = on_sigsys, .sa_flags = SA_SIGINFO | SA_RESTART };
	sigaction(SIGSYS, &sa, 0);
}
EOF
  sed -i.orig -e 's#^static void dummy1(void \*p) {}#hidden void __brcode_seccomp_init(void);\nhidden void brcode_exec_env_init(void);\n&#' \
    -e 's#^\t__init_ssp((void \*)aux\[AT_RANDOM\]);#&\n\t__brcode_seccomp_init();\n\tbrcode_exec_env_init();#' "$src/musl/src/env/__libc_start_main.c"
  [ "$(grep -c 'brcode_exec_env_init\|__brcode_seccomp_init' "$src/musl/src/env/__libc_start_main.c")" = 4 ] || { echo "seccomp patch did not apply"; exit 1; }
  # The same filter traps setuid/setgid and kin, and __synccall blocks every signal around them, so
  # the handler above cannot run: busybox's setgid(getgid()) kills it. An app's ids never change:
  # asking for the current ones succeeds, anything else is EPERM, without entering the kernel.
  cat > "$src/musl/src/unistd/setxid.c" <<'EOF'
#include <errno.h>
#include <unistd.h>
#include "syscall.h"
#include "libc.h"

int __setxid(int nr, int id, int eid, int sid)
{
	unsigned cur[3];
	int want[3] = {id, eid, sid};
	if (nr == SYS_setuid || nr == SYS_setgid) want[1] = want[2] = id;
	if (nr == SYS_setreuid || nr == SYS_setregid) want[2] = -1;
	__syscall(nr == SYS_setuid || nr == SYS_setreuid || nr == SYS_setresuid ? SYS_getresuid : SYS_getresgid, cur, cur + 1, cur + 2);
	for (int i = 0; i < 3; i++)
		if (want[i] != -1 && (unsigned)want[i] != cur[i]) return __syscall_ret(-EPERM);
	return 0;
}
EOF
  # The exec layer (brexec_rewrite.c). musl's execvp and posix_spawn go through execve. Its environment
  # capture runs at startup: `env -i` clears the environment before the first execve.
  sed -e 's#^int brcode_exec_rewrite#hidden int brcode_exec_rewrite#' -e 's#^char \*brcode_which#hidden char *brcode_which#' \
    -e 's#^const char \*brcode_map_path#hidden const char *brcode_map_path#' \
    -e 's#^void brcode_exec_env_init#hidden void brcode_exec_env_init#' -e 's#^char \*const \*brcode_exec_env#hidden char *const *brcode_exec_env#' \
    -e 's#^size_t brcode_vproc_#hidden size_t brcode_vproc_#' -e 's#^const char \*brcode_vproc_path#hidden const char *brcode_vproc_path#' \
    -e "s#^\\#include <fcntl.h>#\\#include <features.h>\\n\\#define BRCODE_ALPINE_ROOT \"$ALPINE\"\\n&#" \
    "$repo/android/app/src/full/c/brexec_rewrite.c" > "$src/musl/src/process/brcode_exec_rewrite.c"
  # A program started as "ld.so program" sees the loader as /proc/self/exe, so a self re-exec
  # (opencode's server) would run the loader with the program's arguments: run the program instead.
  cat > "$src/musl/src/process/execve.c" <<'EOF'
#include <limits.h>
#include <stdlib.h>
#include <string.h>
#include <unistd.h>
#include "syscall.h"

hidden int brcode_exec_rewrite(const char *path, char *const argv[], const char **npath, char ***nargv);
hidden char *const *brcode_exec_env(char *const envp[]);

static char loaded_program[PATH_MAX];

hidden void __brcode_set_loaded_program(const char *path)
{
	if (!realpath(path, loaded_program)) loaded_program[0] = 0;
}

static const char *self_reexec_target(const char *path)
{
	char self[PATH_MAX];
	ssize_t n;
	if (!loaded_program[0] || (n = readlink("/proc/self/exe", self, sizeof self - 1)) < 0) return path;
	self[n] = 0;
	return strcmp(path, self) ? path : loaded_program;
}

int execve(const char *path, char *const argv[], char *const envp[])
{
	const char *np;
	char **na;
	path = self_reexec_target(path);
	if (brcode_exec_rewrite(path, argv, &np, &na))
		return syscall(SYS_execve, np, na, brcode_exec_env(envp));
	return syscall(SYS_execve, path, argv, brcode_exec_env(envp));
}
EOF
  sed -i.orig -e 's#^\#include <fcntl.h>$#&\nhidden void __brcode_set_loaded_program(const char *);#' \
    -e 's#^\t\tapp.name = argv\[0\];$#&\n\t\t__brcode_set_loaded_program(argv[0]);#' "$src/musl/ldso/dynlink.c"
  [ "$(grep -c __brcode_set_loaded_program "$src/musl/ldso/dynlink.c")" = 2 ] || { echo "loaded program patch did not apply"; exit 1; }
  [ "$(grep -c '^hidden' "$src/musl/src/process/brcode_exec_rewrite.c")" = 10 ] || { echo "exec layer patch did not apply"; exit 1; }
  # BRcode's Linux file layout (brcode_map_path): every path musl passes to the kernel, its loader's
  # included, goes through the map, so Alpine packages find /usr, /lib and /etc under $ALPINE.
  cat > "$src/musl/src/internal/brcode_path.h" <<'EOF'
hidden long __brcode_path_syscall(int, long, long, long, long, long, long, long);

/* Bit i set: argument i is a path. Constant-folds at the usual constant-number call sites. */
static inline int __brcode_path_args(long n)
{
	switch (n) {
	case SYS_chdir: case SYS_truncate: case SYS_statfs: case SYS_execve:
	case SYS_setxattr: case SYS_lsetxattr: case SYS_getxattr: case SYS_lgetxattr:
	case SYS_listxattr: case SYS_llistxattr: case SYS_removexattr: case SYS_lremovexattr:
		return 1;
	case SYS_openat: case SYS_mkdirat: case SYS_mknodat: case SYS_unlinkat: case SYS_faccessat:
	case SYS_faccessat2: case SYS_fchmodat: case SYS_fchmodat2: case SYS_fchownat: case SYS_readlinkat:
	case SYS_newfstatat: case SYS_statx: case SYS_utimensat: case SYS_execveat: case SYS_inotify_add_watch:
		return 2;
	case SYS_symlinkat:
		return 1 | 4;
	case SYS_linkat: case SYS_renameat: case SYS_renameat2:
		return 2 | 8;
	}
	return 0;
}

#define __brcode_sys(n,a,b,c,d,e,f,raw) \
	(__brcode_path_args(n) ? __brcode_path_syscall(0,n,a,b,c,d,e,f) : (raw))
#undef __syscall1
#undef __syscall2
#undef __syscall3
#undef __syscall4
#undef __syscall5
#undef __syscall6
#define __syscall1(n,a) __brcode_sys(n,__scc(a),0,0,0,0,0,(__syscall1)(n,__scc(a)))
#define __syscall2(n,a,b) __brcode_sys(n,__scc(a),__scc(b),0,0,0,0,(__syscall2)(n,__scc(a),__scc(b)))
#define __syscall3(n,a,b,c) __brcode_sys(n,__scc(a),__scc(b),__scc(c),0,0,0,(__syscall3)(n,__scc(a),__scc(b),__scc(c)))
#define __syscall4(n,a,b,c,d) __brcode_sys(n,__scc(a),__scc(b),__scc(c),__scc(d),0,0,(__syscall4)(n,__scc(a),__scc(b),__scc(c),__scc(d)))
#define __syscall5(n,a,b,c,d,e) __brcode_sys(n,__scc(a),__scc(b),__scc(c),__scc(d),__scc(e),0,(__syscall5)(n,__scc(a),__scc(b),__scc(c),__scc(d),__scc(e)))
#define __syscall6(n,a,b,c,d,e,f) __brcode_sys(n,__scc(a),__scc(b),__scc(c),__scc(d),__scc(e),__scc(f),(__syscall6)(n,__scc(a),__scc(b),__scc(c),__scc(d),__scc(e),__scc(f)))
EOF
  cat > "$src/musl/src/internal/brcode_path_syscall.c" <<'EOF'
#include <limits.h>
#include <stddef.h>
#include "syscall.h"

hidden const char *brcode_map_path(const char *path, char *buf, size_t size);
hidden long __syscall_cp_c();

long __brcode_path_syscall(int cp, long n, long a, long b, long c, long d, long e, long f)
{
	char buf[2][PATH_MAX];
	long arg[6] = {a, b, c, d, e, f};
	int paths = __brcode_path_args(n), used = 0;
	for (int i = 0; i < 6 && used < 2; i++)
		if (paths & 1 << i) arg[i] = (long)brcode_map_path((const char *)arg[i], buf[used++], PATH_MAX);
	if (cp) return __syscall_cp_c(n, arg[0], arg[1], arg[2], arg[3], arg[4], arg[5]);
	return (__syscall6)(n, arg[0], arg[1], arg[2], arg[3], arg[4], arg[5]);
}
EOF
  sed -i.orig 's#^hidden void \*__vdsosym(const char \*, const char \*);$#&\n\#include "brcode_path.h"#' "$src/musl/src/internal/syscall.h"
  sed -i.orig 's#^\treturn __syscall_cp_c(nr, u, v, w, x, y, z);#\tif (__brcode_path_args(nr)) return __brcode_path_syscall(1, nr, u, v, w, x, y, z);\n&#' "$src/musl/src/thread/__syscall_cp.c"
  grep -q 'brcode_path.h' "$src/musl/src/internal/syscall.h" && grep -q __brcode_path_syscall "$src/musl/src/thread/__syscall_cp.c" || { echo "path map patch did not apply"; exit 1; }
  # The rewrite (realpath) needs ~17 KB of the child's stack, which posix_spawn sizes for execve alone.
  sed -i.orig 's#^\tchar stack\[1024+PATH_MAX\];#\tchar stack[32768+PATH_MAX];#' "$src/musl/src/process/posix_spawn.c"
  grep -q 'stack\[32768+PATH_MAX\]' "$src/musl/src/process/posix_spawn.c" || { echo "posix_spawn stack patch did not apply"; exit 1; }
  # Android's SELinux policy refuses hard links in app storage (EACCES); apk names its database
  # files that way (O_TMPFILE + linkat). A regular file is copied instead.
  cat > "$src/musl/src/unistd/linkat.c" <<'EOF'
#include <errno.h>
#include <fcntl.h>
#include <sys/stat.h>
#include <unistd.h>
#include "syscall.h"

static int copy_file(int fd1, const char *existing, int fd2, const char *new, int flag)
{
	char buf[16384];
	struct stat st;
	ssize_t n = 0;
	off_t off = 0;
	int in = openat(fd1, existing, O_RDONLY | O_CLOEXEC | (flag & AT_SYMLINK_FOLLOW ? 0 : O_NOFOLLOW));
	if (in < 0) return -1;
	if (fstat(in, &st) || !S_ISREG(st.st_mode)) {
		close(in);
		return -1;
	}
	int out = openat(fd2, new, O_WRONLY | O_CREAT | O_EXCL | O_CLOEXEC, st.st_mode & 07777);
	if (out < 0) {
		close(in);
		return -1;
	}
	while ((n = pread(in, buf, sizeof buf, off)) > 0) {
		for (ssize_t done = 0; done < n;) {
			ssize_t w = write(out, buf + done, n - done);
			if (w < 0) {
				n = -1;
				break;
			}
			done += w;
		}
		if (n < 0) break;
		off += n;
	}
	close(in);
	close(out);
	if (n < 0) unlinkat(fd2, new, 0);
	return n < 0 ? -1 : 0;
}

int linkat(int fd1, const char *existing, int fd2, const char *new, int flag)
{
	int r = __syscall(SYS_linkat, fd1, existing, fd2, new, flag);
	if (r == -EACCES && !copy_file(fd1, existing, fd2, new, flag)) return 0;
	return __syscall_ret(r);
}
EOF
  cat > "$src/musl/src/unistd/link.c" <<'EOF'
#include <fcntl.h>
#include <unistd.h>

int link(const char *existing, const char *new)
{
	return linkat(AT_FDCWD, existing, AT_FDCWD, new, 0);
}
EOF
  # LD_PRELOAD names the bionic exec layer: musl must not load it, but keeps it for bionic children.
  sed -i.orig 's#^\t\tenv_preload = getenv("LD_PRELOAD");#&\n\t\tif (env_preload \&\& strstr(env_preload, "libbrexec-preload")) env_preload = 0;#' "$src/musl/ldso/dynlink.c"
  grep -q 'strstr(env_preload, "libbrexec-preload")' "$src/musl/ldso/dynlink.c" || { echo "LD_PRELOAD patch did not apply"; exit 1; }
  # ld.so mode leaves sp = 8 mod 16 (argv[-1] is written 8 bytes above the aligned block). C _start realigns, Go does not: shift the argc/argv/envp/auxv block down one word.
  sed -i.orig2 's#^\tCRTJMP((void \*)aux\[AT_ENTRY\], argv-1);#\t{ size_t *nsp = (size_t *)(argv-1);\n\t\tif ((uintptr_t)nsp \& 15) { size_t *e = auxv; while (*e) e += 2; e += 2; memmove(nsp-1, nsp, (e-nsp)*sizeof *nsp); nsp--; __environ--; libc.auxv--; }\n\t\tCRTJMP((void *)aux[AT_ENTRY], nsp); }#' "$src/musl/ldso/dynlink.c"
  grep -q 'size_t \*nsp = (size_t \*)(argv-1)' "$src/musl/ldso/dynlink.c" || { echo "stack alignment patch did not apply"; exit 1; }
  local builtins
  builtins="$(ls "$tc"/lib/clang/*/lib/linux/libclang_rt.builtins-$arch-android.a | tail -1)"
  (
    cd "$src/musl"
    CC="$cc" AR="$tc/bin/llvm-ar" RANLIB="$tc/bin/llvm-ranlib" LIBCC="$builtins" \
      ./configure --target="$arch-linux-musl" --disable-static --prefix=/ > configure.log
    make -s -j"$(getconf _NPROCESSORS_ONLN)" lib/libc.so > make.log 2>&1 || { tail -20 make.log; exit 1; }
    make -s install-headers DESTDIR="$src/sysroot" > /dev/null
  )
  local out="$repo/android/app/src/full/jniLibs/$abi"
  mkdir -p "$out"
  "$tc/bin/llvm-strip" -o "$out/libld-musl.so" "$src/musl/lib/libc.so"
  echo "$abi: libld-musl.so $(wc -c < "$out/libld-musl.so") bytes"

  # zlib's own Makefile needs a configured host toolchain; its library is just these C files.
  tar -xzf "$zlib_tar" -C "$src/zlib" --strip-components=1
  local zout="$cache/out/$abi"
  mkdir -p "$zout"
  # shellcheck disable=SC2086
  # The defines are what zlib's configure picks on Linux.
  $cc -O2 -fPIC -shared -nostdlib -nostdinc -isystem "$src/sysroot/include" \
    -DZ_HAVE_UNISTD_H -DHAVE_HIDDEN -D_LARGEFILE64_SOURCE=1 \
    -Wl,-soname,libz.so.1 -Wl,-z,max-page-size=16384 -o "$zout/libz.so.1" \
    "$src"/zlib/{adler32,crc32,deflate,infback,inffast,inflate,inftrees,trees,zutil,compress,uncompr,gzclose,gzlib,gzread,gzwrite}.c \
    -L"$src/musl/lib" -lc "$builtins"
  "$tc/bin/llvm-strip" "$zout/libz.so.1"
  echo "$abi: libz.so.1 $(wc -c < "$zout/libz.so.1") bytes"

  tar -xzf "$libstdcxx_apk" -C "$src" usr/lib/libstdc++.so.6.0.34 2>/dev/null
  tar -xzf "$libgcc_apk" -C "$src" usr/lib/libgcc_s.so.1 2>/dev/null
  cp "$src/usr/lib/libstdc++.so.6.0.34" "$zout/libstdc++.so.6"
  cp "$src/usr/lib/libgcc_s.so.1" "$zout/libgcc_s.so.1"
  echo "$abi: libstdc++.so.6 and libgcc_s.so.1 (Alpine gcc $GCC_RUNTIME)"
}

# ponytail: arm64 only (every phone). The NDK's x86_64 compiler runtime lacks the x87 long double
# helpers musl links (__mulxc3); x86_64 emulators keep the bionic Python as `python`.
build aarch64 arm64-v8a
echo "musl $MUSL loader and runtime libraries built for arm64-v8a"
