import SwiftUI
import VisorKit

@Observable
final class MentionSearch {
  struct Option: Identifiable, Hashable {
    enum Kind: String {
      case instance = "Instances"
      case runningAgent = "Running agents"
      case agent = "Agents"
      case workflow = "Workflows"
      case council = "Councils"
      case conversation = "Conversations"
      case model = "Models"
      case file = "Files"
    }

    let kind: Kind
    let token: String
    let label: String
    var detail: String = ""
    let mention: Mention
    var disabled = false
    var addsSpace = true
    var filePath: String?

    var id: String { kind.rawValue + ":" + token }

    #if os(macOS)
      fileprivate var shown: (name: String, note: String) { (name, note) }

      private var name: String {
        if case .remoteChat(let chat, _) = mention { chat.summary } else { mention.name }
      }

      private var note: String {
        switch mention {
        case .workflow, .remoteChat: token
        case .chat: label == token ? "" : label
        case .file: detail.isEmpty ? (token as NSString).deletingLastPathComponent : detail
        case .newAgent: "Start a general helper"
        case .instance, .agent, .definition, .council, .model: detail
        }
      }
    #else
      fileprivate var shown: (name: String, note: String) { (label, detail) }
    #endif
  }

  private(set) var options: [Option] = []

  var ordered: [Option] { Self.kinds.flatMap { kind in options.filter { $0.kind == kind } } }

  fileprivate static let kinds: [Option.Kind] = [
    .instance, .runningAgent, .agent, .workflow, .council, .model, .file, .conversation,
  ]

  @ObservationIgnored private var queries: QueryStore?
  @ObservationIgnored private var asked: Asked?

  private var definitions: [AgentDefinition] { queries?[MentionService.definitions].value ?? [] }
  private var workflows: [WorkflowName] { queries?[MentionService.workflows].value ?? [] }
  private var councils: [CouncilFile] { queries?[MentionService.councils].value ?? [] }
  private var remote: [RemoteChat] {
    asked?.ticket.flatMap { queries?[MentionService.remoteChats($0)].value } ?? []
  }

  private struct Asked {
    let query: String
    let name: String
    let level: String?
    let wanted: String
    let app: AppModel
    let instances: [LinkMember]
    let ticket: String?
    let runningAgents: [StageAgent]
    var files: [Option]

    init(
      _ query: String, app: AppModel, instances: [LinkMember], ticket: String?, runningAgents: [StageAgent],
      files: [Option]
    ) {
      let colon = query.lastIndex(of: ":")

      self.query = query
      name = colon.map { String(query[..<$0]) } ?? query
      level = colon.map { String(query[query.index(after: $0)...]) }
      wanted = MentionQuery.squash(name)
      self.app = app
      self.instances = instances
      self.ticket = ticket
      self.runningAgents = runningAgents
      self.files = files
    }

    func matches(_ text: String) -> Bool { wanted.isEmpty || MentionQuery.squash(text).contains(wanted) }
  }

  static func query(in text: String) -> String? {
    MentionQuery.find(in: text, selectionStart: text.utf16.count)?.query
  }

  func search(
    _ query: String, app: AppModel, client: VisorClient?, instances: [LinkMember], directory: String?, ticket: String?,
    runningAgents: [StageAgent] = [], fileLimitReached: Bool = false
  ) async {
    try? await Task.sleep(for: SearchRules.mentionPause)

    guard !Task.isCancelled else { return }

    let asking = Asked(
      query, app: app, instances: instances, ticket: ticket, runningAgents: runningAgents,
      files: directory == nil ? [] : asked?.files ?? [])

    asked = asking
    queries = client.map { app.queries(for: $0) }
    loadSources(ticket: ticket, linked: !instances.isEmpty)
    show()

    guard let directory, let client, asking.level == nil, narrowed(asking) == nil else { return }

    let found = (try? await client.searchCode(query, in: directory)) ?? []

    guard !Task.isCancelled else { return }

    asked?.files = MentionQuery.rankFiles(query: query, paths: found).prefix(12).map { path in
      Option(
        kind: .file, token: path, label: path,
        detail: fileLimitReached ? "File limit reached" : "",
        mention: .file(path), disabled: fileLimitReached, filePath: path)
    }
    show()
  }

  private func show() {
    guard let asked else { return }

    options = narrowed(asked) ?? everything(asked)
  }

  private func narrowed(_ asked: Asked) -> [Option]? {
    modelThinkingOptions(
      query: asked.query, name: asked.name, level: asked.level, models: asked.app.catalog.models)
      ?? prefixedOptions(
        name: asked.name, level: asked.level, rules: MentionRules.shared, instances: asked.instances)
  }

