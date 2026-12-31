/*
 * Copyright (c) 2026 João Vitor Coelho
 * Licensed under the Business Source License 1.1 (BSL 1.1).
 * See LICENSE file in the project root for details.
 */
package com.brcode.app

import android.content.Context
import android.os.Build
import android.system.Os
import java.io.File
import java.io.InputStream
import java.nio.ByteBuffer
import java.nio.CharBuffer
import java.nio.charset.CodingErrorAction
import java.nio.charset.StandardCharsets
import java.util.zip.ZipInputStream

/** Decodes a UTF-8 byte stream read in chunks, carrying a split multibyte sequence to the next chunk. */
class Utf8Stream {
  private val decoder =
    StandardCharsets.UTF_8.newDecoder()
      .onMalformedInput(CodingErrorAction.REPLACE)
      .onUnmappableCharacter(CodingErrorAction.REPLACE)
  private var carry = ByteArray(0)

  fun decode(bytes: ByteArray, n: Int): String = run(bytes, n, false)

  /** Call once at EOF: a dangling partial sequence becomes U+FFFD. */
  fun finish(): String = run(ByteArray(0), 0, true)

  private fun run(bytes: ByteArray, n: Int, eof: Boolean): String {
    val input = ByteBuffer.allocate(carry.size + n)
    input.put(carry).put(bytes, 0, n)
    input.flip()
    // UTF-8 never yields more chars than bytes, replacements included.
    val out = CharBuffer.allocate(input.remaining() + 1)
    decoder.decode(input, out, eof)
    if (eof) {
      decoder.flush(out)
      decoder.reset()
    }
    carry = ByteArray(input.remaining()).also { input.get(it) }
    out.flip()
    return out.toString()
  }
}

/** nativeLibraryDir moves on every update and lastUpdateTime changes on every install. */
fun execStamp(nativeLibraryDir: String, lastUpdateTime: Long): String =
  "$nativeLibraryDir|$lastUpdateTime"

fun farmStale(stored: String?, current: String): Boolean = stored != current

// filesDir/bin/<name> -> nativeLibraryDir/lib<target>.so, linked when packaged.
private val EXECUTABLES =
  listOf(
    "node" to "node",
    "git" to "git",
    // git runs remote helpers from GIT_EXEC_PATH (bin); https uses the same binary as http.
    "git-remote-http" to "git-remote-http",
    "git-remote-https" to "git-remote-http",
    "bash" to "bash",
    // The full flavor repoints python and python3 at the musl 3.13 (FlavorSupport.prepareMusl).
    "python3" to "python3_exec",
    "python" to "python3_exec",
    "python3.14" to "python3_exec",
    "rg" to "rg",
    "jq" to "jq",
    "curl" to "curl_exec",
    // OpenSSH client (scripts/build-android-openssh.sh); git, scp and sftp find "ssh" through PATH.
    "ssh" to "ssh_exec",
    "ssh-keygen" to "ssh_keygen_exec",
    "ssh-agent" to "ssh_agent_exec",
    "ssh-add" to "ssh_add_exec",
    "scp" to "scp_exec",
    "sftp" to "sftp_exec",
    // A script cannot be exec'd, so xdg-open and brcode are node: brcode-node-preload.cjs answers them before node reads its arguments.
    "xdg-open" to "node",
    "brcode" to "node",
  )
private val SCRIPTS = listOf("vsix-unpack.js", "glibc-unpack.js", "brcode-cli.js", "brcode-pip.py", NODE_PRELOAD)
private const val PREFS = "brcode.exec"
private const val STAMP_KEY = "binStamp"
private val execLock = Any()

/**
 * pip, npm and npx as shell functions, shared by MKSHRC and BASHRC (both define BRCODE_BIN first).
 * Written to work in bash and mksh. BRCODE_FLAVOR=play blocks native code (Play policy).
 */
