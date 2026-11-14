#include <limits.h>
#include <mach-o/dyld.h>
#include <stdint.h>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>
#include <unistd.h>

// The login agent's program, named Visor so macOS lists the background item as Visor and not bun. It
// becomes the bundled bun beside it with the agent's arguments, so launchd watches the same process.
int main(int argc, char **argv) {
    (void)argc;

    char path[PATH_MAX];
    uint32_t size = sizeof(path);
    char runtime[PATH_MAX];

    if (_NSGetExecutablePath(path, &size) != 0 || !realpath(path, runtime)) {
        fputs("Visor: could not find the app's runtime\n", stderr);
        return 1;
    }

    char *slash = strrchr(runtime, '/');

    if (!slash || (size_t)(slash - runtime) + sizeof("/bun") > sizeof(runtime)) {
        fputs("Visor: could not find the app's runtime\n", stderr);
        return 1;
    }

    strcpy(slash + 1, "bun");
    argv[0] = runtime;
    execv(runtime, argv);
    perror("Visor: could not start the backend");

    return 1;
}