  private func everything(_ asked: Asked) -> [Option] {
    let rules = MentionRules.shared
    let matches = asked.matches
    var found: [Option] = []

    found += instanceOptions(asked.instances, matches: matches)
    found += runningAgentOptions(asked.runningAgents, matches: matches, prefix: rules.agentPrefix)
    found += definitionOptions(matches: matches, newAgent: rules.newAgent)
    found += workflowOptions(matches: matches, prefix: rules.workflowPrefix)
    found += councilOptions(matches: matches, prefix: rules.councilPrefix)
    found += modelOptions(models: asked.app.catalog.models, query: asked.name, level: asked.level)

    if asked.level == nil { found += asked.files }

    found += localConversationOptions(app: asked.app, ticket: asked.ticket, matches: matches)

    return found
  }

  func files(_ query: String, client: VisorClient?, directory: String) async {
    try? await Task.sleep(for: SearchRules.mentionPause)

    guard !Task.isCancelled, !query.isEmpty, let client else { return }

    let found = (try? await client.searchCode(query, in: directory)) ?? []

    guard !Task.isCancelled else { return }

    options = MentionQuery.rankFiles(query: query, paths: found).prefix(8).map {
      Option(kind: .file, token: $0, label: $0, mention: .file($0), filePath: $0)
    }
  }

  private func loadSources(ticket: String?, linked: Bool) {
    load(MentionService.definitions)
    load(MentionService.workflows)
    load(MentionService.councils)

    if let ticket, linked { load(MentionService.remoteChats(ticket)) }
  }

  private func load<Value>(_ query: Query<Value>) {
    guard let list = queries?[query], list.stale else { return }

    Task {
      await list.load()
      show()
    }
  }

  private func modelThinkingOptions(
    query: String, name: String, level: String?, models: [ModelOption]
  ) -> [Option]? {
    let whole = models.first { $0.reference == query }
    let picked = whole ?? models.first { $0.reference == name }

    guard let picked, !picked.thinkingLevels.isEmpty else { return nil }

    let prefix = whole == nil ? level?.lowercased() : nil
    var rows: [Option] = []

    if prefix == nil {
      rows.append(
        Option(
          kind: .model, token: picked.reference, label: "@" + picked.shortName,
          detail: "Default thinking", mention: .model(picked, nil)))
    }

    rows += picked.thinkingLevels
      .filter { level in prefix.map { level.rawValue.hasPrefix($0) } ?? true }
      .map { level in
        Option(
          kind: .model, token: "\(picked.reference):\(level.rawValue)",
          label: "@\(picked.shortName):\(level.rawValue)", detail: "Thinking \(level.rawValue)",
          mention: .model(picked, level))
      }

    return rows
  }

  private func prefixedOptions(
    name: String, level: String?, rules: MentionRules, instances: [LinkMember]
  ) -> [Option]? {
    guard let level else { return nil }

    let prefix = name + ":"

    if prefix == rules.workflowPrefix {
      let wanted = MentionQuery.squash(level)

      return workflowOptions(
        matches: { wanted.isEmpty || MentionQuery.squash($0).contains(wanted) }, prefix: rules.workflowPrefix)
    }

    if prefix == rules.councilPrefix {
      let wanted = MentionQuery.squash(level)

      return councilOptions(
        matches: { wanted.isEmpty || MentionQuery.squash($0).contains(wanted) }, prefix: rules.councilPrefix)
    }

    let handle = name.lowercased()
    let chats = remote.filter { MentionHandle.of($0.instance.name) == handle }

    guard !chats.isEmpty else { return nil }

    return chats.filter { String($0.number).hasPrefix(level) }.map { remoteOption($0, instances: instances) }
  }

  private func remoteOption(_ chat: RemoteChat, instances: [LinkMember]) -> Option {
    let token = "\(MentionHandle.of(chat.instance.name)):\(chat.number)"

    return Option(
      kind: .instance, token: token, label: "@" + token, detail: chat.summary,
      mention: .remoteChat(chat, on: chat.member(among: instances)))
  }

  private func runningAgentOptions(
    _ running: [StageAgent], matches: (String) -> Bool, prefix: String
  ) -> [Option] {
    running
      .filter { matches($0.name) || matches($0.role) || matches($0.id) }
      .prefix(5)
      .map { agent in
        Option(
          kind: .runningAgent, token: prefix + agent.id, label: "@" + agent.name, detail: agent.statusLabel,
          mention: .agent(agent))
      }
  }

  private func definitionOptions(matches: (String) -> Bool, newAgent: String) -> [Option] {
    var result: [Option] =
      definitions
      .filter { matches($0.name) || matches($0.description) }
      .prefix(4)
      .map {
        Option(
          kind: .agent, token: MentionHandle.of($0.name), label: "@" + $0.name, detail: $0.description,
          mention: .definition($0))
      }

    if matches("New subagent") || matches("general helper") || matches(newAgent) {
      result.append(
        Option(
          kind: .agent, token: newAgent, label: "@" + newAgent, detail: "New subagent",
          mention: .newAgent))
    }

    return result
  }

  private func workflowOptions(matches: (String) -> Bool, prefix: String) -> [Option] {
    workflows
      .filter { matches($0.name) || matches($0.id) || matches(prefix) }
      .prefix(4)
      .map { workflow in
        Option(
          kind: .workflow, token: prefix + workflow.id, label: "@" + prefix + workflow.id, detail: workflow.name,
          mention: .workflow(workflow))
      }
  }

