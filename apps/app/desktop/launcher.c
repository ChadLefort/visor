#ifdef __linux__
#define _GNU_SOURCE
#endif

#include <errno.h>
#ifdef __APPLE__
#include <mach-o/dyld.h>
#endif
#include <signal.h>
#include <stdint.h>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>
#include <sys/time.h>
#include <sys/wait.h>
#include <unistd.h>

static void fail(const char *operation) {
    perror(operation);
    exit(1);
}

static void pending_signal(int signal) {
    (void)signal;
}

static char *environment(const char *name, const char *value) {
    char *entry = NULL;

    if (asprintf(&entry, "%s=%s", name, value) < 0) {
        fail("launcher: environment allocation");
    }

    return entry;
}

// The launcher's own path with links resolved, so the app's folder is found wherever it lives.
static char *executable_path(void) {
#ifdef __APPLE__
    uint32_t executable_size = 0;
    _NSGetExecutablePath(NULL, &executable_size);
    char *executable = malloc(executable_size);

    if (executable == NULL) {
        fail("launcher: executable allocation");
    }

    if (_NSGetExecutablePath(executable, &executable_size) != 0) {
        free(executable);
        fprintf(stderr, "launcher: executable path changed\n");
        exit(1);
    }

    char *resolved = realpath(executable, NULL);
    free(executable);

    return resolved;
#else
    return realpath("/proc/self/exe", NULL);
#endif
}

// Copies of desktop/identity.ts, which C can't import; identity.test.ts checks they match.
#define BUNDLE_ID "dev.visor.desktop"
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

int main(void) {
    // The launch's start, which the app's code reports its first window frame against.
    struct timeval launched;
    gettimeofday(&launched, NULL);

    sigset_t signals;
    sigset_t child_mask;
    const int forwarded[] = {SIGINT, SIGTERM, SIGHUP};
    struct sigaction action = {0};

    sigemptyset(&signals);
    sigaddset(&signals, SIGCHLD);

    for (size_t index = 0; index < sizeof(forwarded) / sizeof(forwarded[0]); index++) {
        sigaddset(&signals, forwarded[index]);
    }

    if (sigprocmask(SIG_BLOCK, &signals, &child_mask) < 0) {
        fail("launcher: block signals");
    }

    action.sa_handler = pending_signal;
    sigemptyset(&action.sa_mask);

    // Darwin needs a handler for blocked SIGCHLD to remain pending for sigwait.
    if (sigaction(SIGCHLD, &action, NULL) < 0) {
        fail("launcher: reset SIGCHLD");
    }

    for (size_t index = 0; index < sizeof(forwarded) / sizeof(forwarded[0]); index++) {
        if (sigaction(forwarded[index], &action, NULL) < 0) {
            fail("launcher: reset signal");
        }
    }

    char *bin = executable_path();

    if (bin == NULL) {
        fail("launcher: resolve executable");
    }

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
    pid_t child = fork();

    if (child < 0) {
        fail("launcher: fork");
    }

    if (child == 0) {
        action.sa_handler = SIG_DFL;

        if (sigaction(SIGCHLD, &action, NULL) < 0) {
            perror("launcher: reset child SIGCHLD");
            _exit(126);
        }

        for (size_t index = 0; index < sizeof(forwarded) / sizeof(forwarded[0]); index++) {
            if (sigaction(forwarded[index], &action, NULL) < 0) {
                perror("launcher: reset child signal");
                _exit(126);
            }

            sigdelset(&child_mask, forwarded[index]);
        }

        sigdelset(&child_mask, SIGCHLD);

        if (sigprocmask(SIG_SETMASK, &child_mask, NULL) < 0) {
            perror("launcher: unblock child signals");
            _exit(126);
        }

        execve(bun, arguments, environment_values);
        int error = errno;
        perror("launcher: exec Bun");
        _exit(error == ENOENT ? 127 : 126);
    }

    // Keep signals blocked through reaping so no forwarded signal can target a reused PID.
    for (;;) {
        int status = 0;
        pid_t result = waitpid(child, &status, WNOHANG);

        if (result == child) {
            if (WIFEXITED(status)) {
                return WEXITSTATUS(status);
            }

            if (WIFSIGNALED(status)) {
                return 128 + WTERMSIG(status);
            }
        }

        if (result < 0) {
            if (errno == EINTR) {
                continue;
            }

            if (errno == ECHILD) {
                perror("launcher: child ownership lost");
                return 1;
            }

            perror("launcher: waitpid");
            continue;
        }

        int received = 0;
        int error = sigwait(&signals, &received);

        if (error != 0) {
            errno = error;
            perror("launcher: sigwait");
            continue;
        }

        if (received != SIGCHLD && kill(child, received) < 0 && errno != ESRCH) {
            perror("launcher: forward signal");
        }
    }
}
