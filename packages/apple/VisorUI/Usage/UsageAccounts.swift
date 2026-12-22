import Foundation
import VisorKit

struct UsageAccounts {
  let all: [ProviderUsage]
  let loading: Bool
  let busy: Bool
  let refresh: (() async -> Void)?

  init(usage: ProviderUsage?) {
    all = usage.map { [$0] } ?? []
    loading = false
    busy = false
    refresh = nil
  }

  init(_ app: AppModel) {
    all = (app.catalog.usage.value ?? []).filter { $0.answered || $0.account?.needsSignIn == true }
    loading = app.catalog.usage.loading
    busy = app.catalog.refreshingUsage
    refresh = { await app.attempt("Couldn't refresh usage") { _ in try await app.catalog.refreshUsage() } }
  }

  var reported: [(usage: ProviderUsage, account: ProviderUsage.Account)] {
    all.compactMap { usage in usage.account.flatMap { Self.reports($0) ? (usage, $0) : nil } }
  }

  var signedOut: [(usage: ProviderUsage, account: ProviderUsage.Account, provider: String)] {
    all.compactMap { usage in
      usage.account.flatMap { account in
        !Self.reports(account) && account.needsSignIn ? usage.providerId.map { (usage, account, $0) } : nil
      }
    }
  }

  var observed: Date? { reported.compactMap { $0.usage.observedAt.flatMap(ISO8601.date) }.max() }

  static func reports(_ account: ProviderUsage.Account) -> Bool {
    !(account.limits ?? []).isEmpty || !(account.readings ?? []).isEmpty
  }
}

extension ModelLogins {
  func signInAgain(_ id: String, _ account: ProviderUsage.Account, in app: AppModel) async {
    await load(app)

    if let problem = status.problem {
      app.failure = problem

      return
    }

    guard let provider = status.value?.shown.first(where: { $0.id == id }), provider.canSignIn else {
      app.failure = "Visor can't sign in to \(account.label ?? id) from here. Sign in to it on the Mac running Visor."

      return
    }

    await start(provider, provider.method, app)
  }
}
