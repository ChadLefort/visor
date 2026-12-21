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

extension ProviderUsage {
  var shownOnUsage: Bool { providerId != nil && (account != nil || state == "error") }

  var notice: UsageNotice? {
    guard let account else {
      return state == "error"
        ? UsageNotice(text: "Couldn't refresh usage. Visor tries again in a few minutes.", problem: true) : nil
    }

    if account.needsSignIn { return UsageNotice(text: "Sign in again to read this account's usage.", problem: true) }

    if account.status == "error" { return UsageNotice(text: "Usage unavailable for this account.", problem: true) }

    if account.status == "not-configured" { return UsageNotice(text: "No account configured.", problem: false) }

    if account.status == "success" && !UsageAccounts.reports(account) {
      return UsageNotice(text: "No limits reported.", problem: false)
    }

    return nil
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
