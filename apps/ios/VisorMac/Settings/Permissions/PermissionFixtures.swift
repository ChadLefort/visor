#if DEBUG
  import Foundation
  import VisorKit

  // oxlint-disable-next-line visor/comments -- launch arguments read by the screenshot capture scripts
  /// For screenshots: `-permissionFixture "accessibility=off,full-disk=unknown,..."` replaces macOS with these states
  /// (granted, off, notAsked, unknown; unnamed ones are granted), and `-permissionGrantAfter N` grants the guided
  /// permission after N checks. Nothing here prompts, opens System Settings or takes focus.
  final class FixturePermissions: PermissionSource {
    static let launched: FixturePermissions? = UserDefaults.standard.string(forKey: "permissionFixture").map {
      FixturePermissions($0, grantAfter: UserDefaults.standard.integer(forKey: "permissionGrantAfter"))
    }

    private var states: [String: PermissionState]
    private let grantAfter: Int
    private var guided: String?
    private var checks = 0

    private init(_ spec: String, grantAfter: Int) {
      self.grantAfter = grantAfter
      states = Dictionary(
        spec.split(separator: ",").compactMap { pair in
          let parts = pair.split(separator: "=").map { $0.trimmingCharacters(in: .whitespaces) }

          return parts.count == 2 ? (parts[0], Self.state(parts[1])) : nil
        }
      ) { _, last in last }
    }

    func states(of permissions: [Permission], client: VisorClient?) async throws -> [String: PermissionState] {
      if let guided, grantAfter > 0 {
        checks += 1

        if checks >= grantAfter { states[guided] = .granted }
      }

      return Dictionary(uniqueKeysWithValues: permissions.map { ($0.id, states[$0.id] ?? .granted) })
    }

    func ask(_ permission: Permission) async { states[permission.id] = .granted }

    func guide(_ permission: Permission, reopens: Bool, closed: @escaping () -> Void) {
      guided = permission.id
      checks = 0
      PermissionGuide.shared.preview(permission, closed: closed)
    }

    func endGuide() {
      guided = nil
      PermissionGuide.shared.close()
    }

    func bringVisorBack() {}

    private static func state(_ word: String) -> PermissionState {
      switch word {
      case "off": .off
      case "notAsked": .notAsked
      case "unknown": .unknown
      default: .granted
      }
    }
  }
#endif
