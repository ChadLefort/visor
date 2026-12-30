import Foundation

struct MascotRequest: Equatable {
  var listening: MascotModel.Opening
  let ask = UUID()
}
