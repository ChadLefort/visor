import CryptoKit
import Foundation

public struct SearchItem: Sendable, Hashable, Identifiable {
  public enum Kind: String, Codable, Sendable {
    case conversation, pullRequest, todo
  }

  public let kind: Kind
  public let id: String
  public let title: String
  public let subtitle: String
  public let text: String
  public let synonyms: [String]
  public let link: DeepLink
  public let due: Date?
}

public enum SearchItems {
  public static func all(_ dashboard: Dashboard) -> [SearchItem] {
    conversations(dashboard) + pullRequests(dashboard) + todos(dashboard)
  }

  public static func conversations(_ dashboard: Dashboard) -> [SearchItem] {
    dashboard.conversations.filter { !$0.isArchived }.newestFirst.map(item)
  }

  public static func item(_ ticket: Ticket) -> SearchItem {
    let key = ticket.shownKey

    return SearchItem(
      kind: .conversation, id: ticket.key, title: ticket.summary,
      subtitle: [key ?? (ticket.isChat ? "Chat" : ticket.kind.label), ticket.statusLine].joined(separator: " · "),
      text: [ticket.description, ticket.branch, ticket.repository].compactMap { $0 }.joined(separator: "\n"),
      synonyms: key.map { [$0, $0.replacingOccurrences(of: "-", with: " ")] } ?? [],
      link: .chat(ticket.key), due: nil)
  }

  public static func started(_ chat: StartedChat) -> SearchItem {
    SearchItem(
      kind: .conversation, id: chat.key, title: chat.summary, subtitle: "Chat · Working",
      text: "", synonyms: [], link: .chat(chat.key), due: nil)
  }

  public static func needConversation(_ row: NeedRow, key: String) -> SearchItem {
    let ticketKey = row.ref.flatMap { JiraKey.matches($0) ? $0 : nil }

    return SearchItem(
      kind: .conversation, id: key, title: row.title, subtitle: row.subtitle,
      text: row.detail,
      synonyms: ticketKey.map { [$0, $0.replacingOccurrences(of: "-", with: " ")] } ?? [],
      link: .chat(key), due: nil)
  }

  public static func pullRequests(_ dashboard: Dashboard) -> [SearchItem] {
    var seen = Set<String>()

    return dashboard.conversations.filter { !$0.isArchived }.newestFirst.flatMap { ticket in
      ticket.pulls.compactMap { pull -> SearchItem? in
        guard let (owner, name, _) = PullRequestURL.parts(pull.url) else { return nil }

        let repository = "\(owner)/\(name)"
        let id = "\(repository)#\(pull.number)"

        guard seen.insert(id).inserted else { return nil }

        return SearchItem(
          kind: .pullRequest, id: id, title: ticket.summary,
          subtitle: ([name + pull.number.issueReference] + [ticket.shownKey].compactMap { $0 }).joined(
            separator: " · "),
          text: [ticket.branch, pull.url].compactMap { $0 }.joined(separator: "\n"),
          synonyms: ["pull request \(pull.number)", "PR \(pull.number)"],
          link: .pull(repository: repository, number: pull.number), due: nil)
      }
    }
  }

  public static func todos(_ dashboard: Dashboard) -> [SearchItem] {
    (dashboard.todos ?? []).filter { !$0.done }.map {
      SearchItem(
        kind: .todo, id: $0.id, title: $0.title, subtitle: "Todo", text: $0.notes, synonyms: [], link: .todos,
        due: $0.due)
    }
  }

  public static func matching(_ text: String, in items: [SearchItem]) -> [SearchItem] {
    let words = Self.words(text)

    guard !words.isEmpty else { return [] }

    let joined = words.joined()
    let phrase = words.joined(separator: " ")

    func rank(_ item: SearchItem) -> Int? {
      for (place, name) in ([item.id] + item.synonyms).enumerated() {
        let key = Self.words(name).joined()
        let rank = place == 0 ? 0 : 1

        if key == joined { return rank }

        if joined.allSatisfy(\.isNumber), key.hasSuffix(joined), key.dropLast(joined.count).last?.isLetter == true {
          return rank + 2
        }
      }

      let title = Self.words(item.title)

      if title.joined(separator: " ").contains(phrase) { return 4 }

      if words.allSatisfy(title.contains) { return 5 }

      return nil
    }

    return items.enumerated().compactMap { place, item in rank(item).map { (item, $0, place) } }
      .sorted { ($0.1, $0.2) < ($1.1, $1.2) }.map(\.0)
  }

  static func words(_ text: String) -> [String] {
    text.lowercased().split { !$0.isLetter && !$0.isNumber }.flatMap { word -> [String] in
      var parts: [String] = []
      var current = ""

      for character in word {
        if let last = current.last, last.isNumber != character.isNumber {
          parts.append(current)
          current = ""
        }

        current.append(character)
      }

      return parts + [current]
    }
  }
}

public struct SearchIndexChanges: Sendable, Equatable {
  public let changed: [SearchItem]
  public let removed: [SearchItem.Key]

