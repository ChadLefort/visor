#ifdef __linux__
#define _GNU_SOURCE
#endif

#include <errno.h>
#ifdef __APPLE__
#include <mach-o/dyld.h>
#include <spawn.h>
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

// The launcher's own path with links resolved, so the app's directory is found wherever it lives.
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

#ifdef __APPLE__
extern char **environ;

// Private, as Chromium uses it: a process that disclaims responsibility is judged as itself by
// macOS's privacy checks, and its children as it, rather than as the app that started it. Weak, so
// a macOS without it still opens the app.
int responsibility_spawnattrs_setdisclaim(posix_spawnattr_t *attributes, int disclaim)
    __attribute__((weak_import));

// `launcher --backend <Bun's arguments>` keeps the backend: it runs the bundled Bun with them as its
// child and stays its parent. Local Network privacy, Full Disk Access and Accessibility judge a
// process by the one responsible for it, and a backend the app spawned is the app instance's: once
// that instance quits it's judged as the bare bun and loses them. This process runs the app's own
// main executable and is responsible for itself, so for as long as the backend runs it's judged as
// Visor, with Visor's permissions, whether or not a window is open.
#define BACKEND "--backend"
#define BACKEND_DISCLAIMED "--backend-disclaimed"

// Replaces this process with itself, responsible for itself; started by launchd it already is,
// and this is harmless. Returns only when that fails, and the backend then runs as before.
static void disclaim(char *self, char **argv) {
    posix_spawnattr_t attributes;

    argv[1] = BACKEND_DISCLAIMED;

    if (responsibility_spawnattrs_setdisclaim == NULL || posix_spawnattr_init(&attributes) != 0 ||
        posix_spawnattr_setflags(&attributes, POSIX_SPAWN_SETEXEC) != 0 ||
        responsibility_spawnattrs_setdisclaim(&attributes, 1) != 0) {
        fputs("launcher: could not disclaim the backend\n", stderr);
        return;
    }

    errno = posix_spawn(NULL, self, NULL, &attributes, argv, environ);
    perror("launcher: disclaim the backend");
}
#endif

#ifdef __linux__
// What a desktop session hands its apps: the display, the session bus and where to find both.
static const char *const SESSION_VARIABLES[] = {
    "DISPLAY", "WAYLAND_DISPLAY", "XAUTHORITY", "XDG_RUNTIME_DIR", "DBUS_SESSION_BUS_ADDRESS",
    "XDG_SESSION_TYPE", "XDG_CURRENT_DESKTOP", "XDG_DATA_DIRS",
};
#endif

