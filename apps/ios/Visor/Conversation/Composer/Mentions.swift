import SwiftUI
import VisorKit

@Observable
final class MentionSearch {
  struct Option: Identifiable, Hashable {
    enum Kind: String {
      case file = "Files"
      case agent = "Agents"
      case conversation = "Conversations"
      case instance = "Instances"
      case model = "Models"
    }

    enum Mark: Hashable {
      case symbol(String)
      case agent(icon: String?, color: String?)
      case instance(LinkMember)
      case provider(String)
    }

    let kind: Kind
    let token: String
    let label: String
    var detail: String = ""
    let mark: Mark

    var id: String { kind.rawValue + token }
  }

  private(set) var options: [Option] = []

  var ordered: [Option] { Self.kinds.flatMap { kind in options.filter { $0.kind == kind } } }

  fileprivate static let kinds: [Option.Kind] = [.file, .agent, .conversation, .instance, .model]
  @ObservationIgnored private var agents: [AgentDefinition]?
  @ObservationIgnored private var remote: [RemoteChat]?

  static func query(in text: String) -> String? {
    guard let word = text.split(omittingEmptySubsequences: false, whereSeparator: \.isWhitespace).last,
      word.hasPrefix("@")
    else { return nil }

    return String(word.dropFirst())
  }

  static func replacing(query: String, in text: String, with token: String) -> String {
    String(text.dropLast(query.count + 1)) + "@" + token + " "
  }

  func search(_ query: String, app: AppModel, client: VisorClient?, directory: String?, ticket: String?) async {
    try? await Task.sleep(for: SearchRules.mentionPause)

    guard !Task.isCancelled else { return }

    let lowered = query.lowercased()
    let matches = { (text: String) in lowered.isEmpty || text.lowercased().contains(lowered) }
    var found: [Option] = []

    if let directory, !query.isEmpty, let client {
      let files = (try? await client.searchCode(query, in: directory)) ?? []

      found += files.prefix(4).map { Option(kind: .file, token: $0, label: $0, mark: .symbol("doc")) }
    }

    if agents == nil, let client { agents = try? await client.agentDefinitions() }

    if let agents {
      found += agents.filter { matches($0.name) }.prefix(3).map {
        Option(
          kind: .agent, token: MentionHandle.of($0.name), label: "@" + $0.name, detail: $0.description,
          mark: .agent(icon: $0.icon, color: $0.color))
      }
    }

    found += (app.dashboard?.conversations ?? [])
      .filter { $0.key != ticket && (matches($0.summary) || matches($0.key)) }
      .prefix(3)
      .map {
        Option(
          kind: .conversation, token: $0.key, label: $0.shownKey ?? "", detail: $0.summary, mark: .symbol("bubble.left")
        )
      }

    found += await instances(matches, app: app, client: client, ticket: ticket)

    found += app.catalog.models.filter { ModelSearch.mentions($0, query: query) }.prefix(3).map {
      Option(
        kind: .model, token: $0.reference, label: "@" + $0.shortName, detail: "Ask \($0.shortName) this once",
        mark: .provider($0.provider))
    }

    guard !Task.isCancelled else { return }

    options = found
  }

  func files(_ query: String, client: VisorClient?, directory: String) async {
    try? await Task.sleep(for: SearchRules.mentionPause)

    guard !Task.isCancelled, !query.isEmpty, let client else { return }

    let found = (try? await client.searchCode(query, in: directory)) ?? []

    guard !Task.isCancelled else { return }

    options = found.prefix(8).map { Option(kind: .file, token: $0, label: $0, mark: .symbol("doc")) }
  }

  private func instances(
    _ matches: (String) -> Bool, app: AppModel, client: VisorClient?, ticket: String?
  ) async -> [Option] {
    let others = app.group.link?.others ?? []

    guard !others.isEmpty else { return [] }

    if remote == nil, let ticket, let client { remote = try? await client.remoteChats(ticket) }

    let linked = others.filter { matches($0.name) }.prefix(3).map {
      Option(
        kind: .instance, token: MentionHandle.of($0.name), label: MentionHandle.token($0.name),
        detail: URL(string: $0.url)?.host() ?? $0.url, mark: .instance($0))
    }

    let chats = (remote ?? []).filter { matches($0.summary) || matches($0.instance.name) }.prefix(3).map {
      let token = "\(MentionHandle.of($0.instance.name)):\($0.number)"
      let url = $0.instance.url
      let member = others.first { $0.url == url } ?? LinkMember(url: url, name: $0.instance.name)

      return Option(kind: .instance, token: token, label: "@" + token, detail: $0.summary, mark: .instance(member))
    }

    return Array(linked) + Array(chats)
  }
}

struct MentionPanel: View {
  let search: MentionSearch
  var chosen: MentionSearch.Option.ID?
  let pick: (String) -> Void

  var body: some View {
    let groups = Dictionary(grouping: search.options, by: \.kind)

    ScrollView {
      VStack(alignment: .leading, spacing: 4) {
        ForEach(MentionSearch.kinds, id: \.self) { kind in
          if let options = groups[kind] {
            Text(kind.rawValue).font(ChatFont.caption.weight(.semibold)).foregroundStyle(Palette.dim).padding(
              .horizontal, 12
            )
            .padding(.top, 6)

            ForEach(options) { option in
              Button {
                pick(option.token)
              } label: {
                HStack(spacing: 10) {
                  mark(option)
                  Text(option.label).font(.mono(15)).foregroundStyle(labelColor(option))
                    .lineLimit(1)
                  Text(option.detail).font(ChatFont.subheadline).foregroundStyle(Palette.muted).lineLimit(1)
                  Spacer(minLength: 0)
                }
                .padding(.horizontal, 12)
                .padding(.vertical, 8)
                .background(option.id == chosen ? Palette.accentSoft : .clear, in: .rect(cornerRadius: 12))
                .contentShape(.rect)
              }
              .buttonStyle(.plain)
            }
          }
        }
      }
      .padding(ComposerLook.menuInset)
    }
    .frame(maxHeight: 320)
    .fixedSize(horizontal: false, vertical: true)
    .scrollEdgeFades()
    .composerMenuChrome("Mentions")
    .opacity(search.options.isEmpty ? 0 : 1)
  }

  private func labelColor(_ option: MentionSearch.Option) -> Color {
    if case .agent(_, let color) = option.mark { return Palette.named(StageAgent.tone(color)) }

    return Palette.text
  }

  @ViewBuilder
  private func mark(_ option: MentionSearch.Option) -> some View {
    switch option.mark {
    case .symbol(let name):
      Image(systemName: name).foregroundStyle(Palette.blue)
    case .agent(let icon, let color):
      SubagentIcon(icon: icon, role: nil, color: color, size: 16).frame(width: 20)
    case .instance(let member): InstanceBadge(instance: member, size: 20)
    case .provider(let provider): ProviderMark(provider: provider, size: 16)
    }
  }
}
