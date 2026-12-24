import Foundation

public struct FrameSvgElement: Decodable, Sendable, Equatable, Hashable {
  public let tag: String
  public let attrs: [String: String]
}

public struct FrameIconSpec: Decodable, Sendable, Equatable, Identifiable {
  public let name: String
  public let label: String
  public let elements: [FrameSvgElement]

  public var id: String { name }
}

public struct FrameCardSize: Decodable, Sendable, Equatable {
  public let w: Int
  public let h: Int

  public init(w: Int, h: Int) {
    self.w = w
    self.h = h
  }
}

public struct FrameCardPreset: Decodable, Sendable, Equatable, Identifiable {
  public let id: String
  public let label: String
  public let w: Int
  public let h: Int
}

public struct FrameLibraryEntry: Decodable, Sendable, Equatable, Identifiable {
  public let kind: String
  public let label: String
  public let hint: String

  public var id: String { kind }
}

public struct FrameWeatherConditionSpec: Decodable, Sendable, Equatable {
  public let label: String
  public let icon: String
  public let tone: String
  public let backdrop: String
}

public struct FrameGlyphPartsSpec: Decodable, Sendable, Equatable {
  public let at: Int
  public let tones: [String]
}

public struct FrameBackdropSpec: Decodable, Sendable, Equatable {
  public let sky: String
  public let shapes: [FrameSvgElement]
}

public struct FrameWhiteSpec: Decodable, Sendable, Equatable {
  public let kelvin: Int
  public let label: String
  public let color: String
}

public struct FrameRules: Decodable, Sendable {
  public struct Grid: Decodable, Sendable {
    public let columns: Int
    public let rows: Int
    public let cell: Int
  }

  public struct CellSize: Decodable, Sendable {
    public let width: Double
    public let height: Double
  }

  public struct Limits: Decodable, Sendable {
    public let devices: Int
    public let deviceName: Int
    public let tabs: Int
    public let pages: Int
    public let pageCards: Int
    public let titleMax: Int
    public let idleMax: Int
    public let pinned: Int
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

  public struct PhotoFitWords: Decodable, Sendable {
    public let label: String
    public let about: String
  }

  public struct RecentPhotos: Decodable, Sendable {
    public let count: Int
    public let name: String
  }

  public struct IdleAfter: Decodable, Sendable {
    public let choices: [Int]
    public let `default`: Int
  }

  public struct PanelRange: Decodable, Sendable {
    public struct Bounds: Decodable, Sendable {
      public let min: Int
      public let max: Int
      public let `default`: Int
    }

    public let opacity: Bounds
    public let blur: Bounds
    public let strongLift: Int
  }

  public struct DialRanges: Decodable, Sendable {
    public struct Bounds: Decodable, Sendable {
      public let min: Double
      public let max: Double
    }

    public let celsius: Bounds
    public let fahrenheit: Bounds
  }

  public struct Stream: Decodable, Sendable {
    public let pingMs: Int
    public let silenceMs: Int
    public let firstRetryMs: Int
    public let lastRetryMs: Int
    public let serversEvent: String
  }

  public struct DefaultSizes: Decodable, Sendable {
    public let kinds: [String: FrameCardSize]
    public let entities: [String: FrameCardSize]
    public let fallbackEntity: FrameCardSize
  }

  public struct PresetCatalog: Decodable, Sendable {
    public let kinds: [String: [FrameCardPreset]]
    public let entities: [String: [FrameCardPreset]]
    public let fallbackEntity: [FrameCardPreset]
  }

  public let pagePath: String
  public let apiPath: String
  public let grid: Grid
  public let chipsCell: CellSize
  public let limits: Limits
  public let brightness: BrightnessRange
  public let photoSeconds: PhotoSeconds
  public let photoOrders: [ContractChoice]
  public let recentPhotos: RecentPhotos
  public let idleAfter: IdleAfter
  public let idleKinds: [String]
  public let panel: PanelRange
  public let lightSteps: [Int]
  public let lightWhites: [FrameWhiteSpec]
  public let dialRanges: DialRanges
  public let stream: Stream
  public let scales: [String]
  public let scaleChoices: [ContractChoice]
  public let photoFits: [String]
  public let photoFitWords: [String: PhotoFitWords]
  public let updateStates: [String]
  public let trusts: [String]
  public let cardKinds: [String]
  public let cardLibrary: [FrameLibraryEntry]
  public let cardLabels: [String: String]
  public let entityKindLabels: [String: String]
  public let defaultSizes: DefaultSizes
  public let presets: PresetCatalog
  public let icons: [FrameIconSpec]
  public let weatherColors: [String: String]
  public let weatherConditions: [String: FrameWeatherConditionSpec]
  public let otherCondition: FrameWeatherConditionSpec
  public let weatherGlyphs: [String: [FrameSvgElement]]
  public let weatherGlyphParts: [String: FrameGlyphPartsSpec]
  public let weatherBackdrops: [String: FrameBackdropSpec]
  public let weatherNightBackdrops: [String: String]

  public static var server: FrameRules { Contract.shared.frame }

  public func icon(named name: String) -> FrameIconSpec? {
    icons.first { $0.name == name }
  }
}
