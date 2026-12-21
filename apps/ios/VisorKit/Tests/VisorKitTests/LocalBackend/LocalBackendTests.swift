import Foundation
import Testing

@testable import VisorKit

@Test func parsesLocalBackendClaimAndRedactsClaimInDescriptions() throws {
  let stdout = Data(#"{"origin":"http://127.0.0.1:3141","claim":"secret-claim-value","expiresAt":1893456000000}"#.utf8)
  let parsed = LocalBackendOutput.parse(stdout: stdout, stderr: Data(), exitCode: 0, logPath: "/tmp/backend.log")
  let claim = try parsed.get()

  #expect(claim.server.origin.absoluteString == "http://127.0.0.1:3141")
  #expect(claim.server.isLoopback)
  #expect(claim.claim == "secret-claim-value")
  #expect(claim.expiresAt == 1_893_456_000_000)
  #expect(!claim.description.contains("secret-claim-value"))
  #expect(!claim.debugDescription.contains("secret-claim-value"))
}

@Test func rejectsNonLoopbackOrMalformedLocalBackendLaunchResponses() {
  let cases = [
    #"{"origin":"https://visor.example.com","claim":"abc","expiresAt":1}"#,
    #"{"origin":"http://10.0.1.20:3141","claim":"abc","expiresAt":1}"#,
    #"{"origin":"http://127.0.0.1:3141/extra","claim":"abc","expiresAt":1}"#,
    #"{"origin":"http://127.0.0.1:3141","claim":"","expiresAt":1}"#,
    "not json at all",
  ]

  for body in cases {
    let result = LocalBackendOutput.parse(
      stdout: Data(body.utf8), stderr: Data(), exitCode: 0, logPath: "/tmp/backend.log")

    guard case .failure(let failure) = result else {
      Issue.record("Expected failure for \(body)")

      continue
    }

    #expect(failure.code == .startFailed)
    #expect(failure.logPath == "/tmp/backend.log")
  }
}

@Test func parsesEachLaunchErrorCodeWithDistinctTitlesAndKeepsCliMessage() {
  let samples: [(LocalBackendErrorCode, String)] = [
    (
      .newerBackend,
      "Visor 0.10.0 (abc1234) already runs for this profile, newer than this app's 0.2.0 (def5678). Update this app; the newer Visor keeps running."
    ),
    (.refused, "A newer Visor wrote this profile. Update Visor."),
    (.startFailed, "Backend did not become available. Check the private backend log and port configuration."),
    (.noClaim, "Visor is running but signs this app in only with the owner password."),
  ]
  var titles: Set<String> = []

  for (code, message) in samples {
    let stdout = Data(#"{"error":{"code":"\#(code.rawValue)","message":"\#(message)"}}"#.utf8)
    let result = LocalBackendOutput.parse(
      stdout: stdout, stderr: Data(), exitCode: 1, logPath: "/Users/owner/.config/visor/backend.log")

    guard case .failure(let failure) = result else {
      Issue.record("Expected failure for \(code)")

      continue
    }

    #expect(failure.code == code)
    #expect(failure.message == message)
    #expect(failure.logPath == "/Users/owner/.config/visor/backend.log")
    #expect(!failure.title.isEmpty)
    titles.insert(failure.title)

    let empty = LocalBackendFailure(code: code, detail: "", logPath: "/tmp/backend.log")

    #expect(!empty.message.isEmpty)
  }

  #expect(titles.count == samples.count)
}

@Test func fallsBackToSanitizedStderrWhenCliExitsWithoutJson() {
  let stderr = Data("first line\nBackend process could not start.\u{0007}\n".utf8)
  let result = LocalBackendOutput.parse(
    stdout: Data(), stderr: stderr, exitCode: 1, logPath: "/tmp/backend.log")

  guard case .failure(let failure) = result else {
    Issue.record("Expected failure")

    return
  }

  #expect(failure.code == .startFailed)
  #expect(failure.message == "Backend process could not start.")
  #expect(failure.logPath == "/tmp/backend.log")
}

#if os(macOS)
  @Test func locatesBundledPayloadAndBuildsLaunchArguments() throws {
    let app = URL(filePath: "/Applications/Visor Native.app", directoryHint: .isDirectory)
    let bundle = try #require(LocalBackendBundle.locate(in: app, isExecutable: { _ in true }, exists: { _ in true }))

    #expect(bundle.bun.path == "/Applications/Visor Native.app/Contents/MacOS/bun")
    #expect(bundle.cli.path == "/Applications/Visor Native.app/Contents/Resources/app/server/backend-cli.js")
    #expect(bundle.resources?.path == "/Applications/Visor Native.app/Contents/Resources/app")
    #expect(bundle.workingDirectory.path == "/Applications/Visor Native.app/Contents/Resources/app")
    #expect(
      bundle.arguments(profile: nil) == [
        "--no-env-file",
        "/Applications/Visor Native.app/Contents/Resources/app/server/backend-cli.js",
        "launch",
        "--resources",
        "/Applications/Visor Native.app/Contents/Resources/app",
      ])

    let profile = URL(filePath: "/tmp/private-profile", directoryHint: .isDirectory)

    #expect(bundle.arguments(profile: profile).suffix(2) == ["--root", "/tmp/private-profile"])
    #expect(LocalBackendBundle.logPath(for: profile) == "/tmp/private-profile/backend.log")
    #expect(
      LocalBackendBundle.locate(in: app, isExecutable: { _ in false }, exists: { _ in true }) == nil)
    #expect(
      LocalBackendBundle.locate(in: app, isExecutable: { _ in true }, exists: { _ in false }) == nil)

    let home = URL(filePath: "/Users/owner", directoryHint: .isDirectory)
    let defaultLog = LocalBackendBundle.logPath(for: LocalBackendBundle.defaultProfile(home: home))

    #expect(defaultLog == "/Users/owner/.config/visor/backend.log")
    #expect(LocalBackendBundle.displayPath(defaultLog, home: home) == "~/.config/visor/backend.log")
    #expect(LocalBackendBundle.displayPath("/tmp/profile/backend.log", home: home) == "/tmp/profile/backend.log")
  }
