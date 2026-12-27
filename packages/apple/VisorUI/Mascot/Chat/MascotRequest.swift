import Foundation
import VisorKit

struct MascotRequest: Equatable {
  var listening: MascotModel.Opening
  let ask = UUID()
}

extension AppModel {
  var voiceClient: VisorClient? { client }
}
