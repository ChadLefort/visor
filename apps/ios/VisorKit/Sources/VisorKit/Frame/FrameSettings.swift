import Foundation

public struct FrameRules: Decodable, Sendable {
  public struct Limits: Decodable, Sendable {
    public let devices: Int
    public let deviceName: Int
    public let tabs: Int
    public let apkMaxBytes: Int
  }

  public struct BrightnessRange: Decodable, Sendable {
    public struct Day: Decodable, Sendable {
      public let min: Int
      public let max: Int
      public let start: Int
    }

    public struct Night: Decodable, Sendable {
      public let min: Int
      public let max: Int
    }

    public let day: Day
    public let night: Night
  }

  public struct PhotoSeconds: Decodable, Sendable {
    public let min: Int
    public let max: Int
    public let `default`: Int
  }

  public struct RecentPhotos: Decodable, Sendable {
    public let count: Int
    public let name: String
  }

  public struct IdleAfter: Decodable, Sendable {
    public let choices: [Int]
    public let `default`: Int
  }

  public let pagePath: String
  public let apiPath: String
  public let limits: Limits
  public let brightness: BrightnessRange
  public let photoSeconds: PhotoSeconds
  public let photoOrders: [ContractChoice]
  public let recentPhotos: RecentPhotos
  public let idleAfter: IdleAfter
  public let scales: [String]
  public let photoFits: [String]
  public let updateStates: [String]
  public let trusts: [String]

  public static var server: FrameRules { Contract.shared.frame }
}

public struct FrameNight: Codable, Sendable, Equatable {
  public var start: String
  public var end: String

  public init(start: String, end: String) {
    self.start = start
    self.end = end
  }
}

public struct FrameBrightness: Codable, Sendable, Equatable {
  public var day: Int?
  public var night: Int

  public init(day: Int? = nil, night: Int) {
    self.day = day
    self.night = night
  }
}

public enum FramePhotoSource: Codable, Sendable, Equatable, Hashable {
  case recent
  case album(id: String)

  private enum CodingKeys: String, CodingKey { case kind, id }

  public init(from decoder: any Decoder) throws {
    let container = try decoder.container(keyedBy: CodingKeys.self)
    let kind = try container.decode(String.self, forKey: .kind)

    switch kind {
    case "album":
      self = .album(id: try container.decode(String.self, forKey: .id))
    default:
      self = .recent
    }
  }

  public func encode(to encoder: any Encoder) throws {
    var container = encoder.container(keyedBy: CodingKeys.self)

    switch self {
    case .recent:
      try container.encode("recent", forKey: .kind)
    case .album(let id):
      try container.encode("album", forKey: .kind)
      try container.encode(id, forKey: .id)
    }
  }
}

public struct FrameImmich: Codable, Sendable, Equatable {
  public let configured: Bool
  public let source: FramePhotoSource?
  public let facesRefused: Bool?
  public let searchRefused: Bool?
}

public struct FrameVoiceSatellite: Codable, Sendable, Equatable, Identifiable {
  public let name: String

  public var id: String { name }
}

public struct FrameApp: Codable, Sendable, Equatable {
  public let versionCode: Int
  public let versionName: String
  public let size: Int
  public let sha256: String
  public let signer: String
  public let uploadedAt: String

  public var shortSigner: String { FrameFormatting.shortFingerprint(signer) }
}

public struct FrameUpdateStatus: Codable, Sendable, Equatable {
  public let versionCode: Int
  public let versionName: String
  public let state: String
  public let reason: String?
  public let at: String
}

public struct FrameDevice: Codable, Sendable, Equatable, Identifiable {
  public let id: String
  public let name: String
  public let model: String?
  public let app: String?
  public let build: Int?
  public let signer: String?
  public let trust: String?
  public let update: FrameUpdateStatus?
  public let online: Bool
  public let showing: String?
  public let pairedAt: String
  public let seenAt: String?

  public var trustLabel: String? {
    switch trust {
    case "authority": "trusts Visor's authority"
    case "certificate": "trusts one certificate"
    default: nil
    }
  }
}

public struct FrameCard: Codable, Sendable, Equatable, Identifiable {
  public let id: String
  public let kind: String
  public let entity: String?
  public let system: String?
  public let x: Int
  public let y: Int
  public let w: Int
  public let h: Int
  public let title: String?
  public let icon: String?
  public let ring: Bool?
  public let steps: [Int]?
  public let controls: Bool?
}

public struct FramePage: Codable, Sendable, Equatable {
  public let cards: [FrameCard]

  public init(cards: [FrameCard] = []) { self.cards = cards }
}

public struct FrameScreen: Codable, Sendable, Equatable, Identifiable {
  public let id: String
  public var title: String
  public var areaChips: Bool
  public var center: Bool?
  public var icon: String?
  public var pages: [FramePage]

  public init(
    id: String, title: String, areaChips: Bool = false, center: Bool? = nil, icon: String? = nil,
    pages: [FramePage] = [FramePage()]
  ) {
    self.id = id
    self.title = title
    self.areaChips = areaChips
    self.center = center
    self.icon = icon
    self.pages = pages
  }
}

public struct FrameLayout: Codable, Sendable, Equatable {
  public var scale: String
  public var idleAfter: Int?
  public var areaIcons: [String: String]?
  public var tabs: [FrameScreen]
  public var idle: [FrameCard]
  public var photoFit: String
  public var panelOpacity: Int?
  public var panelBlur: Int?

