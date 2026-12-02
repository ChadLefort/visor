import AppIntents
import VisorKit

struct IntentHandler: VisorIntentHandler {
  func talk() { AppModel.shared.summonMascot() }

  func ask() async throws { try await QuickAsk.shared.toggle() }

  func stop(_ key: String) async throws {
    try await stop(key, on: nil)
  }

  func approve(_ key: String, stage: String) async throws {
    try await approve(key, stage: stage, on: nil)
  }

  func stop(_ run: RunClaim) async throws {
    guard run.holds(under: AppGroup.runKeys) else { throw UnsignedRun() }

    try await stop(run.key, on: run.instance?.url)
  }

  func approve(_ run: RunClaim) async throws {
    guard run.holds(under: AppGroup.runKeys), let stage = run.stageId else { throw UnsignedRun() }

    try await approve(run.key, stage: stage, on: run.instance?.url)
  }

  func approveFromWidget(_ key: String, stage: String) async throws {
    _ = try AppModel.shared.ownClient()
    try await BiometricConfirmation.confirm(reason: "Approve \(key) in Visor")
    try await approve(key, stage: stage, on: nil)
  }

  func replyFromWidget(_ key: String, answer: String) async throws {
    let client = try AppModel.shared.ownClient()

    try await client.sendMessage(answer, to: key)
    NeedsSnippetIntent.reload()
    await Surfaces.refresh(on: client)
  }

  private func stop(_ key: String, on instance: String?) async throws {
    let app = AppModel.shared
    let own = try app.ownClient()

    try await app.runsClient(at: instance).stop(key)
    await Surfaces.refresh(on: own)
  }

  private func approve(_ key: String, stage: String, on instance: String?) async throws {
    let app = AppModel.shared
    let own = try app.ownClient()

    try await app.approve(key, stage: stage, on: app.runsClient(at: instance))
    await Surfaces.refresh(on: own)
  }
}

struct UnsignedRun: LocalizedError {
  var errorDescription: String? { "Open Visor to act on this run." }
}
