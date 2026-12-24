#ifndef VISOR_BACKEND_KEEPER_H
#define VISOR_BACKEND_KEEPER_H

#include <errno.h>
#ifdef __APPLE__
#include <mach-o/dyld.h>
#include <spawn.h>
#endif
#include <signal.h>
#include <stddef.h>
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

// Copies of desktop-runtime.ts, which C can't import; identity.test.ts checks they match.
#define BUNDLE_ID "dev.visor.desktop"
#define BACKEND_PROGRAM "Resources/app/server/visor-backend.aot"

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

typedef struct {
    sigset_t waited;
    sigset_t child_mask;
    int forwarded[3];
} signal_plan;

static signal_plan block_signals(void) {
    signal_plan plan = {.forwarded = {SIGINT, SIGTERM, SIGHUP}};
    struct sigaction action = {0};

    sigemptyset(&plan.waited);
    sigaddset(&plan.waited, SIGCHLD);

    for (size_t index = 0; index < 3; index++) {
        sigaddset(&plan.waited, plan.forwarded[index]);
    }

    if (sigprocmask(SIG_BLOCK, &plan.waited, &plan.child_mask) < 0) {
        fail("launcher: block signals");
    }

    action.sa_handler = pending_signal;
    sigemptyset(&action.sa_mask);

    // Darwin needs a handler for blocked SIGCHLD to remain pending for sigwait.
    if (sigaction(SIGCHLD, &action, NULL) < 0) {
        fail("launcher: reset SIGCHLD");
    }

    for (size_t index = 0; index < 3; index++) {
        if (sigaction(plan.forwarded[index], &action, NULL) < 0) {
            fail("launcher: reset signal");
        }
    }

    return plan;
}

#ifdef __APPLE__
extern char **environ;

// Private, as Chromium uses it: a process that disclaims responsibility is judged as itself by
// macOS's privacy checks, and its children as it, rather than as the app that started it. Weak, so
// a macOS without it still opens the app.
int responsibility_spawnattrs_setdisclaim(posix_spawnattr_t *attributes, int disclaim)
    __attribute__((weak_import));

// The app's main executable with `--backend <Bun's arguments>` keeps the backend: it runs the
// bundled Bun with them as its child and stays its parent. Local Network privacy, Full Disk Access and Accessibility judge a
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

// launchd names the job it started in XPC_SERVICE_NAME; login-agent.ts gives the agent this label.
#define LOGIN_AGENT BUNDLE_ID ".backend"

// Asked before the backend starts: the app's keeper is the app's child until the app quits, and
// launchd's from then on.
static int started_by_login_agent(void) {
    const char *service = getenv("XPC_SERVICE_NAME");

    return getppid() == 1 || (service != NULL && strcmp(service, LOGIN_AGENT) == 0);
}

// Ends as the backend did, with its exit code. For the login agent a backend ended by a signal ends
// this by the same one, since launchd brings the agent back only after a crash signal. The app reads
// no status, and a crash raised here would only add a crash report under Visor's own name.
static int keep_backend(const char *bin, int argc, char **argv, const sigset_t *signals,
                        sigset_t child_mask, const int *forwarded, size_t forwarded_count) {
    char *program = NULL;
    char *backend = NULL;
    char **arguments = calloc((size_t)argc + 2, sizeof(char *));
    int count = 0;
    int start = 2;

    if (arguments == NULL || asprintf(&program, "%s/bun", bin) < 0 ||
        asprintf(&backend, "%s/../" BACKEND_PROGRAM, bin) < 0) {
        fail("launcher: backend allocation");
    }

    arguments[count++] = program;

    int named = argc > 3 && (strcmp(argv[2], "--no-env-file") == 0 ||
                             strcmp(argv[2], "--aot-program-file") == 0);

    // A login agent an older Visor wrote names a script that's gone, or no backend at all: it gets
    // the app's, with the rest of its arguments.
    if (!named || access(argv[3], F_OK) != 0) {
        arguments[count++] = "--aot-program-file";
        arguments[count++] = backend;
        start = named ? 4 : 2;
    }

    for (int index = start; index < argc; index++) {
        arguments[count++] = argv[index];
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

// The app's main executable calls this first: macOS knows it by the bundle's identifier, and another
// program in the bundle only as itself. Returns the backend's exit code, or -1 when not asked to
// keep one.
static int keep_backend_when_asked(int argc, char **argv) {
    if (argc < 2 ||
        (strcmp(argv[1], BACKEND) != 0 && strcmp(argv[1], BACKEND_DISCLAIMED) != 0)) {
        return -1;
    }

    char *bin = executable_path();

    if (bin == NULL) {
        fail("launcher: resolve executable");
    }

    if (strcmp(argv[1], BACKEND) == 0) {
        disclaim(bin, argv);
    }

    char *separator = strrchr(bin, '/');

    if (separator == NULL || separator == bin) {
        fprintf(stderr, "launcher: invalid executable directory\n");
        return 1;
    }

    *separator = '\0';

    // The backend keeps the working directory and environment it was started with.
    signal_plan plan = block_signals();

    return keep_backend(bin, argc, argv, &plan.waited, plan.child_mask, plan.forwarded, 3);
}
#endif

#endif