  public func addingTab() -> FrameLayout {
    guard tabs.count < FrameRules.server.limits.tabs else { return self }

    var next = self
    let used = Set(tabs.map(\.id))
    var number = tabs.count + 1

    while used.contains("tab-\(number)") { number += 1 }

    next.tabs.append(FrameScreen(id: "tab-\(number)", title: "Tab \(number)"))

    return next
  }
}

public struct FrameSettingsView: Codable, Sendable, Equatable {
  public let devices: [FrameDevice]
  public let photoSeconds: Int
  public let photoOrder: String
  public let night: FrameNight
  public let brightness: FrameBrightness
  public let immich: FrameImmich
  public let voice: [FrameVoiceSatellite]
  public let lan: Bool
  public let layout: FrameLayout
  public let app: FrameApp?
}

public struct FrameSetupCreated: Decodable, Sendable, Equatable {
  public let setup: String
  public let expiresAt: Double
  public let command: String
  public let ca: String?
}

public struct FrameAlbum: Decodable, Sendable, Equatable, Identifiable {
  public let id: String
  public let name: String
  public let count: Int
}

public struct FrameAlbumsResponse: Decodable, Sendable, Equatable {
  public let albums: [FrameAlbum]
}

public enum FramePhotoSourceUpdate: Sendable, Equatable {
  case clear
  case set(FramePhotoSource)
}

public struct FrameSettingsUpdate: Encodable, Sendable, Equatable {
  public var photoSeconds: Int?
  public var night: FrameNight?
  public var brightness: FrameBrightness?
  public var source: FramePhotoSourceUpdate?
  public var photoOrder: String?
  public var layout: FrameLayout?

  public init(
    photoSeconds: Int? = nil, night: FrameNight? = nil, brightness: FrameBrightness? = nil,
    source: FramePhotoSourceUpdate? = nil, photoOrder: String? = nil, layout: FrameLayout? = nil
  ) {
    self.photoSeconds = photoSeconds
    self.night = night
    self.brightness = brightness
    self.source = source
    self.photoOrder = photoOrder
    self.layout = layout
  }

  private enum CodingKeys: String, CodingKey {
    case photoSeconds, night, brightness, source, photoOrder, layout
  }

  public func encode(to encoder: any Encoder) throws {
    var container = encoder.container(keyedBy: CodingKeys.self)

    if let photoSeconds { try container.encode(photoSeconds, forKey: .photoSeconds) }
    if let night { try container.encode(night, forKey: .night) }
    if let brightness { try container.encode(brightness, forKey: .brightness) }
    if let source {
      switch source {
      case .clear: try container.encodeNil(forKey: .source)
      case .set(let value): try container.encode(value, forKey: .source)
      }
    }
    if let photoOrder { try container.encode(photoOrder, forKey: .photoOrder) }
    if let layout { try container.encode(layout, forKey: .layout) }
  }
}

public enum FrameFormatting {
  public static func shortFingerprint(_ fingerprint: String) -> String {
    guard fingerprint.count > 12 else { return fingerprint.uppercased() }

    return "\(fingerprint.prefix(8).uppercased())…\(fingerprint.suffix(4).uppercased())"
  }

  public static func clockMinutes(_ time: String) -> Int {
    let parts = time.split(separator: ":")

    guard parts.count == 2, let hour = Int(parts[0]), let minute = Int(parts[1]) else { return 0 }

    return hour * 60 + minute
  }

  public static func clockTime(minutes: Int) -> String {
    let day = 24 * 60
    let wrapped = ((minutes % day) + day) % day

    return String(format: "%02d:%02d", wrapped / 60, wrapped % 60)
  }

  public static func clockLabel(_ time: String) -> String {
    let total = clockMinutes(time)
    let hour24 = (total / 60) % 24
    let minute = total % 60
    let period = hour24 >= 12 ? "PM" : "AM"
    let hour12 = hour24 % 12 == 0 ? 12 : hour24 % 12

    return minute == 0 ? "\(hour12) \(period)" : String(format: "%d:%02d %@", hour12, minute, period)
  }

  public static func idleLabel(_ seconds: Int) -> String {
    if seconds == 0 { return "Never" }

    if seconds < 60 { return "\(seconds) s" }

    return "\(seconds / 60) min"
  }

  public static func idleSentence(_ seconds: Int?) -> String {
    let effective = seconds ?? FrameRules.server.idleAfter.default

    return effective == 0
      ? "It stays on the dashboard until you tap the photos button."
      : "After \(idleLabel(effective)) without a touch it goes back to photos."
  }

  public static func showingText(_ layout: FrameLayout, _ screen: String?) -> String {
    switch screen {
    case nil, "idle": "photos"
    case "night": "the night clock"
    case "voice": "Visor"
    default: layout.tabs.first { $0.id == screen }?.title ?? screen ?? "photos"
    }
  }

  public static func updateRefusal(
    device: FrameDevice, app: FrameApp?, reinstall: Bool = false
  ) -> String? {
    guard let app else { return "Add the frame app's APK first." }

    guard let build = device.build, let signer = device.signer else {
      return
        "This frame hasn't said which build it runs. Updates need the native app with updates, installed over USB once."
    }

    if signer != app.signer {
      return
        "Android installs an update only when it's signed with the same key as the app on the frame, and this APK isn't."
    }

    if app.versionCode < build {
      return "This APK is older than the app on the frame, and Android won't install an older version over a newer one."
    }

    if app.versionCode == build, !reinstall { return "The frame already runs this version." }

    if !device.online { return "The frame is offline." }

    return nil
  }
}
