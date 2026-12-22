import Foundation
import VisorKit

extension GithubRun {
  var heading: String { title.isEmpty ? workflow : title }

  var trigger: String { event.replacingOccurrences(of: "_", with: " ") }
}