private val TOOLS_RC =
  """
  # W^X: scripts in app storage cannot be exec'd, so pip, npm, npx and the bins they install are
  # functions that hand their script to python or node. Names must be valid function names.
  __brcode_valid() { case "${'$'}1" in ''|[!A-Za-z_]*|*[!A-Za-z0-9_-]*) return 1;; esac; }
  __brcode_pybin() { [ -r "${'$'}PYTHONUSERBASE/brcode-pybin.sh" ] && . "${'$'}PYTHONUSERBASE/brcode-pybin.sh"; return 0; }
  pip() { python "${'$'}BRCODE_BIN/brcode-pip.py" "${'$'}@"; local r=${'$'}?; __brcode_pybin; return ${'$'}r; }
  pip3() { pip "${'$'}@"; }
  __brcode_npmbins() {
    local f n
    for f in "${'$'}npm_config_prefix/bin"/*; do
      n=${'$'}{f##*/}
      [ -f "${'$'}f" ] && __brcode_valid "${'$'}n" || continue
      case "${'$'}n" in npm|npx) continue;; esac
      # pip installs into the same bin.
      case "${'$'}(readlink "${'$'}f")" in *node_modules/*) ;; *) continue;; esac
      # Native programs run from PATH (full flavor exec layer).
      [ "${'$'}(head -c 4 "${'$'}f" 2>/dev/null)" = "${'$'}(printf '\177ELF')" ] && continue
      eval "${'$'}n() { node \"\${'$'}npm_config_prefix/bin/${'$'}n\" \"\${'$'}@\"; }"
    done
  }
  # Play build: no native code. Removes *.node files and fails the command that brought them.
  __brcode_native_check() {
    [ "${'$'}BRCODE_FLAVOR" = play ] || return 0
    local out
    out=${'$'}(find node_modules "${'$'}npm_config_prefix/lib/node_modules" -name '*.node' -type f 2>/dev/null | while IFS= read -r f; do
      rm -f "${'$'}f"; echo "BRcode Play build: removed native module ${'$'}f. Use a BRcode pack."
    done)
    [ -z "${'$'}out" ] && return 0
    echo "${'$'}out" >&2
    return 1
  }
  __brcode_npmx() {
    local cli=${'$'}1 r
    shift
    [ "${'$'}BRCODE_FLAVOR" = play ] && export npm_config_ignore_scripts=true
    BASH_ENV="${'$'}{BRCODE_BIN%/bin}/etc/npm-env.sh" npm_config_script_shell="${'$'}BRCODE_BIN/bash" node "${'$'}BRCODE_NPM/bin/${'$'}cli" "${'$'}@"
    r=${'$'}?
    __brcode_native_check || r=1
    __brcode_npmbins
    return ${'$'}r
  }
  npm() { __brcode_npmx npm-cli.js "${'$'}@"; }
  npx() { __brcode_npmx npx-cli.js "${'$'}@"; }
  __brcode_pybin
  __brcode_npmbins
  """.trimIndent() + "\n"

/** filesDir/etc/npm-env.sh: BASH_ENV for the bash that npm run and npx spawn. */
val NPM_ENV =
  """
  # npm run and npx start bash with BASH_ENV set to this file. W^X: JS files in node_modules/.bin
  # cannot be exec'd, so each becomes a function that runs it with node. PATH is walked last to first.
  IFS=: read -ra __p <<< "${'$'}PATH"
  for ((__i = ${'$'}{#__p[@]} - 1; __i >= 0; __i--)); do
    case "${'$'}{__p[__i]}" in */node_modules/.bin) ;; *) continue;; esac
    for __f in "${'$'}{__p[__i]}"/*; do
      __n=${'$'}{__f##*/}
      case "${'$'}__n" in ''|[!A-Za-z_]*|*[!A-Za-z0-9_-]*) continue;; esac
      [ -f "${'$'}__f" ] && eval "${'$'}__n() { node \"${'$'}__f\" \"\${'$'}@\"; }"
    done
  done
  unset __p __i __f __n
  """.trimIndent() + "\n"

/**
 * Default interactive profile, passed as ENV to /system/bin/sh (mksh). The prompt starts with
 * the command-end marker OSC 633;D (KTD23), hidden from mksh's width count by the \1 delimiters.
 */
val MKSHRC =
  """
  # BRcode shell profile (ENV). Rewritten on every app update.
  PS1=${'$'}'\1\r\1\e]633;D\a\1''${'$'}{PWD##*/} ${'$'} '
  # Scripts in app storage cannot be exec'd (W^X), so `brcode` is a function that hands its JS to node.
  brcode() { node "${'$'}{ENV%/etc/mkshrc}/bin/brcode-cli.js" "${'$'}@"; }
  BRCODE_BIN="${'$'}{ENV%/etc/mkshrc}/bin"
  """.trimIndent() + "\n" + TOOLS_RC

