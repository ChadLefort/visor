import Foundation
import VisorKit
import WidgetKit

/// The app group the app shares with its widgets and its share extension, named by each target's
/// `VisorAppGroup` Info.plist key. The app writes and the others read, so a write that changes
/// anything redraws the widgets.
enum AppGroup {
  private static var name: String? { Bundle.main.object(forInfoDictionaryKey: "VisorAppGroup") as? String }

  private static var defaults: UserDefaults? { name.flatMap(UserDefaults.init(suiteName:)) }

  /// The sign-in the share extension starts chats with.
  static var session: SharedSession? { name.map(SharedSession.init(group:)) }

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
