import SwiftUI
import VisorKit

/// What an `@` can name: files in the conversation's folder, subagents, other conversations and
/// models, as the web composer offers them.
@Observable
final class MentionSearch {
  struct Option: Identifiable, Hashable {
    enum Kind: String {
      case file = "Files"
      case agent = "Agents"
      case conversation = "Conversations"
      case model = "Models"
    }

    let kind: Kind
    let token: String
    let label: String
    var detail: String = ""

    var id: String { kind.rawValue + token }
  }

  private(set) var options: [Option] = []
  /// The agent definitions, read at the first `@` rather than at every letter after it.
  @ObservationIgnored private var agents: [Agent]?

  nonisolated private struct Agent: Decodable {
    let name: String
    let description: String
  }

  nonisolated private struct Files: Decodable {
    struct File: Decodable { let path: String }

    let files: [File]?
  }

  /// The word being typed after an `@`, if the cursor's word is one.
  static func query(in text: String) -> String? {
    guard let word = text.split(omittingEmptySubsequences: false, whereSeparator: \.isWhitespace).last,
      word.hasPrefix("@")
    else { return nil }

    return String(word.dropFirst())
  }

  static func replacing(query: String, in text: String, with token: String) -> String {
    String(text.dropLast(query.count + 1)) + "@" + token + " "
  }

  func search(_ query: String, app: AppModel, client: VisorClient?, ticket: Ticket?) async {
    // A moment after typing stops, so each keystroke doesn't ask Visor twice.
    try? await Task.sleep(for: .milliseconds(200))

    guard !Task.isCancelled else { return }

    let lowered = query.lowercased()
    let matches = { (text: String) in lowered.isEmpty || text.lowercased().contains(lowered) }
    var found: [Option] = []

    if let folder = ticket?.workspace ?? ticket?.repository, !query.isEmpty, let client {
      let path = VisorClient.path("/api/code/search", ["folder": folder, "q": query])
      let files = (try? await client.get(path, as: Files.self))?.files ?? []

      found += files.prefix(4).map { Option(kind: .file, token: $0.path, label: $0.path) }
    }

    if agents == nil, let client { agents = try? await client.get("/api/agent-definitions", as: [Agent].self) }

    if let agents {
      found += agents.filter { matches($0.name) }.prefix(3).map {
        Option(kind: .agent, token: $0.name, label: "@" + $0.name, detail: $0.description)
      }
    }

    found += (app.dashboard?.conversations ?? [])
      .filter { $0.key != ticket?.key && (matches($0.summary) || matches($0.key)) }
      .prefix(3)
      .map { Option(kind: .conversation, token: $0.key, label: $0.shownKey ?? "", detail: $0.summary) }

    found += app.models.filter { matches($0.name) }.prefix(3).map {
      Option(kind: .model, token: $0.reference, label: "@" + $0.shortName, detail: "Ask \($0.shortName) this once")
    }

    guard !Task.isCancelled else { return }

    options = found
  }
}

struct MentionPanel: View {
  let search: MentionSearch
  let pick: (String) -> Void

  var body: some View {
    let groups = Dictionary(grouping: search.options, by: \.kind)

    ScrollView {
      VStack(alignment: .leading, spacing: 4) {
        ForEach([MentionSearch.Option.Kind.file, .agent, .conversation, .model], id: \.self) { kind in
          if let options = groups[kind] {
            Text(kind.rawValue).font(.caption.weight(.semibold)).foregroundStyle(Palette.dim).padding(.horizontal, 12)
              .padding(.top, 6)

            ForEach(options) { option in
              Button {
                pick(option.token)
              } label: {
                HStack(spacing: 10) {
                  Image(systemName: symbol(kind)).foregroundStyle(
                    kind == .model ? Palette.clay : kind == .agent ? Palette.purple : Palette.blue)
                  Text(option.label).font(.mono(15)).foregroundStyle(kind == .agent ? Palette.purple : Palette.text)
                    .lineLimit(1)
                  Text(option.detail).font(.subheadline).foregroundStyle(Palette.muted).lineLimit(1)
                  Spacer(minLength: 0)
                }
                .padding(.horizontal, 12)
                .padding(.vertical, 8)
                .contentShape(.rect)
              }
              .buttonStyle(.plain)
            }
          }
        }
      }
      .padding(6)
    }
    .frame(maxHeight: 320)
    .fixedSize(horizontal: false, vertical: true)
    .glassEffect(Palette.glass, in: .rect(cornerRadius: 22))
    .opacity(search.options.isEmpty ? 0 : 1)
  }

  private func symbol(_ kind: MentionSearch.Option.Kind) -> String {
    switch kind {
    case .file: "doc"
    case .agent: "person.crop.circle.badge.checkmark"
    case .conversation: "bubble.left"
    case .model: "asterisk"
    }
  }
}
