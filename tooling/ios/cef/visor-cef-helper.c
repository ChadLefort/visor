#include <dlfcn.h>
#include <libgen.h>
#include <mach-o/dyld.h>
#include <stdio.h>
#include <stdlib.h>

#include "include/capi/cef_app_capi.h"
#include "include/cef_api_hash.h"
#include "include/cef_sandbox_mac.h"

typedef const char* (*cef_api_hash_fn)(int version, int entry);
typedef int (*cef_execute_process_fn)(
    const cef_main_args_t* args,
    cef_app_t* application,
    void* windows_sandbox_info);

static void* open_library(const char* helper_dir, const char* name) {
  char path[4096];
  snprintf(path, sizeof(path), "%s/../../../Chromium Embedded Framework.framework/%s", helper_dir, name);
  void* handle = dlopen(path, RTLD_LAZY | RTLD_LOCAL | RTLD_FIRST);
  if (!handle) fprintf(stderr, "Visor CEF helper dlopen failed: %s\n", dlerror());
  return handle;
}

int main(int argc, char* argv[]) {
  uint32_t size = 0;
  _NSGetExecutablePath(NULL, &size);
  char* exe = (char*)malloc(size + 1);
  if (!exe || _NSGetExecutablePath(exe, &size) != 0) return 1;

  // Contents/Frameworks/VisorMac Helper (...).app/Contents/MacOS/VisorMac Helper (...)
  // -> Contents/Frameworks/Chromium Embedded Framework.framework/Chromium Embedded Framework
  char* dir = dirname(exe);

  // CEF wants the process sandboxed before the framework loads (cef_scoped_sandbox_context_mac.mm).
  void* sandbox_library = open_library(dir, "Libraries/libcef_sandbox.dylib");
  if (!sandbox_library) return 1;
  __typeof__(&cef_sandbox_initialize) sandbox_initialize =
      (__typeof__(&cef_sandbox_initialize))dlsym(sandbox_library, "cef_sandbox_initialize");
  __typeof__(&cef_sandbox_destroy) sandbox_destroy =
      (__typeof__(&cef_sandbox_destroy))dlsym(sandbox_library, "cef_sandbox_destroy");
  void* sandbox = sandbox_initialize && sandbox_destroy ? sandbox_initialize(argc, argv) : NULL;
  if (!sandbox) {
    fprintf(stderr, "Visor CEF helper can't start its sandbox\n");
    return 1;
  }

  void* handle = open_library(dir, "Chromium Embedded Framework");
  free(exe);
  if (!handle) return 1;

  cef_api_hash_fn api_hash = (cef_api_hash_fn)dlsym(handle, "cef_api_hash");
  cef_execute_process_fn exec_proc = (cef_execute_process_fn)dlsym(handle, "cef_execute_process");
  if (!api_hash || !exec_proc) {
    fprintf(stderr, "Visor CEF helper dlsym failed\n");
    return 1;
  }

  api_hash(CEF_API_VERSION, 0);

  cef_main_args_t main_args = {argc, argv};
  int code = exec_proc(&main_args, NULL, NULL);
  sandbox_destroy(sandbox);
  return code;
}
