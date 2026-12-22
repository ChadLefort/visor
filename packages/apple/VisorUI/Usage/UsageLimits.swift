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
  var isSignedIn: Bool { reason != "account-not-configured" }

  var isFirstRead: Bool { state == "loading" && account == nil }

  var shownOnUsage: Bool { providerId != nil && isSignedIn && !isFirstRead && (account != nil || state == "error") }

  var isStale: Bool { state != "loading" && (stale == true || account?.stale == true) }

  var spoken: String {
    let meters = (meters ?? []).map { "\($0.label): \(UsagePercent.text($0.percentage)) used" }

    return "Account limits: \(meters.isEmpty ? summary : meters.joined(separator: ", "))"
  }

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
        ? UsageNotice(text: UsageReadingWords.shared.refreshFailed, problem: true) : nil
    }

    if account.needsSignIn { return UsageNotice(text: UsageReadingWords.shared.signIn, problem: true) }

    if account.status == "error" {
      let text = UsageReadingWords.shared.failed(account.errorReason?.phrase)

      return UsageNotice(text: text, problem: true)
    }

    if account.status == "not-configured" {
      return UsageNotice(text: UsageReadingWords.shared.notConfigured, problem: false)
    }

    if account.status == "success" && !UsageAccounts.reports(account) {
      return UsageNotice(text: UsageReadingWords.shared.noLimits, problem: false)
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

extension ProviderUsage.Window {
  var symbol: String {
    switch self {
    case .clock: "clock"
    case .calendar: "calendar"
    case .credits: "dollarsign.circle"
    case .gauge: "gauge.with.dots.needle.33percent"
    }
  }
}
