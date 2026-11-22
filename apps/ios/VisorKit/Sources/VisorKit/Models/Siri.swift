import Foundation

/// Something of Visor's that Spotlight finds and Siri names, read from the dashboard the app already
/// has: a conversation, a pull request one links, or an open todo.
public struct SearchItem: Sendable, Hashable, Identifiable {
  public enum Kind: String, Sendable {
    case conversation, pullRequest, todo
  }

  public let kind: Kind
  /// The conversation's key, `<owner>/<repo>#<number>` for a pull request, or the todo's id.
  public let id: String
  public let title: String
  public let subtitle: String
  /// More words to match on: a description, notes, a branch.
  public let text: String
  /// Other names it goes by, like a ticket's key said as "TEST 428".
  public let synonyms: [String]
  public let link: DeepLink
  /// When it's due, for a todo.
  public let due: Date?
}

public enum SearchItems {
  /// Everything worth finding, conversations first.
  public static func all(_ dashboard: Dashboard) -> [SearchItem] {
    conversations(dashboard) + pullRequests(dashboard) + todos(dashboard)
  }

  /// Open conversations, the most recently active first.
  public static func conversations(_ dashboard: Dashboard) -> [SearchItem] {
    dashboard.conversations.filter { !$0.isArchived }.sorted { $0.updated > $1.updated }.map(item)
  }

  public static func item(_ ticket: Ticket) -> SearchItem {
    let key = ticket.shownKey

    return SearchItem(
      kind: .conversation, id: ticket.key, title: ticket.summary,
      subtitle: [key ?? "Chat", ticket.statusLine].joined(separator: " · "),
      text: [ticket.description, ticket.branch, ticket.repository].compactMap { $0 }.joined(separator: "\n"),
      synonyms: key.map { [$0, $0.replacingOccurrences(of: "-", with: " ")] } ?? [],
      link: .chat(ticket.key), due: nil)
  }

  /// The pull requests conversations link, each once, under the conversation's title.
  public static func pullRequests(_ dashboard: Dashboard) -> [SearchItem] {
    var seen = Set<String>()

    return dashboard.conversations.filter { !$0.isArchived }.sorted { $0.updated > $1.updated }.flatMap { ticket in
      (ticket.pullRequests ?? ticket.pullRequest.map { [$0] } ?? []).compactMap { pull -> SearchItem? in
        guard let repository = repository(pull.url) else { return nil }

        let id = "\(repository)#\(pull.number)"

        guard seen.insert(id).inserted else { return nil }

        let name = repository.split(separator: "/").last.map(String.init) ?? repository

        return SearchItem(
          kind: .pullRequest, id: id, title: ticket.summary,
          subtitle: (["\(name)#\(pull.number)"] + [ticket.shownKey].compactMap { $0 }).joined(separator: " · "),
          text: [ticket.branch, pull.url].compactMap { $0 }.joined(separator: "\n"),
          synonyms: ["pull request \(pull.number)", "PR \(pull.number)"],
          link: .pull(repository: repository, number: pull.number), due: nil)
      }
    }
  }

  /// The `<owner>/<repo>` of a GitHub pull request's address.
  static func repository(_ address: String) -> String? {
    guard let url = URL(string: address), url.host() == "github.com" else { return nil }

    let parts = url.pathComponents.filter { $0 != "/" }

    guard parts.count >= 4, parts[2] == "pull" else { return nil }

    return "\(parts[0])/\(parts[1])"
  }

  /// The owner's open todos, in list order.
  public static func todos(_ dashboard: Dashboard) -> [SearchItem] {
    (dashboard.todos ?? []).filter { !$0.done }.map {
      SearchItem(
        kind: .todo, id: $0.id, title: $0.title, subtitle: "Todo", text: $0.notes, synonyms: [], link: .todos,
        due: $0.due)
    }
  }

