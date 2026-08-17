#include "NativeBRCore.h"

namespace facebook::react {

NativeBRCore::NativeBRCore(std::shared_ptr<CallInvoker> jsInvoker)
    : NativeBRCoreCxxSpec(std::move(jsInvoker)) {}

std::string NativeBRCore::getArchitecture(jsi::Runtime& /*rt*/) {
#if defined(__aarch64__)
  return "arm64-v8a";
#elif defined(__arm__)
  return "armeabi-v7a";
#elif defined(__x86_64__)
  return "x86_64";
#elif defined(__i386__)
  return "x86";
#else
  return "unknown";
#endif
}

} // namespace facebook::react