/**
 * bash's rcfile (BRCODE_RC): the same OSC 633;D command-end prompt marker as MKSHRC (KTD23) and the
 * `brcode` function. Rewritten on every app update; ~/.bashrc only sources it, so user edits survive.
 */
val BASHRC =
  """
  # BRcode bash profile. Rewritten on every app update; put your own settings in ~/.bashrc.
  # Prompt: the workspace name (pty.ts BRCODE_PROMPT_NAME) in green and the path inside it in blue; elsewhere the path.
  # /data/user/0 is a symlink to /data/data, so match the physical paths too (resolved once).
  [ -n "${'$'}BRCODE_WORKSPACE" ] && __bw=${'$'}(cd "${'$'}BRCODE_WORKSPACE" 2>/dev/null && pwd -P)
  __bh=${'$'}(cd "${'$'}HOME" 2>/dev/null && pwd -P)
  __brcode_ps1() {
    local w
    for w in "${'$'}BRCODE_WORKSPACE" "${'$'}__bw"; do
      if [ -n "${'$'}w" ] && [[ ${'$'}PWD/ == "${'$'}w"/* ]]; then __pn=${'$'}BRCODE_PROMPT_NAME __pd=${'$'}{PWD#"${'$'}w"}; return; fi
    done
    __pn= __pd=${'$'}{PWD/#"${'$'}HOME"/\~}; __pd=${'$'}{__pd/#"${'$'}__bh"/\~}
  }
  [[ ${'$'}PROMPT_COMMAND == *__brcode_ps1* ]] || PROMPT_COMMAND="__brcode_ps1${'$'}{PROMPT_COMMAND:+;${'$'}PROMPT_COMMAND}"
  PS1='\[\e]633;D\a\e[1;32m\]${'$'}{__pn}\[\e[1;34m\]${'$'}{__pd}\[\e[0m\] \${'$'} '
  alias ls='ls --color=auto' grep='grep --color=auto'
  brcode() { node "${'$'}{BRCODE_RC%/etc/bashrc}/bin/brcode-cli.js" "${'$'}@"; }
  BRCODE_BIN="${'$'}{BRCODE_RC%/etc/bashrc}/bin"
  """.trimIndent() + "\n" + TOOLS_RC

/** Written to HOME/.bashrc only when it is missing, so it never overwrites the user's file. */
val USER_BASHRC = "# BRcode: keep this line for the BRcode prompt and commands.\n[ -r \"${'$'}BRCODE_RC\" ] && . \"${'$'}BRCODE_RC\"\n"

/**
 * filesDir/bin: fixed names for executables shipped as jniLibs (`node` -> nativeLibraryDir/libnode.so)
 * plus the JS assets Node runs (sibling of `node`, see extHost.ts and extensions.ts).
 * SELinux checks the symlink target, so exec through it is allowed. Also writes filesDir/etc/mkshrc
 * and creates filesDir/home. Rebuilt when the install stamp changes; shared by Proc and Pty.
 */
