import Foundation
import OSLog
import Observation
import VisorKit

@Observable
final class LocalBackendState {
  private(set) var lifecycle = LocalBackendLifecycle()
  private(set) var runningCount = 0
  @ObservationIgnored private var task: Task<Void, Never>?

  var phase: LocalBackendPhase { lifecycle.phase }
  var starting: Bool { lifecycle.isStarting }
  var stopped: Bool { lifecycle.isStopped }
  var busy: Bool { lifecycle.isBusy }
  var failure: LocalBackendFailure? { lifecycle.failure }

  var confirmingStop: Bool {
    get { lifecycle.confirmingStop }
    set { lifecycle.confirmingStop = newValue }
  }

  func confirmStop(running: Int) {
    runningCount = running
    lifecycle.confirmingStop = true
  }

  func begin(_ work: @escaping () async -> Void) {
    task?.cancel()
    lifecycle.beginStart()
    task = Task { await work() }
  }

  func beginRestart(_ work: @escaping () async -> Void) {
    task?.cancel()
    lifecycle.beginRestart()
    task = Task { await work() }
  }

  func beginStop(_ work: @escaping () async -> Void) {
    task?.cancel()
    lifecycle.beginStop()
    task = Task { await work() }
  }

  func finished() {
    task = nil
    lifecycle.markRunning()
  }

  func markStopped() {
    task = nil
    lifecycle.markStopped()
  }

  func fail(_ problem: LocalBackendFailure) {
    task = nil
    lifecycle.fail(problem)
  }

  func reset() {
    task?.cancel()
    task = nil
    lifecycle.reset()
  }
}

