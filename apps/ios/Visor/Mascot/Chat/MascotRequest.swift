import Foundation
import VisorKit

/// Each ask carries a fresh UUID so another while the mascot is open listens again.
struct MascotRequest: Equatable {
  var listening: MascotModel.Opening
  let ask = UUID()
}

extension AppModel {
  var voiceClient: VisorClient? { client }
}
