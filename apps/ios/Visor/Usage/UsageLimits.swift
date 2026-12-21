import Foundation
import VisorKit

enum UsagePercent {
  static func text(_ percent: Double) -> String {
    percent.formatted(.number.precision(.fractionLength(0...1))) + "%"
  }
}

enum UsageWords {
  static func conversations(_ count: Int) -> String { count == 1 ? "1 conversation" : "\(count) conversations" }
}

struct UsageNotice {
  let text: String
  let problem: Bool
}

extension ProviderUsage.ErrorReason {
  var phrase: String? {
    switch self {
    case .network: "the provider couldn't be reached"
    case .timeout: "the provider took too long to answer"
    case .rateLimited: "the provider is limiting reads for now"
    case .providerError: "the provider answered with an error"
    case .needsCli: "install or update the provider's CLI to see it"
    case .unknown: nil
    }
  }
}

extension ProviderUsage {
  var isSignedIn: Bool { reason != "account-not-configured" }

  var isFirstRead: Bool { state == "loading" && account == nil }

  var shownOnUsage: Bool { providerId != nil && isSignedIn && !isFirstRead && (account != nil || state == "error") }

  var isStale: Bool { state != "loading" && (stale == true || account?.stale == true) }

  func staleNotice(now: Date) -> String? {
    guard isStale else { return nil }

    let topStale = stale == true
    let when = topStale ? observedAt : (account?.observedAt ?? observedAt)
    let base = UsageLabels.stale(observedAt: when, now: now)

    if let phrase = account?.errorReason?.phrase { return "\(base): \(phrase)." }

    return "\(base)."
  }

  var notice: UsageNotice? {
    if state == "unavailable" {
      return UsageNotice(text: unavailableText, problem: false)
    }

    guard let account else {
      return state == "error"
        ? UsageNotice(text: "Couldn't refresh usage. Visor tries again in a few minutes.", problem: true) : nil
    }

    if account.needsSignIn { return UsageNotice(text: "Sign in again to read this account's usage.", problem: true) }

    if account.status == "error" {
      let text =
        account.errorReason?.phrase.map { "Usage unavailable for now: \($0)." }
        ?? "Usage unavailable for this account."

      return UsageNotice(text: text, problem: true)
    }

    if account.status == "not-configured" { return UsageNotice(text: "No account configured.", problem: false) }

    if account.status == "success" && !UsageAccounts.reports(account) {
      return UsageNotice(text: "No limits reported.", problem: false)
    }

    return nil
  }

  private var unavailableText: String {
    switch reason {
    case "provider-not-selected": "No provider selected."
    case "unsupported-provider": "Account limits are unavailable for this provider."
    case "adapter-not-configured": "This build of Visor reads no account usage."
    case "account-not-configured": "No account configured for this provider."
    case "no-limits-reported": "No usage percentages reported."
    case "closed": "Usage reader restarting. Try again shortly."
    case "cli-outdated":
      "The visor \(cliPath.map { "at \($0)" } ?? "that reads usage") is older than this Visor. Rebuild it."
    default: "Account usage is unavailable for this provider."
    }
  }
}

extension ProviderUsage.Account {
  func pace(now: Date) -> String? {
    let paced = (limits ?? []).compactMap { limit in limit.fullAt(now).map { (limit, $0) } }

    guard let (limit, full) = paced.min(by: { $0.1 < $1.1 }) else { return nil }

    let when =
      Calendar.current.isDate(full, inSameDayAs: now)
      ? "at \(full.formatted(date: .omitted, time: .shortened))" : full.formatted(.dateTime.weekday(.wide))

    return "\(limit.windowName) is on pace to hit the limit \(when)"
  }
}

extension ProviderUsage.Limit.Window {
  var symbol: String {
    switch self {
    case .clock: "clock"
    case .calendar: "calendar"
    case .credits: "dollarsign.circle"
    case .gauge: "gauge.with.dots.needle.33percent"
    }
  }
}
