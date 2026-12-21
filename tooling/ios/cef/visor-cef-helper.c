#include <dlfcn.h>
#include <libgen.h>
#include <mach-o/dyld.h>
#include <stdio.h>
#include <stdlib.h>

#include "include/capi/cef_app_capi.h"
#include "include/cef_api_hash.h"

typedef const char* (*cef_api_hash_fn)(int version, int entry);
typedef int (*cef_execute_process_fn)(
    const cef_main_args_t* args,
    cef_app_t* application,
    void* windows_sandbox_info);

int main(int argc, char* argv[]) {
  uint32_t size = 0;
  _NSGetExecutablePath(NULL, &size);
  char* exe = (char*)malloc(size + 1);
  if (!exe || _NSGetExecutablePath(exe, &size) != 0) return 1;

  // Contents/Frameworks/VisorMac Helper (...).app/Contents/MacOS/VisorMac Helper (...)
  // -> Contents/Frameworks/Chromium Embedded Framework.framework/Chromium Embedded Framework
  char* dir = dirname(exe);
  char path[4096];
  snprintf(
      path,
      sizeof(path),
      "%s/../../../Chromium Embedded Framework.framework/Chromium Embedded Framework",
      dir);
  free(exe);

  void* handle = dlopen(path, RTLD_LAZY | RTLD_LOCAL | RTLD_FIRST);
  if (!handle) {
    fprintf(stderr, "Visor CEF helper dlopen failed: %s\n", dlerror());
    return 1;
  }

  cef_api_hash_fn api_hash = (cef_api_hash_fn)dlsym(handle, "cef_api_hash");
  cef_execute_process_fn exec_proc = (cef_execute_process_fn)dlsym(handle, "cef_execute_process");
  if (!api_hash || !exec_proc) {
    fprintf(stderr, "Visor CEF helper dlsym failed\n");
    return 1;
  }

  api_hash(CEF_API_VERSION, 0);

  cef_main_args_t main_args = {argc, argv};
  return exec_proc(&main_args, NULL, NULL);
}
