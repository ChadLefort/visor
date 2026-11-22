import ActivityKit
import Foundation
import VisorKit

/// The one Live Activity for every run, on the Lock Screen, in StandBy and in the Dynamic Island. Its
/// runs are all in its content, so it has no attributes of its own; the server's push-to-start sends
/// it `{}`.
nonisolated struct VisorActivityAttributes: ActivityAttributes {
  typealias ContentState = RunsActivity
}
