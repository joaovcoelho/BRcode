#pragma once

#include <AppSpecsJSI.h>

#include <memory>
#include <string>

namespace facebook::react {

class NativeBRCore : public NativeBRCoreCxxSpec<NativeBRCore> {
 public:
  NativeBRCore(std::shared_ptr<CallInvoker> jsInvoker);

  std::string getArchitecture(jsi::Runtime& rt);
};

} // namespace facebook::react