fun prepareExecDirs(ctx: Context): File =
  synchronized(execLock) {
    val libDir = ctx.applicationInfo.nativeLibraryDir
    val bin = File(ctx.filesDir, "bin")
    File(ctx.filesDir, "home").mkdirs()
    // Made once: a mode that the user changed later stays.
    File(ctx.filesDir, "home/.ssh").let { if (it.mkdir()) Os.chmod(it.path, 0x1C0) } // 0700
    @Suppress("DEPRECATION")
    val installed = ctx.packageManager.getPackageInfo(ctx.packageName, 0).lastUpdateTime
    val stamp = execStamp(libDir, installed)
    val prefs = ctx.getSharedPreferences(PREFS, Context.MODE_PRIVATE)
    File(ctx.filesDir, "etc").mkdirs()
    FlavorSupport.refreshDns(ctx)
    if (!farmStale(prefs.getString(STAMP_KEY, null), stamp)) {
      return bin
    }
    bin.deleteRecursively()
    // Pre-jniLibs Node copy: SELinux refuses to exec it (execute_no_trans) and it is ~118 MB.
    File(ctx.filesDir, "node").deleteRecursively()
    bin.mkdirs()
    for ((name, target) in EXECUTABLES) {
      val lib = File(libDir, "lib$target.so")
      if (lib.exists()) {
        Os.symlink(lib.path, File(bin, name).path)
      }
    }
    for (asset in SCRIPTS) {
      try {
        ctx.assets.open(asset).use { input -> File(bin, asset).outputStream().use { input.copyTo(it) } }
      } catch (_: Exception) {
      }
    }
    File(ctx.filesDir, GIT_TEMPLATES).mkdirs()
    // full flavor only: symlink the loader and add its shell function; the play stub adds nothing.
    FlavorSupport.prepareLoader(ctx)
    val loaderRc = FlavorSupport.loaderRcLines(ctx.filesDir)
    File(ctx.filesDir, "etc/mkshrc").writeText(MKSHRC + loaderRc)
    File(ctx.filesDir, "etc/bashrc").writeText(BASHRC + loaderRc)
    File(ctx.filesDir, "etc/npm-env.sh").writeText(NPM_ENV)
    File(ctx.filesDir, "home/.bashrc").let { if (!it.exists()) it.writeText(USER_BASHRC) }
    writeCaBundle(File(ctx.filesDir, CA_BUNDLE))
    extractPython(ctx)
    // full flavor: musl 3.13 becomes the default python; play keeps the bionic one.
    FlavorSupport.prepareMusl(ctx)
    installPip(ctx.filesDir)
    extractNpm(ctx)
    prefs.edit().putString(STAMP_KEY, stamp).commit()
    bin
  }

/** OpenSSL CA file (SSL_CERT_FILE): Android names its store by the pre-1.0 subject hash, so CApath cannot use it. */
const val CA_BUNDLE = "etc/cacert.pem"

// ponytail: system CAs only; user-installed CAs (/data/misc/user/0/cacerts-added) are ignored.
private fun writeCaBundle(dest: File) {
  val certs = File("/system/etc/security/cacerts").listFiles()?.sortedBy { it.name } ?: return
  dest.writeText(certs.joinToString("") { runCatching { it.readText() }.getOrDefault("") + "\n" })
}

/**
 * filesDir/python is PYTHONHOME: the shared stdlib.zip plus this ABI's python-<abi>.zip (lib-dynload,
 * sysconfigdata), re-extracted when assets/python/stamp changes. dlopen from filesDir is allowed;
 * only exec is not, which is why the interpreter itself is libpython3_exec.so in nativeLibraryDir.
 */
private fun extractPython(ctx: Context) {
  val stamp =
    runCatching { ctx.assets.open("python/stamp").bufferedReader().use { it.readText().trim() } }.getOrNull() ?: return
  val home = File(ctx.filesDir, "python")
  val mark = File(home, ".stamp")
  if (mark.exists() && mark.readText() == stamp) {
    return
  }
  val abiZip =
    Build.SUPPORTED_ABIS.map { "python/python-$it.zip" }
      .firstOrNull { runCatching { ctx.assets.open(it).close() }.isSuccess } ?: return
  // ponytail: wipes pip-installed site-packages too; move them to a user dir when packages matter.
  home.deleteRecursively()
  for (asset in listOf("python/stdlib.zip", abiZip)) {
    ctx.assets.open(asset).use { unzipTo(it, home) }
  }
  mark.writeText(stamp)
}

/**
 * pip ready on first use (`pip`, `python -m pip`): unzips the stdlib's bundled pip wheel into the
 * user site-packages (PYTHONUSERBASE, see toolEnv), as `ensurepip --user` would. One pass per Python
 * version in PYTHONHOME (bionic 3.14, full's musl 3.13). Skipped when pip is already in the user site
 * (a user-upgraded pip is kept) or ships in the base site-packages. Returns false when no wheel is bundled.
 */
