import Foundation

extension Occurrence {
  private static let promptNotes = 2000

  public var prompt: String {
    let notes =
      if case .google = source { notes.map(GitHubHTML.markdown) } else {
        notes?.trimmingCharacters(in: .whitespacesAndNewlines)
      }

    return [
      "Help me with this event from my \(calendarName) calendar:", "", title,
      EventWhen.text(start: start, end: end, allDay: allDay), location,
      notes.map { String($0.prefix(Self.promptNotes)) },
    ]
    .compactMap { $0 }.joined(separator: "\n")
  }
}