  private func councilOptions(matches: (String) -> Bool, prefix: String) -> [Option] {
    councils
      .filter { matches($0.name) || matches($0.description ?? "") || matches(prefix) }
      .prefix(4)
      .map { council in
        Option(
          kind: .council, token: prefix + council.name, label: "@" + prefix + council.name,
          detail: Self.about(council),
          mention: .council(council), disabled: council.lineup == nil)
      }
  }

  private static func about(_ council: CouncilFile) -> String {
    #if os(macOS)
      council.lineup == nil ? council.title : council.description ?? council.title
    #else
      council.title
    #endif
  }

  private func localConversationOptions(
    app: AppModel, ticket: String?, matches: (String) -> Bool
  ) -> [Option] {
    (app.dashboard?.conversations ?? [])
      .filter { $0.key != ticket && (matches($0.summary) || matches($0.key)) }
      .prefix(3)
      .map {
        Option(
          kind: .conversation, token: $0.key, label: $0.shownKey ?? $0.key, detail: $0.summary,
          mention: .chat(key: $0.key, summary: $0.summary))
      }
  }

  private func modelOptions(models: [ModelOption], query: String, level: String?) -> [Option] {
    let matching = models.filter {
      ModelSearch.mentions($0, query: query) || MentionQuery.squash($0.name).contains(MentionQuery.squash(query))
        || MentionQuery.squash($0.id).contains(MentionQuery.squash(query))
    }
    .prefix(8)

    if let level {
      let lowered = level.lowercased()

      return matching.flatMap { model in
        model.thinkingLevels.filter { $0.rawValue.hasPrefix(lowered) }.map { option in
          Option(
            kind: .model, token: "\(model.reference):\(option.rawValue)",
            label: "@\(model.shortName):\(option.rawValue)", detail: "Thinking \(option.rawValue)",
            mention: .model(model, option))
        }
      }
      .prefix(8)
      .map(\.self)
    }

    return matching.map { model in
      Option(
        kind: .model, token: model.reference, label: "@" + model.shortName,
        detail: "Ask \(model.shortName) this once", mention: .model(model, nil),
        addsSpace: model.thinkingLevels.isEmpty)
    }
  }

  private func instanceOptions(_ instances: [LinkMember], matches: (String) -> Bool) -> [Option] {
    guard !instances.isEmpty else { return [] }

    let linked = instances.filter { matches($0.name) }.prefix(3).map {
      Option(
        kind: .instance, token: MentionHandle.of($0.name), label: MentionHandle.token($0.name),
        detail: $0.place, mention: .instance($0))
    }

    let chats = remote.filter { matches($0.summary) || matches($0.instance.name) }.prefix(3).map {
      remoteOption($0, instances: instances)
    }

    return Array(linked) + Array(chats)
  }
}

struct MentionPanel: View {
  let search: MentionSearch
  var chosen: MentionSearch.Option.ID?
  let pick: (MentionSearch.Option) -> Void

  var body: some View {
    let groups = Dictionary(grouping: search.options, by: \.kind)

    ScrollViewReader { reader in
      ScrollView {
        VStack(alignment: .leading, spacing: 2) {
          ForEach(MentionSearch.kinds, id: \.self) { kind in
            if let options = groups[kind] {
              Text(kind.rawValue).font(ChatFont.caption.weight(.semibold)).foregroundStyle(Palette.dim)
                .padding(.horizontal, 12)
                .padding(.top, 6)

              ForEach(options) { option in
                Button {
                  if !option.disabled { pick(option) }
                } label: {
                  HStack(spacing: 10) {
                    MentionMark(mention: option.mention, inMenu: true).frame(width: ComposerLook.mentionMark)
                    Text(option.shown.name).font(ComposerLook.mentionName).foregroundStyle(labelColor(option))
                      .lineLimit(1)
                    Text(option.shown.note).font(ComposerLook.menuDetail).foregroundStyle(Palette.muted).lineLimit(1)
                    Spacer(minLength: 0)
                  }
                  .composerMenuRow(chosen: option.id == chosen)
                  .opacity(option.disabled ? 0.5 : 1)
                  .contentShape(.rect)
                }
                .buttonStyle(.plain)
                .disabled(option.disabled)
                .id(option.id)
              }
            }
          }
        }
        .padding(ComposerLook.menuInset)
      }
      .onChange(of: chosen) {
        if let chosen { reader.scrollTo(chosen) }
      }
    }
    .frame(maxHeight: 240)
    .fixedSize(horizontal: false, vertical: true)
    .scrollEdgeFades()
    .composerMenuChrome("Mentions")
    .opacity(search.options.isEmpty ? 0 : 1)
  }

  private func labelColor(_ option: MentionSearch.Option) -> Color {
    option.mention.tone.map(Palette.named) ?? Palette.text
  }
}
