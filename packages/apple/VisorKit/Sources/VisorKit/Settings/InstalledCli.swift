import Foundation

public struct InstalledCli: Decodable, Sendable, Hashable {
  struct Words: Decodable, Sendable {
    let offers: [String: String]
    let sources: [String: String]
    let names: Names
    let problems: Problems
    let reads: Int
  }

  struct Names: Decodable, Sendable {
    let `default`: String
    let unanswered: String
  }

  struct Problems: Decodable, Sendable {
    let unsupported: String
    let missing: String
  }

  struct InUse: Decodable, Sendable, Hashable {
    let source: String
    let path: String?
    let problem: String?
  }

  struct Answer: Decodable, Sendable, Hashable {
    struct Cli: Decodable, Sendable, Hashable {
      let id: String
      let version: String
      let name: String?
    }

    let status: String
    let version: Int?
    let cli: Cli?
    let capabilities: [String]?
    let others: [String]?
  }

  let inUse: InUse
  let capabilities: Answer

  public var name: String {
    let names = Contract.shared.cli.names

    guard let cli = capabilities.cli else { return names.unanswered }

    return cli.name ?? (cli.id == "default" ? names.default : cli.id.prefix(1).uppercased() + cli.id.dropFirst())
  }

  public var version: String? { capabilities.cli?.version }

  public var isOwn: Bool { inUse.path != nil }

  public var source: String {
    if let path = inUse.path { return "Yours, at \(path)" }

    return Contract.shared.cli.sources[inUse.source] ?? inUse.source
  }

  public var offers: [String] {
    (capabilities.capabilities ?? []).map { Contract.shared.cli.offers[$0] ?? $0 } + (capabilities.others ?? [])
  }

  public var problem: String? {
    if let problem = inUse.problem { return problem }

    let words = Contract.shared.cli

    switch capabilities.status {
    case "ready": return nil
    case "unsupported":
      return words.problems.unsupported
        .replacingOccurrences(of: "{version}", with: capabilities.version.map(String.init) ?? "")
        .replacingOccurrences(of: "{reads}", with: String(words.reads))
    default: return words.problems.missing
    }
  }
}

extension VisorClient {
  public func installedCli() async throws -> InstalledCli {
    nonisolated struct Tools: Decodable { let visor: InstalledCli }

    return try await get("/api/tools", as: Tools.self).visor
  }

  public func projectProviders() async throws -> [String: String] {
    nonisolated struct Row: Decodable {
      nonisolated struct Provider: Decodable { let id: String }

      let path: String
      let provider: Provider?
    }

    return try await get("/api/repositories/providers", as: [Row].self).reduce(into: [:]) {
      $0[$1.path] = $1.provider?.id
    }
  }
}

public enum InstanceLook {
  public static var colors: [String] { Contract.shared.instanceColors }
  public static var icons: [String] { Contract.shared.instanceIcons }
}
