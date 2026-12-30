import Foundation

public struct ContainerHistory: Decodable, Sendable, Hashable {
  public struct Item: Decodable, Sendable, Hashable, Identifiable {
    public let name: String
    public let cpu: [Double]
    public let memory: [Double]

    public var id: String { name }
  }

  public let at: [Double]
  public let items: [Item]
}

public struct ContainerSeries: Decodable, Sendable, Hashable {
  public let at: [Double]
  public let cpu: [Double]
  public let memory: [Double]
  public let recv: [Double]
  public let sent: [Double]
}

public struct ContainerSystemRef: Decodable, Sendable, Hashable, Identifiable {
  public let id: String
  public let name: String
  public let status: ServerStatus
  public let podman: Bool?
}

public struct ContainersOverview: Decodable, Sendable, Hashable {
  public let connected: Bool
  public let url: String?
  public let readAt: String?
  public let error: String?
  public let systems: [ContainerSystemRef]
  public let containers: [ServerContainer]
}

public struct ContainerDetail: Decodable, Sendable, Hashable {
  public let url: String
  public let readAt: String?
  public let range: String?
  public let system: ContainerSystemRef
  public let container: ServerContainer
  public let series: ContainerSeries
}

public struct ContainerLogs: Decodable, Sendable, Hashable {
  public let available: Bool
  public let logs: String
  public let truncated: Bool?
  public let reason: String?
}

public struct ContainerInspect: Decodable, Sendable, Hashable {
  public struct State: Decodable, Sendable, Hashable {
    public let status: String?
    public let running: Bool?
    public let paused: Bool?
    public let restarting: Bool?
    public let exitCode: Int?
    public let startedAt: String?
    public let restartCount: Int?
    public let health: String?
  }

  public struct RestartPolicy: Decodable, Sendable, Hashable {
    public let name: String?
  }

  public struct Network: Decodable, Sendable, Hashable, Identifiable {
    public let name: String
    public let ipAddress: String?
    public let gateway: String?

    public var id: String { name }
  }

  public struct Port: Decodable, Sendable, Hashable, Identifiable {
    public let containerPort: String
    public let hostIp: String?
    public let hostPort: String?

    public var id: String { "\(hostIp ?? ""):\(hostPort ?? "")->\(containerPort)" }
  }

  public struct Mount: Decodable, Sendable, Hashable, Identifiable {
    public let type: String?
    public let source: String?
    public let destination: String
    public let mode: String?
    public let rw: Bool?

    public var id: String { "\(source ?? "")->\(destination)" }
  }

  public struct Compose: Decodable, Sendable, Hashable {
    public let project: String?
    public let service: String?
    public let workingDir: String?
  }

  public struct Info: Decodable, Sendable, Hashable {
    public let id: String
    public let name: String?
    public let image: String?
    public let created: String?
    public let platform: String?
    public let state: State?
    public let restartPolicy: RestartPolicy?
    public let command: [String]?
    public let entrypoint: [String]?
    public let workingDir: String?
    public let user: String?
    public let networkMode: String?
    public let networks: [Network]
    public let ports: [Port]
    public let mounts: [Mount]
    public let compose: Compose?
  }

  public let available: Bool
  public let reason: String?
  public let info: Info?
}

extension VisorClient {
  public func containerDetail(
    system: String, container: String, range: String
  ) async throws -> ContainerDetail {
    try await get(
      Self.path(
        "/api/servers/\(Self.escape(system))/containers/\(Self.escape(container))",
        ["range": range]))
  }

  public func containerLogs(system: String, container: String) async throws -> ContainerLogs {
    try await get("/api/servers/\(Self.escape(system))/containers/\(Self.escape(container))/logs")
  }

  public func containerInfo(system: String, container: String) async throws -> ContainerInspect {
    try await get("/api/servers/\(Self.escape(system))/containers/\(Self.escape(container))/info")
  }
}
