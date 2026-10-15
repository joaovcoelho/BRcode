/*
 * Copyright (c) 2025 João Vitor Coelho
 * Licensed under the Business Source License 1.1 (BSL 1.1).
 * See LICENSE file for details.
 */

// PTY spawn/resize/waitFor for com.brcode.app.Pty. Derived from Termux
// terminal-emulator termux.c (Apache-2.0, see NOTICE.txt).

#include <dirent.h>
#include <errno.h>
#include <fcntl.h>
#include <jni.h>
#include <signal.h>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>
#include <sys/ioctl.h>
#include <sys/wait.h>
#include <termios.h>
#include <unistd.h>

#include <string>
#include <vector>

namespace {

int throwIo(JNIEnv *env, const char *what) {
  char msg[256];
  snprintf(msg, sizeof msg, "%s: %s", what, strerror(errno));
  env->ThrowNew(env->FindClass("java/io/IOException"), msg);
  return -1;
}

std::vector<std::string> strings(JNIEnv *env, jobjectArray arr) {
  std::vector<std::string> out;
  if (arr == nullptr) {
    return out;
  }
  jsize n = env->GetArrayLength(arr);
  for (jsize i = 0; i < n; i++) {
    auto js = static_cast<jstring>(env->GetObjectArrayElement(arr, i));
    const char *c = env->GetStringUTFChars(js, nullptr);
    out.emplace_back(c);
    env->ReleaseStringUTFChars(js, c);
    env->DeleteLocalRef(js);
  }
  return out;
}

std::vector<char *> cptrs(std::vector<std::string> &v) {
  std::vector<char *> out;
  for (auto &s : v) {
    out.push_back(s.data());
  }
  out.push_back(nullptr);
  return out;
}

}  // namespace

extern "C" JNIEXPORT jint JNICALL Java_com_brcode_app_Pty_spawn(
    JNIEnv *env, jclass, jstring jcmd, jstring jcwd, jobjectArray jargv,
    jobjectArray jenvp, jintArray jpid, jint rows, jint cols) {
  // Everything the child needs is copied before fork: only async-signal-safe calls after it.
  std::vector<std::string> argvS = strings(env, jargv);
  std::vector<std::string> envS = strings(env, jenvp);
  std::vector<char *> argv = cptrs(argvS);
  std::vector<char *> envp = cptrs(envS);
  const char *cmdC = env->GetStringUTFChars(jcmd, nullptr);
  const char *cwdC = env->GetStringUTFChars(jcwd, nullptr);
  std::string cmd(cmdC), cwd(cwdC);
  env->ReleaseStringUTFChars(jcmd, cmdC);
  env->ReleaseStringUTFChars(jcwd, cwdC);

  int ptm = open("/dev/ptmx", O_RDWR | O_CLOEXEC);
  if (ptm < 0) {
    return throwIo(env, "open /dev/ptmx");
  }
  char devname[64];
  if (grantpt(ptm) || unlockpt(ptm) || ptsname_r(ptm, devname, sizeof devname)) {
    close(ptm);
    return throwIo(env, "pty setup");
  }
  struct termios tios;
  tcgetattr(ptm, &tios);
  tios.c_iflag |= IUTF8;
  tios.c_iflag &= ~(IXON | IXOFF);
  tcsetattr(ptm, TCSANOW, &tios);
  struct winsize sz = {static_cast<unsigned short>(rows), static_cast<unsigned short>(cols), 0, 0};
  ioctl(ptm, TIOCSWINSZ, &sz);

  pid_t pid = fork();
  if (pid < 0) {
    close(ptm);
    return throwIo(env, "fork");
  }
  if (pid > 0) {
    jint p = pid;
    env->SetIntArrayRegion(jpid, 0, 1, &p);
    return ptm;
  }

  // Child. ART blocks signals and ignores some; the shell needs defaults (SIGINT from ^C).
  sigset_t all;
  sigfillset(&all);
  sigprocmask(SIG_UNBLOCK, &all, nullptr);
  for (int s = 1; s < NSIG; s++) {
    signal(s, SIG_DFL);
  }
  close(ptm);
  setsid();
  int pts = open(devname, O_RDWR);
  if (pts < 0) {
    _exit(127);
  }
  dup2(pts, 0);
  dup2(pts, 1);
  dup2(pts, 2);
  DIR *self = opendir("/proc/self/fd");
  if (self != nullptr) {
    int selfFd = dirfd(self);
    struct dirent *e;
    while ((e = readdir(self)) != nullptr) {
      int fd = atoi(e->d_name);
      if (fd > 2 && fd != selfFd) {
        close(fd);
      }
    }
    closedir(self);
  }
  clearenv();
  for (char *kv : envp) {
    if (kv != nullptr) {
      putenv(kv);
    }
  }
  if (chdir(cwd.c_str()) != 0) {
    dprintf(2, "chdir(%s): %s\n", cwd.c_str(), strerror(errno));
  }
  execvp(cmd.c_str(), argv.data());
  dprintf(2, "exec(%s): %s\n", cmd.c_str(), strerror(errno));
  _exit(127);
}

extern "C" JNIEXPORT void JNICALL Java_com_brcode_app_Pty_resize(JNIEnv *, jclass, jint fd,
                                                                 jint rows, jint cols) {
  struct winsize sz = {static_cast<unsigned short>(rows), static_cast<unsigned short>(cols), 0, 0};
  ioctl(fd, TIOCSWINSZ, &sz);
}

/** Blocks until pid exits: exit status, or 128 + signal number. */
extern "C" JNIEXPORT jint JNICALL Java_com_brcode_app_Pty_waitFor(JNIEnv *, jclass, jint pid) {
  int status = 0;
  while (waitpid(pid, &status, 0) < 0) {
    if (errno != EINTR) {
      return -1;
    }
  }
  if (WIFEXITED(status)) {
    return WEXITSTATUS(status);
  }
  if (WIFSIGNALED(status)) {
    return 128 + WTERMSIG(status);
  }
  return 0;
}
