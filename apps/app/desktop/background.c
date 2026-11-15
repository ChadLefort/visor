#include <limits.h>
#include <mach-o/dyld.h>
#include <stdint.h>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>
#include <unistd.h>

// The login agent's program, named Visor so macOS lists the background item as Visor and not bun. It
// becomes the app's launcher beside it, which keeps the backend with the agent's arguments, so
// launchd watches the same process and macOS judges the backend as Visor.
int main(int argc, char **argv) {
    char path[PATH_MAX];
    uint32_t size = sizeof(path);
    char launcher[PATH_MAX];

    if (_NSGetExecutablePath(path, &size) != 0 || !realpath(path, launcher)) {
        fputs("Visor: could not find the app's launcher\n", stderr);
        return 1;
    }

    char *slash = strrchr(launcher, '/');

    if (!slash || (size_t)(slash - launcher) + sizeof("/launcher") > sizeof(launcher)) {
        fputs("Visor: could not find the app's launcher\n", stderr);
        return 1;
    }

    strcpy(slash + 1, "launcher");

    char **arguments = calloc((size_t)argc + 2, sizeof(char *));

    if (!arguments) {
        fputs("Visor: could not start the backend\n", stderr);
        return 1;
    }

    arguments[0] = launcher;
    arguments[1] = "--backend";

    for (int index = 1; index < argc; index++) {
        arguments[index + 1] = argv[index];
    }

    execv(launcher, arguments);
    perror("Visor: could not start the backend");

    return 1;
}
