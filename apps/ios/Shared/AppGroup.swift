import Foundation
import VisorKit
import WidgetKit

/// The app group the app shares with its widgets, its share extension and its notification service,
/// named by each target's `VisorAppGroup` Info.plist key. The app writes and the others read, so a write that changes
/// anything redraws the widgets and controls. While the app hasn't written for a while, the widgets
/// read Visor themselves, for what they show, and keep nothing.
nonisolated enum AppGroup {
  static let needsControlKind = "visor.needs"

  private static let widgetSnapshotKey = "widgetSnapshot"
  private static let widgetSnapshotSavedKey = "widgetSnapshotSaved"
  /// How long the app's snapshot stands for the widgets, as long as they wait between reads.
  static let snapshotLasts: TimeInterval = 15 * 60
  private static let themeKey = "theme"

  private static var name: String? { Bundle.main.object(forInfoDictionaryKey: "VisorAppGroup") as? String }

  private static var defaults: UserDefaults? { name.flatMap(UserDefaults.init(suiteName:)) }

  static var session: SharedSession? { name.map(SharedSession.init(group:)) }

  static var pushKey: SharedPushKey? { name.map(SharedPushKey.init(group:)) }

  static var runKey: SharedPushKey? { name.map(SharedPushKey.runKey(group:)) }

  static var runKeys: [String] { [pushKey?.load(), runKey?.load()].compactMap(\.self) }

  static var snapshot: WidgetSnapshot { read(widgetSnapshotKey) ?? .empty }

  static var snapshotIsRecent: Bool {
    defaults.map { Date.now.timeIntervalSince1970 - $0.double(forKey: widgetSnapshotSavedKey) < snapshotLasts } ?? false
  }

  static var themeChoice: ThemeChoice { (read(themeKey) as VisorTheme?).map(ThemeChoice.picked) ?? .auto }

  static func save(_ snapshot: WidgetSnapshot) {
    defaults?.set(Date.now.timeIntervalSince1970, forKey: widgetSnapshotSavedKey)

    guard write(snapshot, widgetSnapshotKey) else { return }

    WidgetCenter.shared.reloadAllTimelines()
    ControlCenter.shared.reloadControls(ofKind: needsControlKind)
  }

  static func save(_ choice: ThemeChoice) {
    switch choice {
    case .auto: defaults?.removeObject(forKey: themeKey)
    case .picked(let theme): write(theme, themeKey)
    }

    WidgetCenter.shared.reloadAllTimelines()
  }

  private static func read<Value: Decodable>(_ key: String) -> Value? {
    defaults?.data(forKey: key).flatMap { try? JSONDecoder().decode(Value.self, from: $0) }
  }

  @discardableResult
  private static func write(_ value: some Encodable, _ key: String) -> Bool {
    let encoder = JSONEncoder()

    encoder.outputFormatting = .sortedKeys

    guard let data = try? encoder.encode(value), data != defaults?.data(forKey: key) else { return false }

    defaults?.set(data, forKey: key)

    return true
  }
}