#endif

#if os(macOS)
  @Test func findsTheCheckoutsBackendCliAboveASourceFile() throws {
    let source = URL(filePath: "/Users/owner/visor/apps/ios/VisorMac/LocalBackend/LocalBackend.swift")
    let bun = URL(filePath: "/Users/owner/.bun/bin/bun")
    let cli = "/Users/owner/visor/\(Contract.shared.localBackend.checkoutCli)"
    let bundle = try #require(
      LocalBackendBundle.checkout(above: source, bun: bun, isExecutable: { _ in true }, exists: { $0.path == cli }))

    #expect(bundle.bun == bun)
    #expect(bundle.cli.path == cli)
    #expect(bundle.resources == nil)
    #expect(bundle.workingDirectory.path == URL(filePath: cli).deletingLastPathComponent().path)
    #expect(bundle.arguments(profile: nil) == ["--no-env-file", cli, "launch"])
    #expect(
      LocalBackendBundle.checkout(above: source, bun: bun, isExecutable: { _ in false }, exists: { _ in true }) == nil)
    #expect(
      LocalBackendBundle.checkout(above: source, bun: bun, isExecutable: { _ in true }, exists: { _ in false }) == nil)
  }
#endif

@Test func choosesLocalBackendOnlyForUnsetOrLoopbackServers() throws {
  let local = try #require(Server.parse("http://127.0.0.1:3141"))
  let remote = try #require(Server.parse("https://visor.example.com"))
  let lan = try #require(Server.parse("https://visor-studio.local:3141"))

  #expect(LaunchDestination.resolve(saved: nil, hasBundledPayload: true, requirePayload: false) == .localBackend)
  #expect(LaunchDestination.resolve(saved: nil, hasBundledPayload: false, requirePayload: true) == .localBackend)
  #expect(LaunchDestination.resolve(saved: nil, hasBundledPayload: false, requirePayload: false) == .signIn)
  #expect(LaunchDestination.resolve(saved: local, hasBundledPayload: true, requirePayload: false) == .localBackend)
  #expect(LaunchDestination.resolve(saved: local, hasBundledPayload: false, requirePayload: false) == .remote(local))
  #expect(LaunchDestination.resolve(saved: remote, hasBundledPayload: true, requirePayload: true) == .remote(remote))
  #expect(LaunchDestination.resolve(saved: lan, hasBundledPayload: true, requirePayload: true) == .remote(lan))
}

#if os(macOS)
  @Test func buildsStopArgumentsForBundledPayload() throws {
    let app = URL(filePath: "/Applications/Visor Native.app", directoryHint: .isDirectory)
    let bundle = try #require(LocalBackendBundle.locate(in: app, isExecutable: { _ in true }, exists: { _ in true }))
    let profile = URL(filePath: "/tmp/private-profile", directoryHint: .isDirectory)

    #expect(
      bundle.arguments(command: .stop, profile: profile) == [
        "--no-env-file",
        "/Applications/Visor Native.app/Contents/Resources/app/server/backend-cli.js",
        "stop",
        "--resources",
        "/Applications/Visor Native.app/Contents/Resources/app",
        "--root",
        "/tmp/private-profile",
      ])
  }
