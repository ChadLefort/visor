import Foundation

public struct RunsIn: Decodable, Sendable, Hashable {
  public struct Choice: Decodable, Sendable, Hashable, Identifiable {
    public let vm: String?
    public let label: String
    public let description: String?
    public let copies: Bool?

    public init(vm: String?, label: String, description: String? = nil, copies: Bool? = nil) {
      self.vm = vm
      self.label = label
      self.description = description
      self.copies = copies
    }

    public var note: String? { vm == nil ? VmWords.shared.ask.host : description }
    public var id: String { vm ?? "host" }
    public var symbol: String { (vm == nil ? WorkspaceRuntime.host : .vm).symbol }
  }

  public enum Pick: Encodable, Sendable, Hashable {
    case computer
    case vm(String)

    public init(_ vm: String?) { self = vm.map(Self.vm) ?? .computer }

    public var vm: String? {
      if case .vm(let folder) = self { folder } else { nil }
    }

    public func encode(to encoder: any Encoder) throws {
      var container = encoder.singleValueContainer()

      if let vm { try container.encode(vm) } else { try container.encodeNil() }
    }
  }

  public let asks: Asks?
  public let vm: String?
  public let choices: [Choice]

  public init(vm: String?, choices: [Choice], asks: Asks? = nil) {
    self.asks = asks
    self.vm = vm
    self.choices = choices
  }

  public func resolved(_ picked: Pick?) -> String? {
    guard let picked, !choices.isEmpty else { return vm }

    return picked == .computer || choices.contains { $0.vm == picked.vm } ? picked.vm : choices.last?.vm
  }

  public func label(of vm: String?) -> String { choices.first { $0.vm == vm }?.label ?? Self.label(vm) }

  public func choices(with saved: String?) -> [Choice] {
    guard let saved, !choices.contains(where: { $0.vm == saved }) else { return choices }

    let computer = Choice(vm: nil, label: Self.label(nil))

    return (choices.isEmpty ? [computer] : choices) + [Choice(vm: saved, label: Self.label(saved), description: saved)]
  }

  public static func isInVm(_ path: String) -> Bool { path.hasPrefix(Contract.shared.vms.filesIn) }

  static func shown(_ path: String) -> String {
    let prefix = Contract.shared.vms.filesIn

    return path.hasPrefix(prefix) ? "/" + path.dropFirst(prefix.count) : path
  }

  static func machine(_ address: String) -> String {
    if address == Contract.shared.vms.ownMachine { return "" }

    guard let path = URLComponents(string: address)?.percentEncodedPath,
      path.hasPrefix(Contract.shared.vms.filesIn)
    else { return address }

    return String(address.dropLast(path.count))
  }

  public static func label(_ vm: String?) -> String {
    vm.map { VmWords.shared.named.replacing("{name}", with: ProjectGroups.repositoryName($0)) }
      ?? WorkspaceRuntime.host.title
  }
}

extension NewChat {
  public static func about(_ directory: String, _ content: String) -> NewChat {
    var chat = NewChat(content: content, folder: directory)

    if !RunsIn.isInVm(directory) { chat.vm = .computer }

    return chat
  }
}

extension Ticket {
  public var runtime: WorkspaceRuntime { runsInVm ? .vm : .host }
  public var runsInLabel: String { vm.map(RunsIn.label) ?? runtime.title }

  public var worksInVm: Bool { workspace.map(RunsIn.isInVm) == true }
  private var hasRepository: Bool { kind == .coding || (isChat && repository != nil) }
  private var keepsFilesInVm: Bool { worksInVm || (workspace == nil && runsInVm) }
  public var canForkToPi: Bool { hasRepository && !keepsFilesInVm }
  public var workingVm: String? { worksInVm ? vm ?? Contract.shared.vms.fresh : nil }
  public var shownWorkspace: String? { workspace.map(RunsIn.shown) }
}

extension LinkView {
  public func mentioned(inVm vm: String?) -> [LinkMember] { vm.map { forVms[$0] ?? [] } ?? others + vms }
}

extension VmsService {
  public static func runsIn(ticket key: String) -> Query<RunsIn> {
    .get(
      root.appending("runs-in", "ticket", key),
      VisorClient.path("/api/chats/runs-in", ["ticket": key, "mode": WorkspaceMode.worktree.rawValue]),
      fresh: Contract.shared.queryTiming.servers.fresh)
  }

  public static func runsIn(folder: String, place: NewChatPlace, usual: String?) -> Query<RunsIn> {
    let query =
      [(key: "folder", value: folder), (key: "mode", value: place.mode.rawValue)]
      + (place.worktree.map { [(key: "worktree", value: $0)] } ?? [])

    return .get(
      root.appending("runs-in", folder, place.mode.rawValue, place.worktree ?? "", usual ?? ""),
      VisorClient.path("/api/chats/runs-in", query), fresh: Contract.shared.queryTiming.servers.fresh)
  }
}