fun installPip(filesDir: File): Boolean {
  var found = false
  for (lib in File(filesDir, "python/lib").listFiles().orEmpty()) {
    val wheel =
      File(lib, "ensurepip/_bundled").listFiles()?.firstOrNull { it.name.startsWith("pip-") && it.name.endsWith(".whl") }
        ?: continue
    found = true
    // lib/python3.X/ensurepip/_bundled/pip-*.whl -> home/.local/lib/python3.X/site-packages
    val site = File(filesDir, "home/.local/lib/${lib.name}/site-packages")
    if (!File(site, "pip").isDirectory && !File(lib, "site-packages/pip").isDirectory) {
      wheel.inputStream().use { unzipTo(it, site) }
    }
  }
  return found
}

/** resolv.conf text for the musl resolver (full flavor, FlavorSupport.refreshDns). */
fun resolvConf(servers: List<String>): String = servers.joinToString("") { "nameserver $it\n" }

/** filesDir/npm/package is npm (assets/npm/npm.zip from scripts/fetch-android-npm.js), re-extracted when assets/npm/stamp changes. */
private fun extractNpm(ctx: Context) {
  val stamp =
    runCatching { ctx.assets.open("npm/stamp").bufferedReader().use { it.readText().trim() } }.getOrNull() ?: return
  val home = File(ctx.filesDir, "npm")
  val mark = File(home, ".stamp")
  if (mark.exists() && mark.readText() == stamp) {
    return
  }
  home.deleteRecursively()
  ctx.assets.open("npm/npm.zip").use { unzipTo(it, home) }
  mark.writeText(stamp)
}

/**
 * KTD25: assets/eh/dist.zip (scripts/build-eh.js --android) unzipped to filesDir/eh/dist when
 * assets/eh/stamp changes. Null when the APK ships no assets/eh (the legacy shim runs instead).
 * Throws when the extracted tree has no sidecar.js.
 */
fun extractEh(ctx: Context): File? =
  synchronized(execLock) {
    val stamp =
      runCatching { ctx.assets.open("eh/stamp").bufferedReader().use { it.readText().trim() } }.getOrNull()
        ?: return null
    val dist = File(ctx.filesDir, "eh/dist")
    val mark = File(dist, ".stamp")
    if (!(mark.exists() && mark.readText() == stamp)) {
      dist.deleteRecursively()
      ctx.assets.open("eh/dist.zip").use { unzipTo(it, dist) }
      mark.writeText(stamp)
    }
    val sidecar = File(dist, "sidecar.js")
    if (!sidecar.exists()) {
      throw IllegalStateException("missing ${sidecar.path}")
    }
    dist
  }

/** Extracts a zip stream under dest; an entry that would land outside dest throws. */
fun unzipTo(input: InputStream, dest: File) {
  val root = dest.canonicalFile
  ZipInputStream(input.buffered()).use { zip ->
    while (true) {
      val entry = zip.nextEntry ?: break
      val out = File(root, entry.name).canonicalFile
      require(out.path.startsWith(root.path + File.separator)) { "zip entry escapes: ${entry.name}" }
      if (entry.isDirectory) {
        out.mkdirs()
      } else {
        out.parentFile?.mkdirs()
        out.outputStream().use { zip.copyTo(it) }
      }
    }
  }
}

private val ENV_KEY = Regex("[A-Za-z_][A-Za-z0-9_]*")

/**
 * Bundled git (libgit.so, NO_CURL) for Proc and PTY children: no /etc/gitconfig, an empty template
 * dir instead of the missing /usr/share/git-core/templates, no pager or editor that would hang a pipe.
 */
fun gitEnv(filesDir: File): Map<String, String> =
  mapOf(
    "GIT_EXEC_PATH" to File(filesDir, "bin").path,
    "GIT_CONFIG_NOSYSTEM" to "1",
    "GIT_TEMPLATE_DIR" to File(filesDir, GIT_TEMPLATES).path,
    "GIT_PAGER" to "cat",
    "GIT_EDITOR" to "true",
    // The CA bundle written by prepareExecDirs: Android stores its CAs under old OpenSSL hash names.
    "GIT_SSL_CAINFO" to File(filesDir, CA_BUNDLE).path,
    "HOME" to File(filesDir, "home").path,
  )

const val GIT_TEMPLATES = "etc/git-templates"

/**
 * pip and npm settings for Proc and PTY children. User installs go to home/.local, not filesDir/python,
 * which extractPython wipes on a python stamp change. BRCODE_FLAVOR ("play" or "full") drives the
 * native-code block in the shell functions.
 */
