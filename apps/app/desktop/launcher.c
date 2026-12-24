#ifdef __linux__
#define _GNU_SOURCE
#endif

#include "backend-keeper.h"

static char *environment(const char *name, const char *value) {
    char *entry = NULL;

    if (asprintf(&entry, "%s=%s", name, value) < 0) {
        fail("launcher: environment allocation");
    }

    return entry;
}

// A copy of desktop/identity.ts, which C can't import; identity.test.ts checks it matches.
#define SYSTEM_PATH "/usr/bin:/bin:/usr/sbin:/sbin"

// Where the package manager puts the owner's command-line tools.
#ifdef __APPLE__
#define PACKAGE_BIN "/opt/homebrew/bin"
#else
#define PACKAGE_BIN "/home/linuxbrew/.linuxbrew/bin"
#endif

#ifdef __linux__
// What a desktop session hands its apps: the display, the session bus and where to find both.
static const char *const SESSION_VARIABLES[] = {
    "DISPLAY", "WAYLAND_DISPLAY", "XAUTHORITY", "XDG_RUNTIME_DIR", "DBUS_SESSION_BUS_ADDRESS",
    "XDG_SESSION_TYPE", "XDG_CURRENT_DESKTOP", "XDG_DATA_DIRS",
};
#endif

int main(int argc, char **argv) {
    // The launch's start, which the app's code reports its first window frame against.
    struct timeval launched;
    gettimeofday(&launched, NULL);

#ifdef __APPLE__
    int kept = keep_backend_when_asked(argc, argv);

    if (kept >= 0) {
        return kept;
    }
#else
    (void)argc;
    (void)argv;
#endif

    char *bin = executable_path();

    if (bin == NULL) {
        fail("launcher: resolve executable");
    }

    signal_plan plan = block_signals();

    char *separator = strrchr(bin, '/');

    if (separator == NULL || separator == bin) {
        fprintf(stderr, "launcher: invalid executable directory\n");
        return 1;
    }

    *separator = '\0';

    if (chdir(bin) < 0) {
        fail("launcher: working directory");
    }

    const char *home = getenv("HOME");
    const char *temporary = getenv("TMPDIR");

    if (home == NULL || home[0] == '\0') {
        fprintf(stderr, "launcher: HOME is required\n");
        return 1;
    }

    char *bun = NULL;
    char *script = NULL;
    char *path = NULL;
    char *launcher_pid = NULL;
    char *launched_at = NULL;

    if (asprintf(&bun, "%s/bun", bin) < 0 ||
        asprintf(&script, "%s/../Resources/main.js", bin) < 0 ||
        asprintf(&path, "%s:" PACKAGE_BIN ":%s/.local/bin:%s/.bun/bin:" SYSTEM_PATH, bin, home, home) < 0 ||
        asprintf(&launcher_pid, "%ld", (long)getpid()) < 0 ||
        asprintf(&launched_at, "%lld", (long long)launched.tv_sec * 1000 + launched.tv_usec / 1000) < 0) {
        fail("launcher: path allocation");
    }

    char *environment_values[24] = {NULL};
    size_t count = 0;

    environment_values[count++] = environment("HOME", home);
    environment_values[count++] = environment("PATH", path);
    environment_values[count++] =
        environment("TMPDIR", temporary != NULL && temporary[0] != '\0' ? temporary : "/tmp");
    environment_values[count++] = "LANG=en_US.UTF-8";
    environment_values[count++] = environment("ELECTROBUN_LAUNCHER_PID", launcher_pid);
    environment_values[count++] = environment("VISOR_LAUNCHED_AT_MS", launched_at);

#ifdef __APPLE__
    const char *service = getenv("XPC_SERVICE_NAME");

    environment_values[count++] = "__CFBundleIdentifier=" BUNDLE_ID;
    environment_values[count++] = environment("XPC_SERVICE_NAME", service != NULL ? service : "");
#else
    char *preload = NULL;

    // CEF has to be loaded before anything else in the process, as Electrobun's launcher does it.
    if (asprintf(&preload, "%s/libcef.so:%s/libvk_swiftshader.so", bin, bin) < 0) {
        fail("launcher: preload allocation");
    }

    environment_values[count++] = environment("LD_PRELOAD", preload);

    for (size_t index = 0; index < sizeof(SESSION_VARIABLES) / sizeof(SESSION_VARIABLES[0]); index++) {
        const char *value = getenv(SESSION_VARIABLES[index]);

        if (value != NULL && value[0] != '\0') {
            environment_values[count++] = environment(SESSION_VARIABLES[index], value);
        }
    }
#endif

    char *arguments[] = {bun, "--no-env-file", script, NULL};

    return exit_code(run_child(bun, arguments, environment_values, &plan.waited,
                               plan.child_mask, plan.forwarded, 3));
}