  public init(from old: [SearchItem], to new: [SearchItem]) {
    let before = Dictionary(old.map { ($0.key, $0) }, uniquingKeysWith: { first, _ in first })

    self.init(from: old.map(\.key), to: new) { before[$0.key] != $0 }
  }

  /// From what an earlier launch indexed, as `fingerprints` kept it.
  public init(from old: [SearchItem.Key: String], to new: [SearchItem]) {
    self.init(from: Array(old.keys), to: new) { old[$0.key] != $0.fingerprint }
  }

  private init(from old: [SearchItem.Key], to new: [SearchItem], where differs: (SearchItem) -> Bool) {
    let after = Set(new.map(\.key))

    changed = new.filter(differs)
    removed = old.filter { !after.contains($0) }
  }

  public var isEmpty: Bool { changed.isEmpty && removed.isEmpty }
}

extension SearchItem {
  public struct Key: Codable, Sendable, Hashable {
    public let kind: Kind
    public let id: String
  }

  var key: Key { Key(kind: kind, id: id) }

  // Swift's own hashes differ from launch to launch.
  var fingerprint: String {
    let parts = [title, subtitle, text, "\(link)", "\(due?.timeIntervalSince1970 ?? 0)"] + synonyms

    return Data(SHA256.hash(data: Data(parts.joined(separator: "\u{1F}").utf8))).base64EncodedString()
  }

  public static func fingerprints(_ items: [SearchItem]) -> [Key: String] {
    Dictionary(items.map { ($0.key, $0.fingerprint) }, uniquingKeysWith: { first, _ in first })
  }
}

extension Needs {
  public func approval(for key: String) -> NeedRow.Action? {
    rows.lazy.filter { $0.conversation == key }.compactMap(\.approval).first
  }

  public var spoken: (full: String, short: String) {
    guard !rows.isEmpty else { return ("Nothing needs you right now.", "Nothing needs you.") }

    let count = Spoken.count(rows.count, "thing")
    let verb = rows.count == 1 ? "needs" : "need"
    let short = "\(count) \(verb) you."
    let named = rows.prefix(3).map(\.spoken).formatted(.list(type: .and).locale(Locale(identifier: "en_US")))

    if rows.count <= 3 { return ("\(count) \(verb) you: \(named).", short) }

    return ("\(short) The first three: \(named).", short)
  }
}

extension NeedRow {
  public var spoken: String {
    // A chat's title is often its whole first message, so a chat goes by "a chat".
    let name = ref.flatMap { JiraKey.matches($0) ? $0 : nil } ?? (conversation == nil ? Spoken.clip(title) : "a chat")

    switch need {
    case .approval: return "\(name) waits for your approval"
    case .question: return "\(name) has a question for you"
    case .blocked: return "\(name) is blocked"
    case .review: return "\(name) needs your review"
    case .event: return ref.map { "\(Spoken.clip(title)) at \($0)" } ?? Spoken.clip(title)
    case .todo: return "\(Spoken.clip(title)) is \(overdue == true ? "overdue" : "due")"
    case .completed, .other:
      let first = detail.components(separatedBy: " · ").first ?? detail

      return first.isEmpty ? name : "\(name), \(first.prefix(1).lowercased() + first.dropFirst())"
    }
  }
}

extension Ticket {
  public var spokenStatus: String {
    let name = shownKey ?? (isChat ? "The chat" : "The run")
    let step = stageIndex.map { " (stage \($0 + 1) of \(stages.count))" } ?? ""

    switch status {
    case .running:
      return isChat ? "\(name) is working on it." : "\(name) is working on \(stageName)\(step)."
    case .approval:
      if let done = results.last {
        return "\(name) finished \(stageName(done.stage)) and waits for you to approve \(stageName)."
      }

      return "\(name) waits for you to approve \(stageName)."
    case .blocked:
      return "\(name) is blocked in \(stageName)" + (blocker.map { ": \($0)" } ?? ".")
    case .waiting:
      if let question { return "\(name) asked: \(question)" }

      return isChat ? "\(name) is waiting for your reply." : "\(name) waits for you in \(stageName)."
    case .stopped: return isChat ? "\(name) is stopped." : "\(name) is stopped in \(stageName)."
    case .completed:
      let pull = pulls.last.map { " Its pull request is number \($0.number)." } ?? ""

      return "\(name) is done.\(pull)"
    case .other(let raw): return "\(name) is \(raw)."
    }
  }
}

enum Spoken {
  static func count(_ number: Int, _ noun: String) -> String {
    let words = ["No", "One", "Two", "Three", "Four", "Five", "Six", "Seven", "Eight", "Nine", "Ten"]
    let plural = number == 1 ? noun : noun + "s"

    return "\(number < words.count ? words[number] : String(number)) \(plural)"
  }

  static func clip(_ title: String, words limit: Int = 7) -> String {
    title.split(separator: " ").prefix(limit).joined(separator: " ").trimmingCharacters(in: .punctuationCharacters)
  }
}
