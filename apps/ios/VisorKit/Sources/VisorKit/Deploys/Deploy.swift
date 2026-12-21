import Foundation

public struct DeployOptions: Decodable, Sendable, Hashable {
  public enum Kind: String, Decodable, Sendable {
    case database, api, client
  }

  public let repo: String
  public let apps: [String]
  public let envs: [String]
  public let tags: [String]
  public let production: [String]
  public let kinds: [String: Kind]

  public func isProduction(_ env: String) -> Bool { production.contains(env) }

  public init(from decoder: any Decoder) throws {
    let values = try decoder.container(keyedBy: CodingKeys.self)

    repo = try values.decode(String.self, forKey: .repo)
    apps = try values.decode([String].self, forKey: .apps)
    envs = try values.decode([String].self, forKey: .envs)
    tags = try values.decode([String].self, forKey: .tags)
    production = try values.decodeIfPresent([String].self, forKey: .production) ?? []
    kinds = (try values.decodeIfPresent([String: String].self, forKey: .kinds) ?? [:]).compactMapValues(Kind.init)
  }

  private enum CodingKeys: String, CodingKey {
    case repo, apps, envs, tags, production, kinds
  }
}

public struct DeploySelection: Codable, Sendable, Hashable {
  public struct Group: Codable, Sendable, Hashable {
    public let tag: String
    public let apps: [String]

    public init(tag: String, apps: [String]) {
      self.tag = tag
      self.apps = apps
    }
  }

  public let groups: [Group]
  public let envs: [String]

  public init(groups: [Group], envs: [String]) {
    self.groups = groups
    self.envs = envs
  }
}

public struct DeployDispatch: Decodable, Sendable, Hashable {
  public let tag: String
  public let env: String
  public let apps: [String]
  public let workflow: String
  public let command: String
}

public struct DeployPlan: Decodable, Sendable, Hashable {
  public let dispatches: [DeployDispatch]
  public let production: Bool
  public let migrations: Bool
}

public struct DeployResult: Decodable, Sendable, Hashable {
  public enum Status: String, Decodable, Sendable {
    case dispatched, failed
    case dryRun = "dry-run"
  }

  public let index: Int
  public let dispatch: DeployDispatch
  public let status: Status
  public let runId: Int?
  public let url: String?
  public let error: String?
}

public struct DeployDone: Decodable, Sendable, Hashable {
  public let dispatched: Int
  public let failed: Int
  public let stopped: Bool
}

public enum DeployEvent: Decodable, Sendable, Hashable {
  case result(DeployResult)
  case done(DeployDone)
  case error(String)

  public init(from decoder: any Decoder) throws {
    let values = try decoder.container(keyedBy: CodingKeys.self)

    switch try values.decode(String.self, forKey: .type) {
    case "result": self = .result(try DeployResult(from: decoder))
    case "done": self = .done(try DeployDone(from: decoder))
    default: self = .error(try values.decode(String.self, forKey: .message))
    }
  }

  private enum CodingKeys: String, CodingKey {
    case type, message
  }
}

public struct DeployRun: Decodable, Sendable, Hashable, Identifiable {
  public let tag: String
  public let env: String
  public let apps: [String]
  public let workflow: String
  public let command: String
  public let runId: Int
  public let url: String?

  public var id: Int { runId }
}

public func deployRunRepository(_ url: String?, fallback: String) -> String {
  guard let url, let match = url.firstMatch(of: /github\.com\/([\w.-]+)\/([\w.-]+)\/actions\/runs\/\d+/) else {
    return fallback
  }

  return "\(match.1)/\(match.2)"
}

public enum DeployService {
  public static let root = QueryKey("deploy")

  public static let available: Query<Bool> = {
    nonisolated struct Tools: Decodable { let cli: [String] }

    return .get(
      root.appending("available"), "/api/tools", as: Tools.self, fresh: Contract.shared.queryTiming.installedTools.fresh
    ) {
      $0.cli.contains("deploy")
    }
  }()

  public static let options = Query<DeployOptions>.get(
    root.appending("options"), "/api/deploy/options", fresh: Contract.shared.queryTiming.deployOptions.fresh)

  public static let runs = Query<[DeployRun]>.get(
    root.appending("runs"), "/api/deploy/runs", every: Contract.shared.queryTiming.deployRuns.every)
}

extension VisorClient {
  public func deployPlan(_ selection: DeploySelection) async throws -> DeployPlan {
    try await post("/api/deploy/plan", selection)
  }

  public func dispatchDeploy(_ selection: DeploySelection) -> AsyncThrowingStream<DeployEvent, any Error> {
    AsyncThrowingStream { continuation in
      let task = Task {
        do {
          var request = try request("/api/deploy/dispatch", method: "POST", body: try Self.encoder.encode(selection))

          request.timeoutInterval = .infinity

          let (bytes, response) = try await reaching { try await streams.bytes(for: request) }

          guard let http = response as? HTTPURLResponse else { throw URLError(.badServerResponse) }

          guard (200..<300).contains(http.statusCode) else {
            var body = Data()

            for try await byte in bytes { body.append(byte) }

            let message = (try? Self.decoder.decode([String: JSONValue].self, from: body))?["error"]?.string

            throw VisorError.answered(http.statusCode, message: message, host: host)
          }

          for try await line in bytes.lines where !line.isEmpty {
            if let event = try? Self.decoder.decode(DeployEvent.self, from: Data(line.utf8)) {
              continuation.yield(event)
            }
          }

          continuation.finish()
        } catch {
          continuation.finish(throwing: error)
        }
      }

      continuation.onTermination = { _ in task.cancel() }
    }
  }
}
