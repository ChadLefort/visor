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

    enum Mark: Hashable {
      case symbol(String)
      case agent(icon: String?, role: String?, color: String?)
      case instance(LinkMember)
      case provider(String)
    }

    let kind: Kind
    let token: String
    let label: String
    var detail: String = ""
    let mark: Mark
    var disabled = false
    var addsSpace = true
    var filePath: String?

    var id: String { kind.rawValue + ":" + token }

    #if os(macOS)
      fileprivate var shown: (name: String, note: String) {
        switch kind {
        case .workflow: (detail, token)
        case .council: ("Council · " + token.dropFirst(MentionRules.shared.councilPrefix.count), detail)
        case .conversation: (detail, label == token ? "" : label)
        case .file:
          (
            (token as NSString).lastPathComponent,
            detail.isEmpty ? (token as NSString).deletingLastPathComponent : detail
          )
        case .agent where token == MentionRules.shared.newAgent: (detail, "Start a general helper")
        case .instance, .runningAgent, .agent, .model:
          (label.hasPrefix("@") ? String(label.dropFirst()) : label, detail)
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

  @ObservationIgnored private var agents: [AgentDefinition]?
  @ObservationIgnored private var remote: [RemoteChat]?
  @ObservationIgnored private var workflows: [WorkflowName]?
  @ObservationIgnored private var councils: [CouncilFile]?
  @ObservationIgnored private var loading: Set<Source> = []
  @ObservationIgnored private var asked: Asked?

  private enum Source { case agents, workflows, councils, remote }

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

  func knownTokens(
    app: AppModel, instances: [LinkMember], runningAgents: [StageAgent], fileMentions: [FileMention]
  ) -> Set<String> {
    let rules = MentionRules.shared
    var tokens: Set<String> = [rules.newAgent]

    for file in fileMentions { tokens.insert(file.path) }

    for agent in runningAgents { tokens.insert(rules.agentPrefix + agent.id) }

    for definition in agents ?? [] { tokens.insert(MentionHandle.of(definition.name)) }

    for member in instances { tokens.insert(MentionHandle.of(member.name)) }

    for chat in remote ?? [] {
      tokens.insert("\(MentionHandle.of(chat.instance.name)):\(chat.number)")
    }

    for conversation in app.dashboard?.conversations ?? [] { tokens.insert(conversation.key) }

    for workflow in workflows ?? [] { tokens.insert(rules.workflowPrefix + workflow.id) }

    for council in councils ?? [] { tokens.insert(rules.councilPrefix + council.name) }

    for model in app.catalog.models {
      tokens.insert(model.reference)
      for level in model.thinkingLevels { tokens.insert("\(model.reference):\(level.rawValue)") }
    }

    return tokens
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
    loadSources(client: client, ticket: ticket, linked: !instances.isEmpty)
    show()

    guard let directory, let client, asking.level == nil, narrowed(asking) == nil else { return }

    let found = (try? await client.searchCode(query, in: directory)) ?? []

    guard !Task.isCancelled else { return }

    asked?.files = MentionQuery.rankFiles(query: query, paths: found).prefix(12).map { path in
      Option(
        kind: .file, token: path, label: path,
        detail: fileLimitReached ? "File limit reached" : "",
        mark: .symbol("doc"), disabled: fileLimitReached, filePath: path)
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
      Option(kind: .file, token: $0, label: $0, mark: .symbol("doc"), filePath: $0)
    }
  }

  private func loadSources(client: VisorClient?, ticket: String?, linked: Bool) {
    guard let client else { return }

    if agents == nil { load(.agents) { self.agents = try? await client.agentDefinitions() } }

    if workflows == nil {
      load(.workflows) { self.workflows = (try? await RunWorkflows.load(client))?.choices }
    }

    if councils == nil { load(.councils) { self.councils = try? await client.allCouncils() } }

    if remote == nil, let ticket, linked {
      load(.remote) { self.remote = try? await client.remoteChats(ticket) }
    }
  }

  private func load(_ source: Source, _ read: @escaping () async -> Void) {
    guard loading.insert(source).inserted else { return }

    Task {
      await read()
      loading.remove(source)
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
          detail: "Default thinking", mark: .provider(picked.provider)))
    }

    rows += picked.thinkingLevels
      .filter { level in prefix.map { level.rawValue.hasPrefix($0) } ?? true }
      .map { level in
        Option(
          kind: .model, token: "\(picked.reference):\(level.rawValue)",
          label: "@\(picked.shortName):\(level.rawValue)", detail: "Thinking \(level.rawValue)",
          mark: .provider(picked.provider))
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
    let chats = (remote ?? []).filter { MentionHandle.of($0.instance.name) == handle }

    guard !chats.isEmpty else { return nil }

    return chats.filter { String($0.number).hasPrefix(level) }.map { chat in
      let token = "\(MentionHandle.of(chat.instance.name)):\(chat.number)"
      let member =
        instances.first { $0.url == chat.instance.url } ?? LinkMember(url: chat.instance.url, name: chat.instance.name)

      return Option(kind: .instance, token: token, label: "@" + token, detail: chat.summary, mark: .instance(member))
    }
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
          mark: .agent(icon: agent.icon, role: agent.role, color: agent.color))
      }
  }

  private func definitionOptions(matches: (String) -> Bool, newAgent: String) -> [Option] {
    var result: [Option] = (agents ?? [])
      .filter { matches($0.name) || matches($0.description) }
      .prefix(4)
      .map {
        Option(
          kind: .agent, token: MentionHandle.of($0.name), label: "@" + $0.name, detail: $0.description,
          mark: .agent(icon: $0.icon, role: nil, color: $0.color))
      }

    if matches("New subagent") || matches("general helper") || matches(newAgent) {
      result.append(
        Option(
          kind: .agent, token: newAgent, label: "@" + newAgent, detail: "New subagent",
          mark: .symbol("sparkles")))
    }

    return result
  }

  private func workflowOptions(matches: (String) -> Bool, prefix: String) -> [Option] {
    (workflows ?? [])
      .filter { matches($0.name) || matches($0.id) || matches(prefix) }
      .prefix(4)
      .map { workflow in
        Option(
          kind: .workflow, token: prefix + workflow.id, label: "@" + prefix + workflow.id, detail: workflow.name,
          mark: .symbol("arrow.triangle.branch"))
      }
  }

  private func councilOptions(matches: (String) -> Bool, prefix: String) -> [Option] {
    (councils ?? [])
      .filter { matches($0.name) || matches($0.description ?? "") || matches(prefix) }
      .prefix(4)
      .map { council in
        Option(
          kind: .council, token: prefix + council.name, label: "@" + prefix + council.name,
          detail: Self.about(council),
          mark: .symbol("person.3"), disabled: council.lineup == nil)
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
          mark: .symbol("bubble.left"))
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
            mark: .provider(model.provider))
        }
      }
      .prefix(8)
      .map(\.self)
    }

    return matching.map { model in
      Option(
        kind: .model, token: model.reference, label: "@" + model.shortName,
        detail: "Ask \(model.shortName) this once", mark: .provider(model.provider),
        addsSpace: model.thinkingLevels.isEmpty)
    }
  }

  private func instanceOptions(_ instances: [LinkMember], matches: (String) -> Bool) -> [Option] {
    guard !instances.isEmpty else { return [] }

    let linked = instances.filter { matches($0.name) }.prefix(3).map {
      Option(
        kind: .instance, token: MentionHandle.of($0.name), label: MentionHandle.token($0.name),
        detail: $0.place, mark: .instance($0))
    }

    let chats = (remote ?? []).filter { matches($0.summary) || matches($0.instance.name) }.prefix(3).map {
      let token = "\(MentionHandle.of($0.instance.name)):\($0.number)"
      let url = $0.instance.url
      let member = instances.first { $0.url == url } ?? LinkMember(url: url, name: $0.instance.name)

      return Option(kind: .instance, token: token, label: "@" + token, detail: $0.summary, mark: .instance(member))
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
                    mark(option).frame(width: ComposerLook.mentionMark)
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
    if case .agent(_, _, let color) = option.mark { return Palette.named(StageAgent.tone(color)) }

    return Palette.text
  }

  @ViewBuilder
  private func mark(_ option: MentionSearch.Option) -> some View {
    switch option.mark {
    case .symbol(let name):
      Image(systemName: name).foregroundStyle(Palette.blue)
    case .agent(let icon, let role, let color):
      SubagentIcon(icon: icon, role: role, color: color, size: 16).frame(width: 20)
    case .instance(let member): InstanceBadge(instance: member, size: 20)
    case .provider(let provider): ProviderMark(provider: provider, size: 16)
    }
  }
}
