#include <CoreFoundation/CoreFoundation.h>
#include <limits.h>
#include <mach-o/dyld.h>
#include <stdint.h>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>
#include <unistd.h>

// The login agent's program, named Visor so macOS lists the background item as Visor and not bun. It
// becomes the app's main executable beside it, which keeps the backend with the agent's arguments, so
// launchd watches the same process and macOS judges the backend as Visor.
int main(int argc, char **argv) {
    char path[PATH_MAX];
    uint32_t size = sizeof(path);
    char keeper[PATH_MAX];
    char name[NAME_MAX + 1];
    CFTypeRef executable =
        CFBundleGetValueForInfoDictionaryKey(CFBundleGetMainBundle(), kCFBundleExecutableKey);

    if (_NSGetExecutablePath(path, &size) != 0 || !realpath(path, keeper) || !executable ||
        CFGetTypeID(executable) != CFStringGetTypeID() ||
        !CFStringGetCString(executable, name, sizeof(name), kCFStringEncodingUTF8)) {
        fputs("Visor: could not find the app's main executable\n", stderr);
        return 1;
    }

    char *slash = strrchr(keeper, '/');

    if (!slash || (size_t)(slash - keeper) + 1 + strlen(name) + 1 > sizeof(keeper)) {
        fputs("Visor: could not find the app's main executable\n", stderr);
        return 1;
    }

    strcpy(slash + 1, name);

    char **arguments = calloc((size_t)argc + 2, sizeof(char *));

    if (!arguments) {
        fputs("Visor: could not start the backend\n", stderr);
        return 1;
    }

    arguments[0] = keeper;
    arguments[1] = "--backend";

    for (int index = 1; index < argc; index++) {
        arguments[index + 1] = argv[index];
    }

    execv(keeper, arguments);
    perror("Visor: could not start the backend");

    return 1;
}