  /// The items a spoken or typed name could mean, the best match first: a key ("test 428", "428"),
  /// then a title holding the words in order, then one holding all of them.
  public static func matching(_ text: String, in items: [SearchItem]) -> [SearchItem] {
    let words = Self.words(text)

    guard !words.isEmpty else { return [] }

    let joined = words.joined()
    let phrase = words.joined(separator: " ")

    // Its own key first, then a key it goes by, like a chat's linked ticket.
    func rank(_ item: SearchItem) -> Int? {
      for (place, name) in ([item.id] + item.synonyms).enumerated() {
        let key = Self.words(name).joined()
        let rank = place == 0 ? 0 : 1

        if key == joined { return rank }

        // A bare number names the ticket whose key ends in it.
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

  /// Lowercased words without punctuation, with a ticket key's letters and digits apart: "TEST-428"
  /// reads as "test 428".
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

/// What Spotlight needs told since it was last told: what's new or changed, and what's gone.
public struct SearchIndexChanges: Sendable, Equatable {
  public let changed: [SearchItem]
  public let removed: [SearchItem]

  public init(from old: [SearchItem], to new: [SearchItem]) {
    let before = Dictionary(old.map { ($0.indexKey, $0) }, uniquingKeysWith: { first, _ in first })
    let after = Set(new.map(\.indexKey))

    changed = new.filter { before[$0.indexKey] != $0 }
    removed = old.filter { !after.contains($0.indexKey) }
  }

  public var isEmpty: Bool { changed.isEmpty && removed.isEmpty }
}

extension SearchItem {
  var indexKey: String { "\(kind.rawValue):\(id)" }
}

extension Needs {
  /// The approve action Needs you offers for a conversation, which says the stage it starts; nil when
  /// the server doesn't offer one.
  public func approval(for key: String) -> NeedRow.Action? {
    rows.filter { $0.conversation == key }.flatMap(\.actions).first { $0.id == "approve" }
  }

  /// Needs you said out loud, as Siri answers "What needs me?": how many, and the first few by
  /// name, in the server's order. `short` is the line shown above the snippet.
  public var spoken: (full: String, short: String) {
    guard !rows.isEmpty else { return ("Nothing needs you right now.", "Nothing needs you.") }

    let count = Spoken.count(rows.count, "thing")
    let verb = rows.count == 1 ? "needs" : "need"
    let short = "\(count) \(verb) you."
    let named = Spoken.list(rows.prefix(3).map(\.spoken))

    if rows.count <= 3 { return ("\(count) \(verb) you: \(named).", short) }

    return ("\(short) The first three: \(named).", short)
  }
}

extension NeedRow {
  /// The row in a few words: what it is and what it asks.
  public var spoken: String {
    // A chat's title is often its whole first message, so a chat goes by "a chat".
    let name = ref.flatMap { JiraKey.matches($0) ? $0 : nil } ?? (conversation == nil ? Spoken.clip(title) : "a chat")

    switch need {
    case .approval: return "\(name) waits for your approval"
    case .question: return "\(name) has a question for you"
    case .blocked: return "\(name) is blocked"
    case .review: return "\(name) needs your review"
    case .event: return ref.map { "\(Spoken.clip(title)) at \($0)" } ?? Spoken.clip(title)
    case .todo: return "\(Spoken.clip(title)) is \(detail.hasPrefix("Overdue") ? "overdue" : "due")"
    case .other:
      let first = detail.components(separatedBy: " · ").first ?? detail

      return first.isEmpty ? name : "\(name), \(first.prefix(1).lowercased() + first.dropFirst())"
    }
  }
}

extension Ticket {
  /// How it's doing, as Siri answers "How's TEST-428 doing?": its stage, what it's doing, and what
  /// it waits on.
  public var spokenStatus: String {
    let name = shownKey ?? "The chat"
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
      let pull = (pullRequests?.last ?? pullRequest).map { " Its pull request is number \($0.number)." } ?? ""

      return "\(name) is done.\(pull)"
    case .other(let raw): return "\(name) is \(raw)."
    }
  }
}

/// Wording for things said out loud.
enum Spoken {
  /// "Three things", spelled out to ten.
  static func count(_ number: Int, _ noun: String) -> String {
    let words = ["No", "One", "Two", "Three", "Four", "Five", "Six", "Seven", "Eight", "Nine", "Ten"]
    let plural = number == 1 ? noun : noun + "s"

    return "\(number < words.count ? words[number] : String(number)) \(plural)"
  }

  /// "A", "A and B", or "A, B, and C".
  static func list(_ items: [String]) -> String {
    switch items.count {
    case 0: ""
    case 1: items[0]
    case 2: "\(items[0]) and \(items[1])"
    default: items.dropLast().joined(separator: ", ") + ", and " + (items.last ?? "")
    }
  }

  /// A title cut to its first few words.
  static func clip(_ title: String, words limit: Int = 7) -> String {
    title.split(separator: " ").prefix(limit).joined(separator: " ").trimmingCharacters(in: .punctuationCharacters)
  }
}
