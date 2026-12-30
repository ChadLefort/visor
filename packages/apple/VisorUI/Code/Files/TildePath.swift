import Foundation

enum TildePath {
  // oxlint-disable-next-line visor/comments -- the server runs under its own user, whose home folder this device can't ask for
  static func short(_ path: String) -> String {
    path.replacing(/^\/(Users|home)\/[^\/]+/, with: "~")
  }
}
