import Foundation

public struct FinishedCron: Sendable, Identifiable {
  public let cron: Cron
  public let chat: Ticket
  let at: Date

  public var id: String { cron.id }
}

extension Dashboard {
  private func ranToday(_ now: Date) -> [(cron: Cron, chat: String, at: Date)] {
    (crons ?? []).compactMap { cron in
      (cron.runs ?? []).lazy.compactMap { run -> (cron: Cron, chat: String, at: Date)? in
        guard run.status == "started", let chat = run.chat, let at = ISO8601.date(run.at),
          Calendar.current.isDate(at, inSameDayAs: now)
        else { return nil }

        return (cron, chat, at)
      }
      .first
    }
  }

  public func archivedCronsToday(_ now: Date = .now) -> [String] {
    ranToday(now).map(\.chat).filter { conversation($0) == nil }
  }

  public func finishedCrons(archived: [Ticket], now: Date = .now) -> [FinishedCron] {
    let gone = Dictionary(archived.map { ($0.key, $0) }) { first, _ in first }

    return ranToday(now)
      .compactMap { cron, key, at in
        guard let chat = conversation(key) ?? gone[key], chat.status != .running else { return nil }

        return FinishedCron(cron: cron, chat: chat, at: at)
      }
      .sorted { $0.at > $1.at }
  }
}
