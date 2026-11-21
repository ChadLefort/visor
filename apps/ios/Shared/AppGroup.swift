import Foundation
import VisorKit
import WidgetKit

/// The app group the app shares with its widgets, named by each target's `VisorAppGroup` Info.plist
/// key. The app writes and the widgets read, so a write that changes anything redraws the widgets.
enum AppGroup {
  private static var defaults: UserDefaults? {
    (Bundle.main.object(forInfoDictionaryKey: "VisorAppGroup") as? String).flatMap(UserDefaults.init(suiteName:))
  }

  static var snapshot: WidgetSnapshot { read("widgetSnapshot") ?? .empty }

  static var theme: VisorTheme? { read("theme") }

  static func save(_ snapshot: WidgetSnapshot) { write(snapshot, "widgetSnapshot") }

  static func save(_ theme: VisorTheme) { write(theme, "theme") }

  private static func read<Value: Decodable>(_ key: String) -> Value? {
    defaults?.data(forKey: key).flatMap { try? JSONDecoder().decode(Value.self, from: $0) }
  }

  private static func write(_ value: some Encodable, _ key: String) {
    let encoder = JSONEncoder()

    encoder.outputFormatting = .sortedKeys

    guard let data = try? encoder.encode(value), data != defaults?.data(forKey: key) else { return }

    defaults?.set(data, forKey: key)
    WidgetCenter.shared.reloadAllTimelines()
  }
}
