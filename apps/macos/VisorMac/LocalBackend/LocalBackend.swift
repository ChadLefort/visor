import Foundation
import OSLog
import Observation
import VisorKit

@Observable
final class LocalBackendState {
  private(set) var lifecycle = LocalBackendLifecycle()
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
    let path = logPath

    guard let bundle else {
      log.error("Bundled backend payload is missing from the application bundle.")
      throw LocalBackendFailure(
        code: .startFailed,
        detail: "Visor's bundled backend files are missing. Reinstall Visor and try again.",
        logPath: path)
    }

    let output: LocalBackendProcess.Output

    do {
      output = try await LocalBackendProcess.run(
        executable: bundle.bun,
        arguments: bundle.arguments(profile: customProfile),
        workingDirectory: bundle.workingDirectory,
        environment: launchEnvironment())
    } catch is CancellationError {
      throw CancellationError()
    } catch {
      log.error("Failed to launch bundled backend CLI: \(error.localizedDescription, privacy: .public)")
      throw LocalBackendFailure(code: .startFailed, detail: error.localizedDescription, logPath: path)
    }

    if output.timedOut {
      log.error("Local backend launch timed out.")
      throw LocalBackendFailure(
        code: .startFailed,
        detail: "Visor's backend took too long to start. Check the backend log and try again.",
        logPath: path)
    }

    switch LocalBackendOutput.parse(
      stdout: output.stdout, stderr: output.stderr, exitCode: output.exitCode, logPath: path)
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
    let path = logPath

    guard let bundle else {
      log.error("Bundled backend payload is missing from the application bundle.")
      throw LocalBackendFailure(
        code: .startFailed,
        detail: "Visor's bundled backend files are missing. Reinstall Visor and try again.",
        logPath: path)
    }

    let output: LocalBackendProcess.Output

    do {
      output = try await LocalBackendProcess.run(
        executable: bundle.bun,
        arguments: bundle.arguments(command: .stop, profile: customProfile),
        workingDirectory: bundle.workingDirectory,
        environment: launchEnvironment())
    } catch is CancellationError {
      throw CancellationError()
    } catch {
      log.error("Failed to stop bundled backend CLI: \(error.localizedDescription, privacy: .public)")
      throw LocalBackendFailure(code: .startFailed, detail: error.localizedDescription, logPath: path)
    }

    if output.timedOut {
      log.error("Local backend stop timed out.")
      throw LocalBackendFailure(
        code: .startFailed,
        detail: "Visor's backend took too long to stop. Check the backend log and try again.",
        logPath: path)
    }

    switch LocalBackendOutput.parseStop(
      stdout: output.stdout, stderr: output.stderr, exitCode: output.exitCode, logPath: path)
    {
    case .success:
      log.info("Local backend stopped.")
    case .failure(let problem):
      log.error("Local backend stop failed: \(problem.message, privacy: .public)")
      throw problem
    }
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
      } catch let problem as LocalBackendFailure {
        localBackend.fail(problem)
      } catch {
        localBackend.fail(
          LocalBackendFailure(
            code: .startFailed, detail: error.localizedDescription, logPath: LocalBackend.logPath))
      }
    }
  }

  // oxlint-disable-next-line visor/comments -- the backend's launch command hands out a fresh claim even when one is already signed in
  /// Whether the session kept from the last launch still signs in to the backend just launched, so its fresh claim
  /// can go unused and the window keeps the connection it opened with.
  private func holdsSession(at server: Server) async -> Bool {
    guard let client, client.server.origin == server.origin else { return false }

    return (try? await client.session())?.authenticated == true
  }

  var showsLocalBackendControls: Bool {
    LocalBackendLifecycle.controlsAvailable(
      canLaunch: LocalBackend.canLaunch,
      signedOut: signedOut,
      viewingRemote: viewing != nil,
      server: server,
      phase: localBackend.phase,
      hasFailure: localBackend.failure != nil)
  }

  var runningChatCount: Int { dashboard?.running.count ?? 0 }

  func requestStopLocalBackend() {
    guard showsLocalBackendControls, !localBackend.busy, !localBackend.stopped else { return }

    switch LocalBackendLifecycle.stopDecision(runningCount: runningChatCount) {
    case .stopNow:
      stopLocalBackend()
    case .confirm:
      localBackend.confirmingStop = true
    }
  }

  func stopLocalBackend() {
    guard showsLocalBackendControls, !localBackend.busy else { return }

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
      } catch let problem as LocalBackendFailure {
        if problem.code == .noClaim, let target = previousServer ?? server {
          signOutForLocalPassword(reason: problem.message, server: target)
        } else {
          disconnectForLocalFailure(problem)
        }
      } catch {
        disconnectForLocalFailure(
          LocalBackendFailure(
            code: .startFailed, detail: error.localizedDescription, logPath: LocalBackend.logPath))
      }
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
    } catch let problem as LocalBackendFailure {
      guard self.server == server else { return }

      if problem.code == .noClaim {
        signOutForLocalPassword(reason: problem.message, server: server)
      } else {
        disconnectForLocalFailure(problem)
      }
    } catch {
      guard self.server == server else { return }

      disconnectForLocalFailure(
        LocalBackendFailure(code: .startFailed, detail: error.localizedDescription, logPath: LocalBackend.logPath))
    }
  }
}
