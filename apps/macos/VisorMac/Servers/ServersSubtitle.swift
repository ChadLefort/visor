import SwiftUI
import VisorKit

extension ServersReadLine {
  var line: String {
    guard let updated = readAt.flatMap(ISO8601.date) else { return base }

    return "\(base) · updated \(updated.formatted(.relative(presentation: .named)))"
  }
}
