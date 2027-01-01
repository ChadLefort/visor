import Foundation
import Synchronization
import Testing
import VisorKit

@testable import Visor

@MainActor
struct UsageLoadingTests {
  private nonisolated static let asked = Mutex(0)

  @Test(.timeLimit(.minutes(1))) func usageKeepsAskingUntilEveryProviderHasAnswered() async throws {
    let catalog = ModelCatalog()

    catalog.attach(
      try StubVisor.client("https://usage-loading.local:3141") { _ in
        let first = Self.asked.withLock { asked in
          asked += 1

          return asked == 1
        }

        return (200, first ? #"[{"state":"loading","providerId":"claude-code","stale":true,"meters":[]}]"# : answered)
      })
    await catalog.loadUsage()
    #expect(catalog.usage.value?.first?.loading == true)

    while catalog.usage.value?.contains(where: \.loading) == true { try await Task.sleep(for: .milliseconds(50)) }

    #expect(catalog.usage.value?.first?.primary?.percentage == 64)
  }
}

private nonisolated let answered = #"""
  [{"state":"ready","providerId":"claude-code","stale":false,"meters":[],
  "primary":{"label":"Weekly limit","kind":"window","percentage":64}}]
  """#