nonisolated enum LocalBackend {
  private static let log = Log.localBackend
  private static let systemPath = "/usr/bin:/bin:/usr/sbin:/sbin"
  private static let forwardedEnvironment = ["LANG", "LC_ALL", "LC_CTYPE", "USER", "LOGNAME"]

  static let bundle: LocalBackendBundle? = {
    #if DEBUG
      LocalBackendBundle.locate(in: Bundle.main.bundleURL)
        ?? LocalBackendBundle.checkout(above: URL(filePath: #filePath), bun: checkoutBun)
    #else
      LocalBackendBundle.locate(in: Bundle.main.bundleURL)
    #endif
  }()

  #if DEBUG
    // oxlint-disable-next-line visor/comments -- Bun's installer puts bun in ~/.bun/bin
    private static var checkoutBun: URL {
      (FileManager.default.homeDirectory(forUser: NSUserName()) ?? FileManager.default.homeDirectoryForCurrentUser)
        .appending(path: ".bun/bin/bun", directoryHint: .notDirectory)
    }
  #endif

  static var customProfile: URL? {
    #if DEBUG
      UserDefaults.standard.string(forKey: "VisorBackendRoot").map { URL(filePath: $0, directoryHint: .isDirectory) }
    #else
      nil
    #endif
  }

  static var logPath: String {
    LocalBackendBundle.logPath(for: customProfile ?? LocalBackendBundle.defaultProfile())
  }

  static var canLaunch: Bool {
    #if DEBUG
      bundle != nil || customProfile != nil
    #else
      true
    #endif
  }

  static func destination(saved: Server?) -> LaunchDestination {
    #if DEBUG
      LaunchDestination.resolve(saved: saved, hasBundledPayload: bundle != nil, requirePayload: customProfile != nil)
    #else
      LaunchDestination.resolve(saved: saved, hasBundledPayload: bundle != nil, requirePayload: true)
    #endif
  }

  static func launch() async throws -> LocalBackendClaim {
    let output = try await run(.launch, verb: "start")

    switch LocalBackendOutput.parse(
      stdout: output.stdout, stderr: output.stderr, exitCode: output.exitCode, logPath: logPath)
    {
    case .success(let claim):
      log.info("Local backend ready at \(claim.server.origin.absoluteString, privacy: .public)")

      return claim
    case .failure(let problem):
      log.error("Local backend launch failed with code \(problem.code.rawValue, privacy: .public)")
      throw problem
    }
  }

  static func stop() async throws {
    let output = try await run(.stop, verb: "stop")

    switch LocalBackendOutput.parseStop(
      stdout: output.stdout, stderr: output.stderr, exitCode: output.exitCode, logPath: logPath)
    {
    case .success:
      log.info("Local backend stopped.")
    case .failure(let problem):
      log.error("Local backend stop failed: \(problem.message, privacy: .public)")
      throw problem
    }
  }

  private static func run(
    _ command: LocalBackendBundle.Command, verb: String
  ) async throws -> LocalBackendProcess.Output {
    guard let bundle else {
      log.error("Bundled backend payload is missing from the application bundle.")
      throw LocalBackendFailure(
        code: .startFailed,
        detail: "Visor's bundled backend files are missing. Reinstall Visor and try again.",
        logPath: logPath)
    }

    let output: LocalBackendProcess.Output

    do {
      output = try await LocalBackendProcess.run(
        executable: bundle.bun,
        arguments: bundle.arguments(command: command, profile: customProfile),
        workingDirectory: bundle.workingDirectory,
        environment: launchEnvironment())
    } catch is CancellationError {
      throw CancellationError()
    } catch {
      log.error(
        "Failed to \(verb, privacy: .public) bundled backend CLI: \(error.localizedDescription, privacy: .public)")
      throw LocalBackendFailure(error)
    }

    if output.timedOut {
      log.error("Local backend \(verb, privacy: .public) timed out.")
      throw LocalBackendFailure(
        code: .startFailed,
        detail: "Visor's backend took too long to \(verb). Check the backend log and try again.",
        logPath: logPath)
    }

    return output
  }

  private static func launchEnvironment() -> [String: String] {
    let current = ProcessInfo.processInfo.environment
    var environment: [String: String] = [
      "HOME": current["HOME"] ?? FileManager.default.homeDirectoryForCurrentUser.path,
      "TMPDIR": current["TMPDIR"] ?? FileManager.default.temporaryDirectory.path,
      "PATH": systemPath,
    ]

    for key in forwardedEnvironment {
      if let value = current[key], !value.isEmpty { environment[key] = value }
    }

    return environment
  }
}

extension LocalBackendFailure {
  nonisolated fileprivate init(_ error: any Error) {
    self =
      error as? LocalBackendFailure
      ?? LocalBackendFailure(code: .startFailed, detail: error.localizedDescription, logPath: LocalBackend.logPath)
  }
}

extension AppModel {
  func startOnMac() {
    let saved = StartupTimeline.measure("savedSession") { SavedSession.saved }

    switch LocalBackend.destination(saved: saved?.server) {
    case .localBackend:
      if let saved, let cookie = saved.cookie, saved.server.isLoopback {
        connect(VisorClient(server: saved.server, cookie: cookie, serverFailed: ErrorReporting.serverFailed))
      }

      launchLocalBackend()
    case .remote(let server):
      connect(VisorClient(server: server, cookie: saved?.cookie, serverFailed: ErrorReporting.serverFailed))
    case .signIn:
      startSignedOut()
    }
  }

  func launchLocalBackend() {
    localBackend.begin { [weak self] in
      guard let self else { return }

      do {
        let claimed = try await StartupTimeline.measure("backendLaunch") { try await LocalBackend.launch() }

        guard !Task.isCancelled else { return }

        if await holdsSession(at: claimed.server) {
          if owner == nil, let client { connect(client) }

          return localBackend.finished()
        }

        let cookie = try await StartupTimeline.measure("localSignIn") {
          try await SavedSession.signInLocally(server: claimed.server, claim: claimed.claim)
        }

        guard !Task.isCancelled else { return }

        connectLocal(server: claimed.server, cookie: cookie)
        localBackend.finished()
      } catch is CancellationError {
        return
      } catch {
        localBackend.fail(LocalBackendFailure(error))
      }
    }
  }

  // oxlint-disable-next-line visor/comments -- the backend's launch command always hands out a fresh claim, which can go unused when the last launch's session still signs in
  private func holdsSession(at server: Server) async -> Bool {
    guard let client, client.server.origin == server.origin else { return false }

    return (try? await client.session())?.authenticated == true
  }

  var showsLocalBackendControls: Bool {
    LocalBackendLifecycle.controlsAvailable(
      canLaunch: LocalBackend.canLaunch,
      signedOut: signedOut,
      server: homeClient?.server,
      phase: localBackend.phase,
      hasFailure: localBackend.failure != nil)
  }

  func requestStopLocalBackend() {
    guard showsLocalBackendControls, !localBackend.busy, !localBackend.stopped else { return }

    Task {
      switch LocalBackendLifecycle.stopDecision(runningCount: await runningHere()) {
      case .stopNow: stopLocalBackend()
      case .confirm(let running): localBackend.confirmStop(running: running)
      }
    }
  }

  private func runningHere() async -> Int {
    if viewing == nil { return dashboard?.running.count ?? 0 }

    guard let homeClient else { return 0 }

    return (try? await ChatsService.dashboard.run(on: homeClient))?.running.count ?? 0
  }

  func stopLocalBackend() {
    guard showsLocalBackendControls, !localBackend.busy else { return }

    switchHome()
    localBackend.beginStop { [weak self] in
      guard let self else { return }

      do {
        try await LocalBackend.stop()

        guard !Task.isCancelled else { return }

        show(nil)
        localBackend.markStopped()
      } catch is CancellationError {
        return
      } catch let problem as LocalBackendFailure {
        localBackend.finished()
        failure = problem.message
      } catch {
        localBackend.finished()
        failure = error.localizedDescription
      }
    }
  }

  func restartLocalBackend() {
    guard showsLocalBackendControls, !localBackend.busy else { return }

    switchHome()

    let previousServer = server

    localBackend.beginRestart { [weak self] in
      guard let self else { return }

      do {
        try await LocalBackend.stop()

        guard !Task.isCancelled else { return }

        let claimed = try await LocalBackend.launch()

        guard !Task.isCancelled else { return }

        let cookie = try await SavedSession.signInLocally(server: claimed.server, claim: claimed.claim)

        guard !Task.isCancelled else { return }

        connectLocal(server: claimed.server, cookie: cookie)
        localBackend.finished()
      } catch is CancellationError {
        return
      } catch {
        leaveLocalBackend(after: LocalBackendFailure(error), at: previousServer ?? server)
      }
    }
  }

  private func leaveLocalBackend(after problem: LocalBackendFailure, at server: Server?) {
    if problem.code == .noClaim, let server {
      signOutForLocalPassword(reason: problem.message, server: server)
    } else {
      disconnectForLocalFailure(problem)
    }
  }

  func signInManuallyFromLocalFailure() {
    let local = localBackend.failure?.code == .noClaim
    let saved = SavedSession.saved?.server

    localBackend.reset()
    startSignedOut(at: local ? saved?.isLoopback == true ? saved : LocalBackendBundle.usualServer : nil)
  }

  func renewLocalBackend(for server: Server) async {
    // oxlint-disable-next-line visor/comments -- the launch already running signs in again with a fresh claim when the kept session no longer holds
    guard !localBackend.busy, !localBackend.stopped else { return }

    do {
      let claimed = try await LocalBackend.launch()
      let cookie = try await SavedSession.signInLocally(server: claimed.server, claim: claimed.claim)

      guard self.server == server else { return }

      connectLocal(server: claimed.server, cookie: cookie)
      localBackend.finished()
    } catch is CancellationError {
      return
    } catch {
      guard self.server == server else { return }

      leaveLocalBackend(after: LocalBackendFailure(error), at: server)
    }
  }
}