fun toolEnv(filesDir: File, flavor: String): Map<String, String> {
  val local = File(filesDir, "home/.local").path
  // The full flavor runs musl programs only: npm installs the Linux musl builds of platform packages.
  val npmTarget = if (flavor == "full") mapOf("npm_config_os" to "linux", "npm_config_cpu" to npmCpu(System.getProperty("os.arch")), "npm_config_libc" to "musl") else emptyMap()
  return npmTarget + mapOf(
    "PYTHONUSERBASE" to local,
    "PIP_USER" to "1",
    "PIP_DISABLE_PIP_VERSION_CHECK" to "1",
    "BRCODE_FLAVOR" to flavor,
    "BRCODE_NPM" to File(filesDir, "npm/package").path,
    "npm_config_prefix" to local,
    "npm_config_cache" to File(filesDir, "home/.npm").path,
    // Terminal programs that open a login page run $BROWSER or xdg-open (see EXECUTABLES).
    "BROWSER" to File(filesDir, "bin/xdg-open").path,
    "npm_config_update_notifier" to "false",
    "npm_config_fund" to "false",
    "npm_config_audit" to "false",
    // Node packages (clipboardy, in gemini-cli) refuse to load on Android outside Termux.
    "TERMUX_VERSION" to TERMUX_COMPAT_VERSION,
  )
}

/** npm's cpu name for a JVM os.arch value. */
fun npmCpu(osArch: String?): String = if (osArch == "aarch64" || osArch == "arm64") "arm64" else "x64"

const val TERMUX_COMPAT_VERSION = "0.118.3"

/** "play" or "full": the native-code block in the shell functions keys on it. */
const val BUILD_FLAVOR = BuildConfig.FLAVOR

/**
 * Node children (sidecar, extension host, vsix-unpack downloads, terminal node): Node's happy
 * eyeballs gives each connect attempt 250 ms. The AVD has no IPv6 and its IPv4 connect is slower
 * than that, so dual-stack hosts (the Open VSX CDN) timed out; mobile data does the same.
 * ponytail: one fixed 2500 ms for every child; a setting if a network needs another value.
 * preload is filesDir/bin/brcode-node-preload.cjs (POSIX id calls, npm Linux musl), when present.
 */
fun nodeEnv(existing: String?, preload: String? = null): Map<String, String> {
  val options = existing?.takeIf { it.isNotBlank() }?.split(' ')?.filter { it.isNotEmpty() }.orEmpty()
  // A child of a child already carries both: no duplicates as the process tree nests.
  val added = listOfNotNull(preload?.let { "--require=$it" }, NODE_CONNECT_ATTEMPT).filter { it !in options }
  return mapOf("NODE_OPTIONS" to (options + added).joinToString(" "))
}

/** The Node preload path for nodeEnv, or null when this install has none. */
fun nodePreload(filesDir: File): String? = File(filesDir, "bin/$NODE_PRELOAD").takeIf { it.exists() }?.path

const val NODE_PRELOAD = "brcode-node-preload.cjs"

const val NODE_CONNECT_ATTEMPT = "--network-family-autoselection-attempt-timeout=2500"

private const val DEFAULT_SHELL = "/system/bin/sh"

/** PTY argv; argv[0] is the program to run. */
fun ptyArgv(shell: String, args: List<String>, strictShell: Boolean): Array<String> {
  val exists = shell.isNotBlank() && File(shell).exists()
  require(exists || !strictShell) { "shell not found: $shell" }
  // bash ships only for arm64; a missing shell falls back to the system mksh.
  return (listOf(if (exists) shell else DEFAULT_SHELL) + args).toTypedArray()
}

/** Child environment: the app's own env (ANDROID_*, BOOTCLASSPATH) overlaid with valid caller keys, minus unset. */
fun mergeEnv(base: Map<String, String>, overlay: Map<String, Any?>, unset: List<String> = emptyList()): Array<String> {
  val env = LinkedHashMap(base)
  for ((key, value) in overlay) {
    if (ENV_KEY.matches(key)) {
      env[key] = value?.toString() ?: ""
    }
  }
  env.keys.removeAll(unset.toSet())
  return env.map { (k, v) -> "$k=$v" }.toTypedArray()
}