// Runs `program` as this process's child with the forwarded signals unblocked there, forwards them
// to it, and returns its wait status once it ends. Signals stay blocked through reaping so no
// forwarded signal can target a reused PID.
static int run_child(char *program, char **arguments, char **environment, const sigset_t *signals,
                     sigset_t child_mask, const int *forwarded, size_t forwarded_count) {
    struct sigaction action = {0};
    pid_t child = fork();

    if (child < 0) {
        fail("launcher: fork");
    }

    if (child == 0) {
        action.sa_handler = SIG_DFL;
        sigemptyset(&action.sa_mask);

        if (sigaction(SIGCHLD, &action, NULL) < 0) {
            perror("launcher: reset child SIGCHLD");
            _exit(126);
        }

        for (size_t index = 0; index < forwarded_count; index++) {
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

        execve(program, arguments, environment);
        int error = errno;
        perror("launcher: exec Bun");
        _exit(error == ENOENT ? 127 : 126);
    }

    for (;;) {
        int status = 0;
        pid_t result = waitpid(child, &status, WNOHANG);

        if (result == child && (WIFEXITED(status) || WIFSIGNALED(status))) {
            return status;
        }

        if (result < 0) {
            if (errno == EINTR) {
                continue;
            }

            if (errno == ECHILD) {
                perror("launcher: child ownership lost");
                return 1 << 8;
            }

            perror("launcher: waitpid");
            continue;
        }

        int received = 0;
        int error = sigwait(signals, &received);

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

static int exit_code(int status) {
    return WIFSIGNALED(status) ? 128 + WTERMSIG(status) : WEXITSTATUS(status);
}

#ifdef __APPLE__
// launchd names the job it started in XPC_SERVICE_NAME; login-agent.ts gives the agent this label.
#define LOGIN_AGENT BUNDLE_ID ".backend"

// Asked before the backend starts: the app's keeper is the app's child until the app quits, and
// launchd's from then on.
static int started_by_login_agent(void) {
    const char *service = getenv("XPC_SERVICE_NAME");

    return getppid() == 1 || (service != NULL && strcmp(service, LOGIN_AGENT) == 0);
}

static int ends_with(const char *text, const char *suffix) {
    size_t text_length = strlen(text);
    size_t suffix_length = strlen(suffix);

    return text_length >= suffix_length &&
           strcmp(text + text_length - suffix_length, suffix) == 0;
}

// Ends as the backend did, with its exit code. For the login agent a backend ended by a signal ends
// this by the same one, since launchd brings the agent back only after a crash signal. The app reads
// no status, and a crash raised here would only add a crash report under Visor's own name.
static int keep_backend(const char *bin, int argc, char **argv, const sigset_t *signals,
                        sigset_t child_mask, const int *forwarded, size_t forwarded_count) {
    char *program = NULL;
    char **arguments = calloc((size_t)argc, sizeof(char *));
    int bun_script = argc > 2 && strcmp(argv[2], "--no-env-file") == 0;
    int start = 2;

    if (arguments == NULL) {
        fail("launcher: backend allocation");
    }

    // A login agent written before the AOT backend still passes `--no-env-file .../shared-backend.js`;
    // forward its remaining flags to the bundled backend executable once the script is gone.
    if (bun_script && argc > 3 && ends_with(argv[3], "/server/shared-backend.js") &&
        access(argv[3], F_OK) != 0) {
        bun_script = 0;
        start = 4;
    }

    if (asprintf(&program, "%s/%s", bin, bun_script ? "bun" : "visor-backend") < 0) {
        fail("launcher: backend allocation");
    }

    arguments[0] = program;

    for (int index = start; index < argc; index++) {
        arguments[index - start + 1] = argv[index];
    }

    int agent = started_by_login_agent();
    int status =
        run_child(program, arguments, environ, signals, child_mask, forwarded, forwarded_count);

    if (WIFSIGNALED(status) && agent) {
        signal(WTERMSIG(status), SIG_DFL);
        sigprocmask(SIG_SETMASK, &child_mask, NULL);
        raise(WTERMSIG(status));
    }

    return exit_code(status);
}
#endif

int main(int argc, char **argv) {
    // The launch's start, which the app's code reports its first window frame against.
    struct timeval launched;
    gettimeofday(&launched, NULL);

    char *bin = executable_path();

    if (bin == NULL) {
        fail("launcher: resolve executable");
    }

#ifdef __APPLE__
    if (argc > 1 && strcmp(argv[1], BACKEND) == 0) {
        disclaim(bin, argv);
    }

    int keeping = argc > 1 && strcmp(argv[1], BACKEND_DISCLAIMED) == 0;
#else
    (void)argc;
    (void)argv;
#endif

    sigset_t signals;
    sigset_t child_mask;
    const int forwarded[] = {SIGINT, SIGTERM, SIGHUP};
    const size_t forwarded_count = sizeof(forwarded) / sizeof(forwarded[0]);
    struct sigaction action = {0};

    sigemptyset(&signals);
    sigaddset(&signals, SIGCHLD);

    for (size_t index = 0; index < forwarded_count; index++) {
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

    for (size_t index = 0; index < forwarded_count; index++) {
        if (sigaction(forwarded[index], &action, NULL) < 0) {
            fail("launcher: reset signal");
        }
    }

    char *separator = strrchr(bin, '/');

    if (separator == NULL || separator == bin) {
        fprintf(stderr, "launcher: invalid executable directory\n");
        return 1;
    }

    *separator = '\0';

#ifdef __APPLE__
    // The backend keeps the working directory and environment it was started with.
    if (keeping) {
        return keep_backend(bin, argc, argv, &signals, child_mask, forwarded, forwarded_count);
    }
#endif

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

    return exit_code(run_child(bun, arguments, environment_values, &signals, child_mask, forwarded,
                               forwarded_count));
}
