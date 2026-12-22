import Foundation

public struct FrameArea: Decodable, Sendable, Equatable, Identifiable {
  public let id: String
  public let name: String
  public let icon: String?

  public init(id: String, name: String, icon: String? = nil) {
    self.id = id
    self.name = name
    self.icon = icon
  }
}

public struct FrameEntityOption: Decodable, Sendable, Equatable, Identifiable {
  public let id: String
  public let kind: String
  public let name: String
  public let shortName: String?
  public let area: String?
  public let state: String?
  public let unit: String?

  public init(
    id: String, kind: String, name: String, shortName: String? = nil,
    area: String? = nil, state: String? = nil, unit: String? = nil
  ) {
    self.id = id
    self.kind = kind
    self.name = name
    self.shortName = shortName
    self.area = area
    self.state = state
    self.unit = unit
  }
}

public struct FrameEntityCatalog: Decodable, Sendable, Equatable {
  public let connected: Bool
  public let areas: [FrameArea]
  public let entities: [FrameEntityOption]

  public init(connected: Bool, areas: [FrameArea], entities: [FrameEntityOption]) {
    self.connected = connected
    self.areas = areas
    self.entities = entities
  }
}

public struct FrameEvent: Decodable, Sendable, Equatable, Identifiable {
  public let id: String
  public let title: String
  public let start: String
  public let end: String?
  public let allDay: Bool
}

public struct FrameTodo: Decodable, Sendable, Equatable, Identifiable {
  public let id: String
  public let title: String
  public let due: String?
  public let overdue: Bool
  public let done: Bool
}

public struct FrameNeed: Decodable, Sendable, Equatable, Identifiable {
  public let id: String
  public let kind: String
  public let title: String
  public let ref: String?
}

public struct FrameWork: Decodable, Sendable, Equatable, Identifiable {
  public let id: String
  public let title: String
  public let ref: String?
  public let stage: String?
  public let running: Bool
}

public struct FrameToday: Decodable, Sendable, Equatable {
  public let events: [FrameEvent]
  public let todos: [FrameTodo]
  public let needs: [FrameNeed]
  public let needsCount: Int
  public let working: [FrameWork]
}

public struct FrameRoutine: Decodable, Sendable, Equatable, Identifiable {
  public let id: String
  public let name: String
  public let icon: String?
}

public struct FrameEntity: Decodable, Sendable, Equatable, Identifiable {
  public let id: String
  public let kind: String
  public let name: String
  public let shortName: String?
  public let area: String?
  public let state: String
  public let dimmable: Bool?
  public let brightness: Double?
  public let colorTemp: Double?
  public let minColorTemp: Double?
  public let maxColorTemp: Double?
  public let rgb: [Double]?
  public let current: Double?
  public let target: Double?
  public let unit: String?
  public let humidity: Double?
  public let hvacAction: String?
  public let hvacModes: [String]?
  public let fanMode: String?
  public let preset: String?
  public let mediaTitle: String?
  public let canStop: Bool?
  public let routines: [FrameRoutine]?
}

public struct FrameHome: Decodable, Sendable, Equatable {
  public let connected: Bool
  public let areas: [FrameArea]
  public let entities: [FrameEntity]
}

public struct FrameWeatherNow: Decodable, Sendable, Equatable {
  public let temperature: Double
  public let unit: String
  public let condition: String
  public let high: Double?
  public let low: Double?
  public let apparent: Double?
}

public struct FrameForecastHour: Decodable, Sendable, Equatable, Identifiable {
  public let at: String
  public let temperature: Double
  public let condition: String

  public var id: String { at }
}

public struct FrameForecastDay: Decodable, Sendable, Equatable, Identifiable {
  public let date: String
  public let high: Double
  public let low: Double?
  public let condition: String

  public var id: String { date }
}

public struct FrameForecast: Decodable, Sendable, Equatable {
  public let now: FrameWeatherNow?
  public let hourly: [FrameForecastHour]
  public let daily: [FrameForecastDay]
  public let sunrise: String?
  public let sunset: String?
}

public struct FrameHistorySeries: Decodable, Sendable, Equatable {
  public let unit: String?
  public let points: [[Double]]
}

public struct FramePhotoEntry: Decodable, Sendable, Equatable, Identifiable {
  public let id: String
  public let focus: [Double]?
}

public struct FramePhotos: Decodable, Sendable, Equatable {
  public let album: String?
  public let seconds: Double
  public let order: String
  public let photos: [FramePhotoEntry]
}

public struct FrameServerSystem: Decodable, Sendable, Equatable, Identifiable {
  public let id: String
  public let name: String
  public let status: String
  public let cpu: Double?
  public let memoryPercent: Double?
  public let diskPercent: Double?
}

public struct FrameBusyContainer: Decodable, Sendable, Equatable, Identifiable {
  public let name: String
  public let system: String
  public let cpu: Double

  public var id: String { "\(system)\n\(name)" }
}

public struct FrameServers: Decodable, Sendable, Equatable {
  public let connected: Bool
  public let systems: [FrameServerSystem]
  public let containers: [FrameBusyContainer]
}

public struct FrameLive: Sendable, Equatable {
  public var today: FrameToday?
  public var home: FrameHome?
  public var weather: FrameForecast?
  public var history: [String: FrameHistorySeries]?
  public var photos: FramePhotos?
  public var servers: FrameServers?

  public init(
    today: FrameToday? = nil, home: FrameHome? = nil, weather: FrameForecast? = nil,
    history: [String: FrameHistorySeries]? = nil, photos: FramePhotos? = nil,
    servers: FrameServers? = nil
  ) {
    self.today = today
    self.home = home
    self.weather = weather
    self.history = history
    self.photos = photos
    self.servers = servers
  }

  public var firstPhotoId: String? { photos?.photos.first?.id }

  public mutating func apply(_ event: ServerSentEvent) -> Bool {
    guard let data = event.data.data(using: .utf8) else { return false }

    let decoder = JSONDecoder()

    switch event.event {
    case "today":
      guard let value = try? decoder.decode(FrameToday.self, from: data) else { return false }
      today = value
      return true
    case "home":
      guard let value = try? decoder.decode(FrameHome.self, from: data) else { return false }
      home = value
      return true
    case "weather":
      guard let value = try? decoder.decode(FrameForecast.self, from: data) else { return false }
      weather = value
      return true
    case "history":
      guard let value = try? decoder.decode([String: FrameHistorySeries].self, from: data) else { return false }
      history = value
      return true
    case "photos":
      guard let value = try? decoder.decode(FramePhotos.self, from: data) else { return false }
      photos = value
      return true
    case FrameRules.server.stream.serversEvent:
      guard let value = try? decoder.decode(FrameServers.self, from: data) else { return false }
      servers = value
      return true
    default:
      return false
    }
  }
}
