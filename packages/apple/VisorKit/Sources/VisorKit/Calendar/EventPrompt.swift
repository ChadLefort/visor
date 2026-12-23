import Foundation

struct EventPrompt: Decodable, Sendable {
  let ask: String
  let notes: Int

  func text(calendar: String, title: String, when: String?, location: String?, notes: String?) -> String {
    let details = [
      when, location, notes.map { String(String.UnicodeScalarView($0.unicodeScalars.prefix(self.notes))) },
    ]

    return
      ([ask.replacingOccurrences(of: "{calendar}", with: calendar), "", title]
      + details.compactMap(\.self).filter { !$0.isEmpty })
      .joined(separator: "\n")
  }
}

extension Occurrence {
  public var prompt: String {
    let notes =
      if case .google = source { notes.map(GitHubHTML.markdown) } else {
        notes?.trimmingCharacters(in: .whitespacesAndNewlines)
      }

    return Contract.shared.eventPrompt.text(
      calendar: calendarName, title: title, when: EventWhen.text(start: start, end: end, allDay: allDay),
      location: location, notes: notes)
  }
}