#endif

@Test func parsesStopOutputForSuccessAndFailure() throws {
  let ok = LocalBackendOutput.parseStop(
    stdout: Data("Visor backend stopped.\n".utf8), stderr: Data(), exitCode: 0, logPath: "/tmp/backend.log")

  try ok.get()

  let alreadyStopped = LocalBackendOutput.parseStop(
    stdout: Data("Visor backend is not running.\n".utf8), stderr: Data(), exitCode: 0, logPath: "/tmp/backend.log")

  try alreadyStopped.get()

  let failed = LocalBackendOutput.parseStop(
    stdout: Data(), stderr: Data("Could not drain backend.\n".utf8), exitCode: 1, logPath: "/tmp/backend.log")

  guard case .failure(let problem) = failed else {
    Issue.record("Expected stop failure")

    return
  }

  #expect(problem.code == .startFailed)
  #expect(problem.message == "Could not drain backend.")
  #expect(problem.logPath == "/tmp/backend.log")
}

@Test func localBackendLifecycleTransitionsAndControlAvailability() throws {
  let local = try #require(Server.parse("http://127.0.0.1:3141"))
  let remote = try #require(Server.parse("https://visor.example.com"))
  var lifecycle = LocalBackendLifecycle()

  #expect(lifecycle.phase == .idle)
  #expect(!lifecycle.isBusy)
  #expect(lifecycle.statusLabel == nil)

  lifecycle.beginRestart()
  #expect(lifecycle.isRestarting)
  #expect(lifecycle.isBusy)
  #expect(lifecycle.statusLabel == "Restarting…")

  lifecycle.markRunning()
  #expect(lifecycle.phase == .idle)
  #expect(!lifecycle.isBusy)

  lifecycle.beginStop()
  #expect(lifecycle.isStopping)
  #expect(lifecycle.isBusy)
  #expect(lifecycle.statusLabel == "Stopping…")

  lifecycle.markStopped()
  #expect(lifecycle.isStopped)
  #expect(!lifecycle.isBusy)
  #expect(lifecycle.statusLabel == "Stopped")

  lifecycle.beginStart()
  #expect(lifecycle.isStarting)
  #expect(lifecycle.isBusy)
  #expect(lifecycle.statusLabel == "Starting…")

  lifecycle.fail(LocalBackendFailure(code: .startFailed, detail: "boom", logPath: "/tmp/backend.log"))
  #expect(lifecycle.phase == .idle)
  #expect(lifecycle.failure?.detail == "boom")

  #expect(
    LocalBackendLifecycle.controlsAvailable(
      canLaunch: true, signedOut: false, viewingRemote: false, server: local, phase: .idle, hasFailure: false))
  #expect(
    !LocalBackendLifecycle.controlsAvailable(
      canLaunch: true, signedOut: false, viewingRemote: false, server: remote, phase: .idle, hasFailure: false))
  #expect(
    !LocalBackendLifecycle.controlsAvailable(
      canLaunch: true, signedOut: true, viewingRemote: false, server: local, phase: .idle, hasFailure: false))
  #expect(
    !LocalBackendLifecycle.controlsAvailable(
      canLaunch: true, signedOut: false, viewingRemote: true, server: local, phase: .idle, hasFailure: false))
  #expect(
    !LocalBackendLifecycle.controlsAvailable(
      canLaunch: false, signedOut: false, viewingRemote: false, server: local, phase: .idle, hasFailure: false))
  #expect(
    LocalBackendLifecycle.controlsAvailable(
      canLaunch: true, signedOut: false, viewingRemote: false, server: nil, phase: .stopped, hasFailure: false))
}

@Test func stopDecisionAsksForConfirmationOnlyWhenChatsAreRunning() {
  #expect(LocalBackendLifecycle.stopDecision(runningCount: 0) == .stopNow)
  #expect(LocalBackendLifecycle.stopDecision(runningCount: 1) == .confirm(runningCount: 1))
  #expect(LocalBackendLifecycle.stopDecision(runningCount: 3) == .confirm(runningCount: 3))
  #expect(LocalBackendLifecycle.stopConfirmationTitle(runningCount: 1) == "Stop Visor while 1 chat is running?")
  #expect(LocalBackendLifecycle.stopConfirmationTitle(runningCount: 3) == "Stop Visor while 3 chats are running?")
}
